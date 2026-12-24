import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Image as ImageIcon,
  Leaf,
  Scan,
  ShieldAlert,
  Sparkles,
  Stethoscope,
  Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { BorderBeam, SpotlightCard } from '@/components/ui/craft';
import { useFarmContext } from '@/context/FarmContext';
import { AI_WORKER_URL } from '@/lib/aiWorker';
import { CROP_SCAN_KEY, type SavedCropScan } from '@/lib/farmAgents';
import { saveJson } from '@/lib/storage';
import { cn } from '@/lib/utils';

interface BoundingBoxDetection {
  id: string;
  label: string;
  category: string;
  color: string;
  confidence: number;
  box: [number, number, number, number];
}

interface TopPrediction {
  raw_label: string;
  plant: string;
  condition: string;
  is_healthy: boolean;
  confidence: number;
}

interface PlantAnalysisResult {
  width: number;
  height: number;
  quality_passed: boolean;
  sharpness_score: number;
  foliage_detected: boolean;
  /** False when the photo shows no plant; there is no name or verdict then. */
  plant_detected: boolean;
  /** False when the AI models disagree or do not know the plant; no plant or disease is named then. */
  certain: boolean;
  stressed_area_pct: number;
  detection_count: number;
  detections: BoundingBoxDetection[];
  crop_name: string;
  detected_condition: string;
  is_healthy: boolean;
  ai_confidence: number;
  pests_detected: string[];
  top_predictions: TopPrediction[];
  possibilities: Array<{
    title: string;
    likelihood: string;
    explanation: string;
    next_steps: string[];
  }>;
  disclaimer: string;
}

const RISK_RULES = [
  {
    id: 'weather',
    title: 'Weather Thermal & Moisture Stress',
    description: 'Evaluates high daytime heat, fungal-favorable humidity, and dry spells.',
  },
  {
    id: 'soil',
    title: 'Soil pH & Nutrient Readiness',
    description: 'Uses your confirmed lab soil report to flag nutrient uptake limits.',
  },
  {
    id: 'canopy',
    title: 'Canopy Vigor Trend',
    description: 'Tracks whether foliage health in the selected zone is declining.',
  },
  {
    id: 'stage',
    title: 'Growth Stage Vulnerability',
    description: 'Applies stricter protection during sensitive flowering and fruiting stages.',
  },
  {
    id: 'water',
    title: 'Irrigation & Root-Zone Water Context',
    description: 'Checks recent watering logs and optional connected zone sensors.',
  },
];

export function CropDoctorPage() {
  const { activeFarm } = useFarmContext();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const requestRef = useRef<AbortController | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PlantAnalysisResult | null>(null);

  useEffect(() => () => requestRef.current?.abort(), []);

  const runAnalysis = async (pickedFile: File) => {
    // A slow answer for the previous photo must not replace the result of the new one.
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setAnalyzing(true);
    setError(null);

    try {
      const form = new FormData();
      form.append('file', pickedFile);

      const resp = await fetch(`${AI_WORKER_URL}/crop-doctor/analyze-image`, {
        method: 'POST',
        body: form,
        signal: controller.signal,
      });
      if (resp.status === 413 || resp.status === 422) {
        setError('This file could not be read. Upload a JPG, PNG or WebP photo smaller than 20 MB.');
        return;
      }
      if (!resp.ok) throw new Error(`Plant AI answered ${resp.status}`);
      const data = (await resp.json()) as PlantAnalysisResult;
      setResult(data);
      if (activeFarm && data.quality_passed && data.certain && data.plant_detected && data.foliage_detected) {
        const scan: SavedCropScan = {
          farmId: activeFarm.id,
          scannedAt: new Date().toISOString(),
          cropName: data.crop_name,
          condition: data.detected_condition,
          isHealthy: data.is_healthy,
          confidence: data.ai_confidence,
          stressedAreaPct: data.stressed_area_pct,
        };
        saveJson(CROP_SCAN_KEY, scan);
      }
    } catch {
      if (controller.signal.aborted) return;
      setError('Plant AI service is currently unavailable. Please try again in a moment.');
    } finally {
      if (requestRef.current === controller) setAnalyzing(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    // Allows choosing the same file again.
    e.target.value = '';
    if (!picked) return;
    setFile(picked);
    setResult(null);
    setError(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(URL.createObjectURL(picked));
    // Auto-run AI identification immediately when a photo is uploaded!
    void runAnalysis(picked);
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="flex items-center gap-2 font-display text-xl font-bold text-foreground">
          <Stethoscope className="h-5 w-5 text-primary" />
          IO Crop Doctor &amp; Risk Assessment
        </h2>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Upload any plant or leaf photo — AI automatically identifies the crop, detects diseases, draws bounding boxes, and shows full details below.
        </p>
      </div>

      {/* TOP ROW: EXACTLY TWO CLEAN PANELS (No Manual Input Fields!) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* PANEL 1 (LEFT): Pure Image Upload & Auto-Detect */}
        <SpotlightCard className="flex flex-col">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Upload className="h-4 w-4 text-primary" />
              1. Upload Plant / Crop Photo
            </CardTitle>
            <CardDescription className="text-xs">
              AI automatically identifies the plant species and condition — no manual typing needed
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-4">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              className="hidden"
            />

            <div
              onClick={() => fileInputRef.current?.click()}
              className={cn(
                'relative flex min-h-[340px] flex-1 cursor-pointer flex-col items-center justify-center overflow-hidden rounded-xl border-2 border-dashed transition-colors',
                previewUrl
                  ? 'border-primary/40 bg-stone-950'
                  : 'border-border bg-muted/25 hover:border-primary/50 hover:bg-muted/40'
              )}
            >
              {previewUrl ? (
                <>
                  <img
                    src={previewUrl}
                    alt="Uploaded crop preview"
                    className="max-h-[380px] w-full object-contain"
                  />
                  <span className="absolute bottom-2.5 right-2.5 rounded-lg bg-black/75 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
                    Click to upload another photo
                  </span>
                </>
              ) : (
                <div className="p-6 text-center">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-primary">
                    <Camera className="h-7 w-7" />
                  </div>
                  <p className="mt-3 text-sm font-semibold text-foreground">
                    Click to upload plant or leaf image
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Supports JPG, PNG, or WebP — auto-detects immediately
                  </p>
                </div>
              )}
            </div>

            {error ? <p className="text-xs font-medium text-destructive">{error}</p> : null}

            {file ? (
              <Button
                type="button"
                className="w-full rounded-full bg-[#14532D] text-white hover:bg-[#166534]"
                disabled={analyzing}
                onClick={() => void runAnalysis(file)}
              >
                <Sparkles className="mr-2 h-4 w-4" />
                {analyzing ? 'Identifying Plant & Detecting Issues…' : 'Re-Analyze Plant Image'}
              </Button>
            ) : null}
          </CardContent>
        </SpotlightCard>

        {/* PANEL 2 (RIGHT): BOUNDING BOX DETECTION VIEW ONLY */}
        <SpotlightCard>
          {analyzing ? <BorderBeam /> : null}
          <CardHeader className="pb-1">
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Scan className="h-4 w-4 text-primary" />
                  2. Bounding Box Detection View
                </CardTitle>
                <CardDescription className="text-xs">
                  The plant or pest found by the AI
                </CardDescription>
              </div>
              {result?.plant_detected ? (
                <Badge
                  variant="outline"
                  className={
                    result.is_healthy
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-amber-200 bg-amber-50 text-amber-800'
                  }
                >
                  {result.detection_count} {result.detection_count === 1 ? 'box' : 'boxes'}
                </Badge>
              ) : null}
            </div>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col">
            <div className="relative flex min-h-[380px] flex-1 items-center justify-center overflow-hidden rounded-xl border border-border bg-stone-950">
              {previewUrl && result ? (
                <div className="relative inline-block max-h-[420px] max-w-full">
                  <img
                    src={previewUrl}
                    alt="Detected plant bounding boxes"
                    className="block max-h-[420px] max-w-full object-contain"
                  />
                  <svg
                    viewBox="0 0 1000 1000"
                    preserveAspectRatio="none"
                    className="pointer-events-none absolute inset-0 h-full w-full"
                  >
                    {result.detections.map((det) => {
                      const [x1, y1, x2, y2] = det.box;
                      return (
                        <rect
                          key={det.id}
                          x={x1 * 1000}
                          y={y1 * 1000}
                          width={Math.max(8, (x2 - x1) * 1000)}
                          height={Math.max(8, (y2 - y1) * 1000)}
                          fill={`${det.color}20`}
                          stroke={det.color}
                          strokeWidth="6"
                          rx="8"
                        />
                      );
                    })}
                  </svg>

                  {result.detections.map((det) => {
                    const [x1, y1] = det.box;
                    return (
                      <div
                        key={`lbl-${det.id}`}
                        style={{
                          left: `${x1 * 100}%`,
                          top: `${Math.max(0, y1 * 100 - 5)}%`,
                          backgroundColor: det.color,
                        }}
                        className="pointer-events-none absolute rounded px-1.5 py-0.5 text-[10px] font-bold text-white shadow"
                      >
                        {det.label}{det.label !== 'Not sure' ? ` · ${Math.round(det.confidence * 100)}%` : ''}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center p-8 text-center text-stone-300">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 text-emerald-300">
                    <ImageIcon className="h-6 w-6" />
                  </div>
                  <p className="mt-3.5 font-display text-sm font-semibold text-white">
                    {analyzing ? 'Identifying plant & detecting affected areas…' : 'Bounding boxes will appear here'}
                  </p>
                  <p className="mt-1 max-w-xs text-xs leading-relaxed text-stone-400">
                    Upload a plant photo on the left to inspect highlighted leaf spots and bounding boxes.
                  </p>
                </div>
              )}
            </div>
          </CardContent>
        </SpotlightCard>
      </div>

      {result && !result.plant_detected ? (
        <div role="status" className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-900">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="space-y-1">
            <p className="text-sm font-semibold">No plant found in this photo</p>
            <p className="text-xs leading-relaxed">
              Take a new photo of one leaf in daylight. Hold the phone close, so the leaf fills most of the picture.
            </p>
          </div>
        </div>
      ) : null}

      {/* BELOW BOTH PANELS: AUTO-DETECTED PLANT DETAILS, TOP AI PREDICTIONS & CROP RISK */}
      {result?.plant_detected ? (
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
          className="space-y-5"
        >
          {!result.certain ? (
            <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              The AI is not sure about this photo, so take the result as a guess. For a better one, take a sharp, close
              photo of one leaf in daylight.
            </div>
          ) : null}
          {/* Auto-Identified Plant Summary Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Card className="rounded-xl border-border/80">
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">AI-Detected Plant</p>
                <p className="mt-1 flex items-center gap-1.5 font-display text-base font-bold text-foreground">
                  <Leaf className="h-4 w-4 text-primary" /> {result.crop_name}
                </p>
              </CardContent>
            </Card>
            <Card className="rounded-xl border-border/80">
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Detected Condition</p>
                <p className="mt-1 font-display text-base font-bold text-foreground">
                  {result.detected_condition}
                </p>
              </CardContent>
            </Card>
            <Card className="rounded-xl border-border/80">
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Affected Leaf Share (estimate)</p>
                <p className="mt-1 font-display text-base font-bold tabular-nums text-foreground">
                  {result.certain && result.pests_detected.length === 0 ? `${result.stressed_area_pct}%` : '—'}
                </p>
              </CardContent>
            </Card>
            <Card className="rounded-xl border-border/80">
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Photo Quality</p>
                <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  {result.quality_passed ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Clear &amp; Usable
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="h-4 w-4 text-amber-600" /> Blurry / Dim
                    </>
                  )}
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Top-3 AI Identification Confidence Bars */}
          {result.top_predictions?.length ? (
            <Card className="rounded-2xl border-border/80 shadow-2xs">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">AI Plant &amp; Condition Matches</CardTitle>
                <CardDescription className="text-xs">
                  Top matches automatically identified from your uploaded photo
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {result.top_predictions.map((pred, idx) => {
                  const pct = Math.round(pred.confidence * 100);
                  return (
                    <div key={`${pred.raw_label}-${idx}`} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-foreground">
                          {pred.plant} — {pred.condition}
                        </span>
                        <span className="font-mono font-bold tabular-nums text-muted-foreground">{pct}%</span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className={cn(
                            'h-full rounded-full',
                            pred.is_healthy ? 'bg-emerald-600' : idx === 0 ? 'bg-orange-500' : 'bg-amber-400'
                          )}
                          style={{ width: `${Math.max(3, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          ) : null}

          {/* Plant Details & Inspection Guidance */}
          <Card className="rounded-2xl border-border/80 shadow-2xs">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Plant Details &amp; Recommended Inspection</CardTitle>
              <CardDescription className="text-xs">{result.disclaimer}</CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {result.possibilities.map((item) => (
                <div key={item.title} className="space-y-2.5 rounded-xl border border-border/80 bg-muted/20 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-bold text-foreground">{item.title}</h3>
                    <Badge variant="outline" className="shrink-0 text-[10px]">
                      {item.likelihood}
                    </Badge>
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">{item.explanation}</p>
                  <div className="space-y-1 pt-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-foreground">
                      What to check in the field
                    </p>
                    <ul className="list-disc space-y-1 pl-4 text-xs text-foreground/90">
                      {item.next_steps.map((step) => (
                        <li key={step}>{step}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </motion.div>
      ) : null}

      {/* CROP RISK ASSESSMENT (Below Both Panels) */}
      <div className="surface-ai-pastel rounded-3xl p-5 shadow-[0_2px_16px_-6px_rgba(20,30,22,0.06)]">
        <div className="mb-3">
          <h3 className="flex items-center gap-2 font-display text-base font-bold text-foreground">
            <ShieldAlert className="h-4 w-4 text-primary" />
            Crop Risk Assessment Factors
          </h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            How IOTREX evaluates crop risk across weather, soil, canopy health, growth stage, and irrigation
          </p>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {RISK_RULES.map((rule) => (
            <div key={rule.id} className="rounded-2xl border border-[#EAEBE6] bg-white/90 p-3.5 shadow-2xs">
              <p className="text-xs font-semibold text-foreground">{rule.title}</p>
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{rule.description}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
