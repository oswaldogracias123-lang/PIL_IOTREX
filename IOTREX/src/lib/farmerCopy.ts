/**
 * Strict separation between internal technical/backend status codes and
 * calm, plain-language farmer-facing copy.
 *
 * Developer jargon, phase numbers, API names, and raw backend codes must
 * NEVER leak onto farmer-facing screens.
 */

export type FarmerConditionKey =
  | 'SATELLITE_UNAVAILABLE'
  | 'WEATHER_UNAVAILABLE'
  | 'SOIL_REPORT_MISSING'
  | 'SENSORS_NOT_CONNECTED'
  | 'SENSORS_STALE'
  | 'LOW_CONFIDENCE'
  | 'PROCESSING_PENDING'
  | 'UNSUPPORTED_CROP'
  | 'MAP_ANALYSIS_FAILED'
  | 'THERMAL_UNAVAILABLE'
  | 'DRONE_NOT_UPLOADED'
  | 'CONFLICTING_EVIDENCE';

export const FARMER_MESSAGES: Record<FarmerConditionKey, { title: string; body: string; nextAction?: string }> = {
  SATELLITE_UNAVAILABLE: {
    title: 'Satellite insights not available yet',
    body: 'Satellite crop insights are not available for this area yet. A clear satellite pass is needed for this view.',
    nextAction: 'Check back after the next clear sky pass, or add field photos for inspection.',
  },
  WEATHER_UNAVAILABLE: {
    title: 'Weather temporarily unavailable',
    body: 'Weather information is temporarily unavailable. Please check again shortly.',
  },
  SOIL_REPORT_MISSING: {
    title: 'No soil report added yet',
    body: 'Add a soil report to receive soil-specific guidance for your zones.',
    nextAction: 'Upload a lab soil report in Farm Intelligence.',
  },
  SENSORS_NOT_CONNECTED: {
    title: 'No farm sensors connected',
    body: 'No farm sensor information is currently connected. IOTREX works normally using weather, soil, and field records.',
  },
  SENSORS_STALE: {
    title: 'Sensor information is not current',
    body: 'The latest farm sensor information is outdated and should be checked in the field.',
  },
  LOW_CONFIDENCE: {
    title: 'Limited evidence available',
    body: 'The available evidence is not sufficient for a reliable assessment. A quick field check is recommended.',
  },
  PROCESSING_PENDING: {
    title: 'Preparing farm analysis',
    body: 'Your farm analysis is being prepared and will appear here once ready.',
  },
  UNSUPPORTED_CROP: {
    title: 'Crop-specific guidance unavailable',
    body: 'Crop-specific analysis is not available for this crop yet.',
  },
  MAP_ANALYSIS_FAILED: {
    title: 'Could not identify boundary automatically',
    body: 'We could not identify the farm boundary automatically. You can review the map and mark it yourself.',
  },
  THERMAL_UNAVAILABLE: {
    title: 'Thermal imagery not available yet',
    body: 'Direct thermal imagery is not available for this farm yet. Where local weather is available, an estimated heat-stress assessment is shown instead.',
  },
  DRONE_NOT_UPLOADED: {
    title: 'No drone imagery uploaded',
    body: 'Drone imagery has not been added for this farm yet.',
  },
  CONFLICTING_EVIDENCE: {
    title: 'Mixed field signals detected',
    body: 'Different observations show mixed signals for this zone. Physical field inspection is recommended before taking action.',
  },
};

export function areaStateLabel(state: 'GREEN' | 'YELLOW' | 'ORANGE' | 'RED' | 'GREY'): {
  label: string;
  description: string;
  colorClass: string;
  hex: string;
} {
  switch (state) {
    case 'GREEN':
      return {
        label: 'Healthy-looking',
        description: 'Crop growth looks steady with no immediate concern.',
        colorClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
        hex: '#16a34a',
      };
    case 'YELLOW':
      return {
        label: 'Watch closely',
        description: 'Mild changes noticed. Keep an eye on this area.',
        colorClass: 'bg-amber-50 text-amber-800 border-amber-200',
        hex: '#eab308',
      };
    case 'ORANGE':
      return {
        label: 'Field check needed',
        description: 'Signs of crop or moisture stress. Visit this area soon.',
        colorClass: 'bg-orange-50 text-orange-800 border-orange-200',
        hex: '#f97316',
      };
    case 'RED':
      return {
        label: 'Priority inspection',
        description: 'Strong signs of stress detected. Inspect this zone first.',
        colorClass: 'bg-red-50 text-red-800 border-red-200',
        hex: '#dc2626',
      };
    case 'GREY':
    default:
      return {
        label: 'Awaiting clear view',
        description: 'Not enough clear observations yet to assess this area.',
        colorClass: 'bg-stone-100 text-stone-700 border-stone-200',
        hex: '#78716c',
      };
  }
}

export function thermalEvidenceLabel(
  type: 'actual_thermal_imagery' | 'direct_temperature_sensor' | 'ai_inferred_heat_stress' | 'unavailable'
): { badge: string; explanation: string } {
  switch (type) {
    case 'actual_thermal_imagery':
      return {
        badge: 'Measured thermal imagery',
        explanation: 'Based on thermal camera or satellite thermal band measurements.',
      };
    case 'direct_temperature_sensor':
      return {
        badge: 'Field temperature sensor',
        explanation: 'Measured directly by a connected sensor placed in this specific zone.',
      };
    case 'ai_inferred_heat_stress':
      return {
        badge: 'Estimated heat stress (weather-based)',
        explanation:
          'Inferred from local weather temperature, humidity, and crop heat tolerance — not a thermal camera image.',
      };
    case 'unavailable':
    default:
      return {
        badge: 'Not available yet',
        explanation: 'Heat and temperature evidence is not available for this area yet.',
      };
  }
}
