-- ============================================================================
-- Migration 010: Manual water pump control
--   The web app asks for the pump with iotrex_set_pump(). The ESP32 main node asks every few
--   seconds what the pump should do with iotrex_pump_state().
--   Only accounts listed in iotrex_node_owners can switch a pump: the app's public key is visible
--   to everyone, so it must never be enough.
-- Safe to run multiple times (idempotent).
--
-- AFTER RUNNING IT, allow your own account once (use the email you log in to IOTREX with):
--   INSERT INTO public.iotrex_node_owners (node_id, user_id)
--   SELECT 'main-node-1', id FROM auth.users WHERE email = 'you@example.com'
--   ON CONFLICT DO NOTHING;
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.iotrex_node_owners (
  node_id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  PRIMARY KEY (node_id, user_id)
);

-- One row for every press of the button, so there is a record of who switched the pump and when.
CREATE TABLE IF NOT EXISTS public.iotrex_pump_commands (
  id BIGSERIAL PRIMARY KEY,
  node_id TEXT NOT NULL,
  turn_on BOOLEAN NOT NULL,
  stop_at TIMESTAMPTZ NOT NULL,
  requested_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_iotrex_pump_commands_node
  ON public.iotrex_pump_commands (node_id, id DESC);

-- No policies on purpose: both tables can only be used through the functions below.
ALTER TABLE public.iotrex_node_owners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.iotrex_pump_commands ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.iotrex_node_owners, public.iotrex_pump_commands FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.iotrex_set_pump(p_node TEXT, p_on BOOLEAN, p_minutes INT DEFAULT 10)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.iotrex_pump_commands;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.iotrex_node_owners WHERE node_id = p_node AND user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'NOT_OWNER' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.iotrex_pump_commands (node_id, turn_on, stop_at, requested_by)
  VALUES (
    p_node,
    COALESCE(p_on, false),
    -- The pump never runs longer than 30 minutes for one press.
    now() + make_interval(mins => LEAST(30, GREATEST(1, COALESCE(p_minutes, 10)))),
    auth.uid()
  )
  RETURNING * INTO v_row;

  RETURN jsonb_build_object('id', v_row.id, 'on', v_row.turn_on, 'stop_at', v_row.stop_at);
END;
$$;

-- For the ESP32: 'command id|1 or 0|seconds left'. Seconds are used because the board has no clock.
CREATE OR REPLACE FUNCTION public.iotrex_pump_state(p_node TEXT)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (
      SELECT c.id || '|' || (c.turn_on AND c.stop_at > now())::INT || '|'
             || CASE WHEN c.turn_on THEN GREATEST(0, CEIL(EXTRACT(EPOCH FROM c.stop_at - now())))::INT ELSE 0 END
      FROM public.iotrex_pump_commands c
      WHERE c.node_id = p_node
      ORDER BY c.id DESC
      LIMIT 1
    ),
    '0|0|0'
  );
$$;

REVOKE ALL ON FUNCTION public.iotrex_set_pump(TEXT, BOOLEAN, INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.iotrex_pump_state(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.iotrex_set_pump(TEXT, BOOLEAN, INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.iotrex_pump_state(TEXT) TO anon, authenticated;
