import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { CheckCircle2, FileUp, FlaskConical, ShieldCheck, Trash2 } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { ClassificationBadge } from '@/components/common/StatusBadge';
import { DataFreshness } from '@/components/common/DataFreshness';
import { UncertaintyBanner } from '@/components/common/UncertaintyBanner';
import { EmptyState } from '@/components/common/States';
import { localDateString } from '@/lib/date';
import { loadJson, newId, saveJson } from '@/lib/storage';
import { useFarmContext } from '@/context/FarmContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { RuledNutrientBar, SpectrumMeter, SpotlightCard } from '@/components/ui/craft';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';

interface SoilParamEntry {
  code: string;
  label: string;
  value: string;
  unit: string;
  refRange: string;
  minRef: number;
  maxRef: number;
}

interface SoilReportRecord {
  id: string;
  farmId: string;
  sectionName: string;
  sampleCode: string;
  samplingDate: string;
  depthCm: string;
  labName: string;
  testingMethod: string;
  fileName: string | null;
  verificationStatus: 'awaiting_verification' | 'verified';
  verifiedAt: string | null;
  parameters: SoilParamEntry[];
}

const SOIL_STORAGE_KEY = 'iofarms_soil_reports_v1';

const DEFAULT_12_PARAMS: SoilParamEntry[] = [
  { code: 'N', label: 'Nitrogen (N)', value: '', unit: 'kg/ha', refRange: '280 – 560 kg/ha', minRef: 280, maxRef: 560 },
  { code: 'P', label: 'Phosphorus (P)', value: '', unit: 'kg/ha', refRange: '11 – 25 kg/ha', minRef: 11, maxRef: 25 },
  { code: 'K', label: 'Potassium (K)', value: '', unit: 'kg/ha', refRange: '120 – 280 kg/ha', minRef: 120, maxRef: 280 },
  { code: 'pH', label: 'Soil pH', value: '', unit: 'pH', refRange: '6.0 – 7.5 pH', minRef: 6.0, maxRef: 7.5 },
  { code: 'EC', label: 'Electrical Conductivity (EC)', value: '', unit: 'dS/m', refRange: '0.0 – 1.0 dS/m', minRef: 0, maxRef: 1.0 },
  { code: 'OC', label: 'Organic Carbon (OC)', value: '', unit: '%', refRange: '0.50 – 0.75 %', minRef: 0.5, maxRef: 0.75 },
  { code: 'S', label: 'Sulphur (S)', value: '', unit: 'ppm', refRange: '10 – 20 ppm', minRef: 10, maxRef: 20 },
  { code: 'Zn', label: 'Zinc (Zn)', value: '', unit: 'ppm', refRange: '0.6 – 1.2 ppm', minRef: 0.6, maxRef: 1.2 },
  { code: 'Fe', label: 'Iron (Fe)', value: '', unit: 'ppm', refRange: '4.5 – 9.0 ppm', minRef: 4.5, maxRef: 9.0 },
  { code: 'B', label: 'Boron (B)', value: '', unit: 'ppm', refRange: '0.5 – 1.0 ppm', minRef: 0.5, maxRef: 1.0 },
  { code: 'Cu', label: 'Copper (Cu)', value: '', unit: 'ppm', refRange: '0.2 – 0.5 ppm', minRef: 0.2, maxRef: 0.5 },
  { code: 'Mn', label: 'Manganese (Mn)', value: '', unit: 'ppm', refRange: '2.0 – 4.0 ppm', minRef: 2.0, maxRef: 4.0 },
];

const loadSoilReports = () =>
  loadJson(SOIL_STORAGE_KEY, (value: unknown): value is SoilReportRecord[] => Array.isArray(value), []);

export function SoilIntelligencePage() {
  const { activeFarm } = useFarmContext();
  const [reports, setReports] = useState<SoilReportRecord[]>(loadSoilReports);

  const [sectionName, setSectionName] = useState('');
  const [sampleCode, setSampleCode] = useState('SMP-01');
  const [samplingDate, setSamplingDate] = useState(localDateString());
  const [depthCm, setDepthCm] = useState('0–15 cm');
  const [labName, setLabName] = useState('');
  const [testingMethod, setTestingMethod] = useState('Standard Soil Health Card Lab');
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [params, setParams] = useState<SoilParamEntry[]>(DEFAULT_12_PARAMS);

  useEffect(() => {
    saveJson(SOIL_STORAGE_KEY, reports);
  }, [reports]);

  const farmReports = useMemo(
    () => reports.filter((r) => r.farmId === activeFarm?.id),
    [reports, activeFarm?.id]
  );

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowed = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png'];
    if (!allowed.includes(file.type)) {
      setFileError('Only PDF, JPG, JPEG, or PNG laboratory reports are accepted.');
      setSelectedFile(null);
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setFileError('File exceeds maximum 10 MB limit.');
      setSelectedFile(null);
      return;
    }
    setFileError(null);
    setSelectedFile(file.name);
  };

  const handleSaveDraftForVerification = (e: FormEvent) => {
    e.preventDefault();
    if (!activeFarm) return;
    const filled = params.filter((p) => p.value.trim() !== '');
    if (filled.length === 0) {
      setFileError('Enter at least one measured laboratory value before saving for verification.');
      return;
    }
    setFileError(null);
    const rec: SoilReportRecord = {
      id: newId('soil'),
      farmId: activeFarm.id,
      sectionName: sectionName || activeFarm.sections[0]?.name || 'Section Sample',
      sampleCode: sampleCode.trim() || 'SMP-01',
      samplingDate,
      depthCm,
      labName: labName.trim() || 'State Agricultural Soil Lab',
      testingMethod,
      fileName: selectedFile,
      verificationStatus: 'awaiting_verification',
      verifiedAt: null,
      parameters: filled,
    };
    setReports((prev) => [rec, ...prev]);
    setParams(DEFAULT_12_PARAMS);
    setSelectedFile(null);
  };

  const verifyReport = (id: string) => {
    const nowIso = new Date().toISOString();
    setReports((prev) =>
      prev.map((r) =>
        r.id === id ? { ...r, verificationStatus: 'verified', verifiedAt: nowIso } : r
      )
    );
  };

  const deleteReport = (id: string) => {
    setReports((prev) => prev.filter((r) => r.id !== id));
  };

  return (
    <div className="space-y-6">
      <PageHeader
        pageNumber="07"
        title="Soil Intelligence"
        description="Upload laboratory soil reports (PDF/JPG/PNG), review extracted values & original units, and confirm measurements before saving."
        breadcrumbs={[{ label: 'IOTREX', to: '/dashboard' }, { label: 'Soil & Environment' }, { label: 'Soil Intelligence' }]}
        badges={
          <>
            <ClassificationBadge classification="REAL" label="VERIFICATION WORKFLOW" />
            <ClassificationBadge classification="PLANNED" label="PADDLEOCR WORKER · PHASE 7" />
            <DataFreshness
              source="Soil Report"
              status={farmReports.length > 0 ? 'updated' : 'insufficient_data'}
              detail={farmReports.length > 0 ? `${farmReports.length} sample(s)` : 'Not uploaded'}
            />
          </>
        }
      />

      {farmReports.some((r) => r.verificationStatus === 'awaiting_verification') ? (
        <UncertaintyBanner code="soil_ocr_uncertain" />
      ) : null}

      {/* Reference 3 Forest-Green Soil Health Card + Reference 1 Soil pH Spectrum */}
      {(() => {
        const latestVerified = farmReports.find((r) => r.verificationStatus === 'verified') ?? farmReports[0];
        const getVal = (code: string) => {
          const p = latestVerified?.parameters.find((x) => x.code === code);
          const num = p ? Number(p.value) : NaN;
          return { p, num: Number.isFinite(num) ? num : null };
        };
        const nVal = getVal('N');
        const pVal = getVal('P');
        const kVal = getVal('K');
        const phVal = getVal('pH');
        const phScore = phVal.num !== null ? Math.max(5, Math.min(100, Math.round(100 - Math.abs(phVal.num - 6.75) * 35))) : 50;

        return (
          <div className="grid gap-5 lg:grid-cols-12">
            <div className="surface-forest rounded-3xl p-5 shadow-md lg:col-span-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-display text-base font-bold text-white">Soil Health (N · P · K)</h2>
                  <p className="text-xs text-emerald-200/85">
                    {latestVerified
                      ? `From ${latestVerified.labName || 'Lab Report'} (${latestVerified.samplingDate})`
                      : 'Upload and confirm a soil lab report to populate nutrient bars'}
                  </p>
                </div>
                <span className="rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold text-white">
                  {latestVerified ? (latestVerified.verificationStatus === 'verified' ? 'Confirmed' : 'Pending Review') : 'Awaiting Report'}
                </span>
              </div>
              <div className="mt-4 space-y-3.5">
                <RuledNutrientBar
                  label="Nitrogen (N)"
                  valueText={nVal.num !== null ? `${nVal.num} ${nVal.p?.unit ?? 'kg/ha'}` : 'Not recorded'}
                  percent={nVal.num !== null ? Math.min(100, Math.round((nVal.num / 560) * 100)) : null}
                />
                <RuledNutrientBar
                  label="Phosphorus (P)"
                  valueText={pVal.num !== null ? `${pVal.num} ${pVal.p?.unit ?? 'kg/ha'}` : 'Not recorded'}
                  percent={pVal.num !== null ? Math.min(100, Math.round((pVal.num / 25) * 100)) : null}
                />
                <RuledNutrientBar
                  label="Potassium (K)"
                  valueText={kVal.num !== null ? `${kVal.num} ${kVal.p?.unit ?? 'kg/ha'}` : 'Not recorded'}
                  percent={kVal.num !== null ? Math.min(100, Math.round((kVal.num / 280) * 100)) : null}
                />
              </div>
            </div>

            <SpotlightCard className="flex flex-col justify-between p-5 lg:col-span-6">
              <div>
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="font-display text-base font-bold text-foreground">Soil pH &amp; Balance Spectrum</h2>
                    <p className="text-xs text-muted-foreground">Optimal range for most crops: 6.0 – 7.5 pH</p>
                  </div>
                  <span className="font-display text-2xl font-bold tabular-nums text-[#14532D]">
                    {phVal.num !== null ? `${phVal.num} pH` : '—'}
                  </span>
                </div>
              </div>
              <div className="mt-6">
                <SpectrumMeter
                  value={phScore}
                  label="pH Comfort Scale"
                  statusText={
                    phVal.num === null
                      ? 'Upload lab report'
                      : phVal.num >= 6.0 && phVal.num <= 7.5
                        ? 'Optimal'
                        : 'Needs balancing'
                  }
                />
              </div>
            </SpotlightCard>
          </div>
        );
      })()}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Upload & 12-Parameter Entry / Review Form */}
        <Card className="lg:col-span-6 border-border/80">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <FileUp className="h-4 w-4 text-primary" /> Upload Lab Report &amp; Review Parameters
            </CardTitle>
            <CardDescription className="text-xs">
              Original lab values and units are preserved without silent conversion. One sample never automatically represents the entire farm.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveDraftForVerification} className="space-y-4 text-xs">
              <div className="rounded-lg border border-dashed border-border bg-muted/40 p-3">
                <label className="block font-medium mb-1">Laboratory Report File (PDF / JPG / PNG, max 10 MB)</label>
                <input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png"
                  onChange={handleFileChange}
                  className="block w-full text-xs text-muted-foreground file:mr-3 file:rounded-md file:border file:border-border file:bg-card file:px-3 file:py-1.5 file:text-xs file:font-medium"
                />
                {selectedFile ? (
                  <p className="mt-1.5 font-mono text-[11px] text-primary">Attached: {selectedFile}</p>
                ) : null}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-medium">Section</label>
                  <Select value={sectionName} onValueChange={setSectionName}>
                    <SelectTrigger>
                      <SelectValue placeholder="Choose section" />
                    </SelectTrigger>
                    <SelectContent>
                      {(activeFarm?.sections ?? []).map((sec) => (
                        <SelectItem key={sec.id} value={sec.name}>
                          {sec.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <label className="font-medium">Sample ID</label>
                  <Input value={sampleCode} onChange={(e) => setSampleCode(e.target.value)} />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <label className="font-medium">Sampling Date</label>
                  <Input type="date" value={samplingDate} onChange={(e) => setSamplingDate(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <label className="font-medium">Depth</label>
                  <Input value={depthCm} onChange={(e) => setDepthCm(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <label className="font-medium">Laboratory</label>
                  <Input
                    value={labName}
                    onChange={(e) => setLabName(e.target.value)}
                    placeholder="Lab name"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="font-medium">Testing Method</label>
                <Input value={testingMethod} onChange={(e) => setTestingMethod(e.target.value)} />
              </div>

              <div className="space-y-2">
                <p className="font-semibold text-foreground">
                  12 Supported Soil Parameters (enter measured lab values)
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {params.map((p, idx) => (
                    <div key={p.code} className="flex items-center gap-1.5 rounded-md border border-border/80 bg-background p-1.5">
                      <span className="w-12 shrink-0 font-mono text-[11px] font-semibold text-primary">
                        {p.code}
                      </span>
                      <Input
                        type="number"
                        step="any"
                        placeholder={p.unit}
                        value={p.value}
                        onChange={(e) => {
                          const val = e.target.value;
                          setParams((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, value: val } : item))
                          );
                        }}
                        className="h-7 text-xs font-mono"
                      />
                      <span className="shrink-0 text-[10px] text-muted-foreground">{p.unit}</span>
                    </div>
                  ))}
                </div>
              </div>

              {fileError ? <p className="font-medium text-destructive">{fileError}</p> : null}

              <Button type="submit" className="w-full">
                Stage Soil Report for Farmer Verification
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Soil Sample History & Educational Interpretation */}
        <div className="space-y-4 lg:col-span-6">
          {farmReports.length === 0 ? (
            <EmptyState
              icon={FlaskConical}
              title="No soil reports recorded for this farm"
              description="Stage a soil report on the left, verify the extracted laboratory parameters, and review educational reference ranges."
            />
          ) : (
            farmReports.map((rep) => (
              <Card key={rep.id} className="border-border/80">
                <CardHeader className="pb-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-sm">
                        {rep.sampleCode} · {rep.sectionName}
                      </CardTitle>
                      <CardDescription className="text-xs font-mono tabular-nums">
                        {rep.samplingDate} · Depth {rep.depthCm} · {rep.labName}
                      </CardDescription>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[11px] font-medium',
                          rep.verificationStatus === 'verified'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border border-amber-200'
                        )}
                      >
                        {rep.verificationStatus === 'verified'
                          ? 'Farmer Verified'
                          : 'Awaiting Verification'}
                      </span>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-destructive"
                        aria-label="Delete soil report"
                        onClick={() => deleteReport(rep.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-xs">
                  <div className="grid grid-cols-2 gap-2">
                    {rep.parameters.map((p) => {
                      const num = Number(p.value);
                      const inRange = num >= p.minRef && num <= p.maxRef;
                      return (
                        <div key={p.code} className="rounded-lg border border-border/70 bg-background p-2">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold">{p.label}</span>
                            <span className="font-mono font-bold tabular-nums">
                              {p.value} {p.unit}
                            </span>
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[11px]">
                            <span className="text-muted-foreground">Ref: {p.refRange}</span>
                            <span className={inRange ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                              {inRange ? 'Within ref' : 'Outside ref'}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <p className="text-[11px] text-muted-foreground">
                    Educational reference only — seek an agronomist for crop-specific fertiliser prescriptions.
                  </p>

                  {rep.verificationStatus !== 'verified' ? (
                    <Button size="sm" onClick={() => verifyReport(rep.id)} className="w-full">
                      <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" /> Confirm &amp; Verify Lab Values
                    </Button>
                  ) : (
                    <div className="flex items-center gap-1.5 text-[11px] text-emerald-700">
                      <ShieldCheck className="h-3.5 w-3.5" /> Verified &amp; linked to Farm Intelligence context.
                    </div>
                  )}
                </CardContent>
              </Card>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
