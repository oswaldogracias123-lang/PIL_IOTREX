-- ============================================================================
-- Migration 011: Sensor calibration (no firmware change needed)
--   The boards already send raw ADC counts. Each row here is one calibration point: "when the
--   true value was `reference`, the sensor read `raw`". The API turns raw counts into real
--   values with these points, so recalibrating never means flashing a board.
--   Zone 0 is the ESP32 main node; zones 1-3 are the STM32 sub-nodes.
--   Needs migrations 009 and 010. Only accounts in iotrex_node_owners can calibrate.
-- Safe to run multiple times (idempotent).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.iotrex_calibration_points (
  id BIGSERIAL PRIMARY KEY,
  node_id TEXT NOT NULL,
  zone INT NOT NULL,
  sensor TEXT NOT NULL,
  reference DOUBLE PRECISION NOT NULL,
  raw DOUBLE PRECISION NOT NULL CHECK (raw BETWEEN 0 AND 4095),
  created_by UUID DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    (zone = 0 AND sensor IN ('ph', 'tds', 'turbidity'))
    OR (zone BETWEEN 1 AND 3 AND sensor IN ('soil', 'mq135', 'mq2'))
  )
);

CREATE INDEX IF NOT EXISTS idx_iotrex_calibration_points_node
  ON public.iotrex_calibration_points (node_id, id DESC);

-- iotrex_node_owners is closed to the app, so the policies ask through this function.
CREATE OR REPLACE FUNCTION public.iotrex_owns_node(p_node TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.iotrex_node_owners WHERE node_id = p_node AND user_id = auth.uid()
  );
$$;

REVOKE ALL ON FUNCTION public.iotrex_owns_node(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.iotrex_owns_node(TEXT) TO authenticated;

ALTER TABLE public.iotrex_calibration_points ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.iotrex_calibration_points FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.iotrex_calibration_points TO authenticated;
GRANT USAGE ON SEQUENCE public.iotrex_calibration_points_id_seq TO authenticated;

DROP POLICY IF EXISTS "Read calibration" ON public.iotrex_calibration_points;
CREATE POLICY "Read calibration" ON public.iotrex_calibration_points
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Owners add calibration" ON public.iotrex_calibration_points;
CREATE POLICY "Owners add calibration" ON public.iotrex_calibration_points
  FOR INSERT TO authenticated
  WITH CHECK (public.iotrex_owns_node(node_id) AND created_by = auth.uid());

DROP POLICY IF EXISTS "Owners reset calibration" ON public.iotrex_calibration_points;
CREATE POLICY "Owners reset calibration" ON public.iotrex_calibration_points
  FOR DELETE TO authenticated USING (public.iotrex_owns_node(node_id));
