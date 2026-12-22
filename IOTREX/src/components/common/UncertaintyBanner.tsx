import { AlertTriangle, CloudOff, Compass, FileQuestion, Info } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { UncertaintyCode } from '@/types/iotrex';
import { Button } from '@/components/ui/button';

const UNCERTAINTY_COPY: Record<
  UncertaintyCode,
  { title: string; explanation: string; recovery: string; icon: typeof AlertTriangle }
> = {
  no_satellite_observation: {
    title: 'Satellite insights are not available yet',
    explanation: 'A clear satellite pass is needed before crop insights can be shown for this farm.',
    recovery: 'Check for newer imagery',
    icon: CloudOff,
  },
  satellite_too_cloudy: {
    title: 'Cloud cover blocked the latest satellite view',
    explanation: 'Clouds covered this area during the latest satellite pass, so affected zones are awaiting a clearer view.',
    recovery: 'View earlier clear date',
    icon: CloudOff,
  },
  satellite_processing_failed: {
    title: 'Could not prepare the latest satellite view',
    explanation: 'We could not finish preparing the latest view. Your earlier farm records remain safe.',
    recovery: 'Try again later',
    icon: AlertTriangle,
  },
  satellite_pixels_insufficient: {
    title: 'Zone is too small for satellite-only analysis',
    explanation: 'This zone needs closer field or drone photos for reliable zone-level crop insights.',
    recovery: 'Add field photos',
    icon: Info,
  },
  drone_not_georeferenced: {
    title: 'Photos reviewed — exact map location not attached',
    explanation: 'These photos do not include location coordinates, so they cannot be pinned to a specific spot on the map.',
    recovery: 'Select the zone manually',
    icon: Compass,
  },
  drone_quality_insufficient: {
    title: 'Photo is not clear enough to review',
    explanation: 'Lighting or focus made it hard to inspect the crop clearly.',
    recovery: 'Upload a clearer photo',
    icon: AlertTriangle,
  },
  unsupported_crop: {
    title: 'Crop-specific guidance is not available yet',
    explanation: 'Automated crop analysis is not available for this crop yet.',
    recovery: 'Add a field note',
    icon: FileQuestion,
  },
  unsupported_disease_class: {
    title: 'Symptoms need closer inspection',
    explanation: 'The visible signs do not clearly match a single known condition.',
    recovery: 'Inspect in the field',
    icon: FileQuestion,
  },
  crop_doctor_low_confidence: {
    title: 'Limited evidence for a reliable assessment',
    explanation: 'The available photos and farm details are not enough for a confident assessment.',
    recovery: 'Add close-up and whole-plant photos',
    icon: Info,
  },
  soil_ocr_uncertain: {
    title: 'Please check and confirm your soil values',
    explanation: 'Values read from your lab report are only saved after you confirm them.',
    recovery: 'Review values',
    icon: AlertTriangle,
  },
  soil_units_ambiguous: {
    title: 'Please confirm the measurement units',
    explanation: 'We kept the original units from your lab report so nothing is changed by mistake.',
    recovery: 'Confirm units',
    icon: AlertTriangle,
  },
  sensor_disconnected: {
    title: 'Farm sensor is currently disconnected',
    explanation: 'Recent readings have stopped arriving. Older readings are marked outdated until the sensor reconnects.',
    recovery: 'Check connected services',
    icon: Info,
  },
  sensor_calibration_unknown: {
    title: 'Sensor calibration not confirmed',
    explanation: 'Sensor readings are shown for reference until calibration is confirmed.',
    recovery: 'Check sensor details',
    icon: Info,
  },
  weather_unavailable: {
    title: 'Weather insights are temporarily unavailable',
    explanation: 'We could not refresh local weather right now. Please check again shortly.',
    recovery: 'Retry weather fetch',
    icon: CloudOff,
  },
  historical_data_insufficient: {
    title: 'Insufficient historical baseline',
    explanation: 'At least two comparable valid observations are required for trend comparison.',
    recovery: 'Check observation timeline',
    icon: Info,
  },
  conflicting_evidence: {
    title: 'Conflicting evidence across sources',
    explanation: 'Satellite, weather, soil, or visual cues disagree; physical field inspection is recommended.',
    recovery: 'Start field inspection',
    icon: AlertTriangle,
  },
};

export function UncertaintyBanner({
  code,
  onAction,
  className,
}: {
  code: UncertaintyCode;
  onAction?: () => void;
  className?: string;
}) {
  const item = UNCERTAINTY_COPY[code];
  const Icon = item.icon;
  return (
    <div
      className={cn(
        'flex flex-col gap-3 rounded-xl border border-amber-200/80 bg-amber-50/70 p-4 sm:flex-row sm:items-center sm:justify-between',
        className
      )}
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 rounded-lg bg-amber-100 p-1.5 text-amber-800">
          <Icon className="h-4 w-4" />
        </div>
        <div className="space-y-0.5">
          <p className="text-sm font-semibold text-amber-950">{item.title}</p>
          <p className="text-xs text-amber-900/80">{item.explanation}</p>
        </div>
      </div>
      {onAction ? (
        <Button size="sm" variant="outline" onClick={onAction} className="shrink-0 bg-white">
          {item.recovery}
        </Button>
      ) : (
        <span className="shrink-0 rounded-md border border-amber-200 bg-white/80 px-2.5 py-1 text-xs font-medium text-amber-900">
          {item.recovery}
        </span>
      )}
    </div>
  );
}
