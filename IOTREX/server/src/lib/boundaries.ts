import type { SupabaseClient } from '@supabase/supabase-js';

interface NewBoundary {
  farmId: string;
  userId: string;
  geometry: unknown;
  areaSqm: number;
  perimeterM: number;
  reason: string;
}

/**
 * Adds a new boundary version and makes it the farm's current boundary.
 * Older versions are never modified.
 */
export async function saveBoundaryVersion(
  sb: SupabaseClient,
  input: NewBoundary
): Promise<{ version: Record<string, unknown> & { id: string }; error: null } | { version: null; error: string }> {
  const { data: latest, error: latestError } = await sb
    .from('farm_boundary_versions')
    .select('version_no')
    .eq('farm_id', input.farmId)
    .order('version_no', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (latestError) return { version: null, error: latestError.message };

  const { data: version, error: versionError } = await sb
    .from('farm_boundary_versions')
    .insert({
      farm_id: input.farmId,
      version_no: (latest?.version_no ?? 0) + 1,
      geom: input.geometry,
      area_sqm: input.areaSqm,
      perimeter_m: input.perimeterM,
      changed_by: input.userId,
      change_reason: input.reason,
    })
    .select('*')
    .single();
  if (versionError) return { version: null, error: versionError.message };

  const { error: currentError } = await sb.from('farm_boundaries').upsert(
    {
      farm_id: input.farmId,
      current_version_id: version.id,
      geom: input.geometry,
      area_sqm: input.areaSqm,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'farm_id' }
  );
  if (currentError) return { version: null, error: currentError.message };

  const { error: farmError } = await sb.from('farms').update({ area_sqm: input.areaSqm }).eq('id', input.farmId);
  if (farmError) return { version: null, error: farmError.message };

  return { version, error: null };
}

/** Perimeter in metres of a GeoJSON polygon's outer ring (haversine). */
export function ringPerimeterMeters(geometry: { coordinates: number[][][] }): number {
  const ring = geometry.coordinates[0] ?? [];
  const rad = Math.PI / 180;
  let total = 0;
  for (let i = 1; i < ring.length; i += 1) {
    const [lng1, lat1] = ring[i - 1] as [number, number];
    const [lng2, lat2] = ring[i] as [number, number];
    const a =
      Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
      Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
    total += 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(a)));
  }
  return total;
}
