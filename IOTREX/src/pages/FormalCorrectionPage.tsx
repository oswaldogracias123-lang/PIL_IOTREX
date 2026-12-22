import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Clock, FileEdit, Lock, ShieldCheck } from 'lucide-react';
import { useFarmContext } from '@/context/FarmContext';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/lib/apiClient';
import { uploadFarm } from '@/lib/farmSync';
import { loadJson, newId, saveJson } from '@/lib/storage';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

interface LocalCorrectionRequest {
  id: string;
  farmId: string;
  farmName: string;
  issueCategory: 'boundary_error' | 'zone_error' | 'area_mismatch' | 'identity_correction' | 'other';
  explanation: string;
  status: 'submitted' | 'applied';
  createdAt: string;
  confirmedAt?: string;
}

const STORAGE_KEY = 'iofarms_correction_requests_v1';

const loadRequests = () =>
  loadJson(STORAGE_KEY, (value: unknown): value is LocalCorrectionRequest[] => Array.isArray(value), []);

export function FormalCorrectionPage() {
  const { activeFarms, activeFarm, setFarmCloudId } = useFarmContext();
  const { accessToken } = useAuth();

  const [selectedFarmId, setSelectedFarmId] = useState(activeFarm?.id ?? activeFarms[0]?.id ?? '');
  const [issueCategory, setIssueCategory] = useState<LocalCorrectionRequest['issueCategory']>('boundary_error');
  const [explanation, setExplanation] = useState('');
  const [requests, setRequests] = useState<LocalCorrectionRequest[]>(loadRequests);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const selectedFarm = activeFarms.find((f) => f.id === selectedFarmId) ?? activeFarms[0];

  const saveRequests = (next: LocalCorrectionRequest[]) => {
    setRequests(next);
    saveJson(STORAGE_KEY, next);
  };

  const handleSubmitRequest = async () => {
    if (!selectedFarm || explanation.trim().length < 10) return;

    const newReq: LocalCorrectionRequest = {
      id: newId('corr'),
      farmId: selectedFarm.id,
      farmName: selectedFarm.name,
      issueCategory,
      explanation: explanation.trim(),
      status: 'submitted',
      createdAt: new Date().toISOString(),
    };

    saveRequests([newReq, ...requests]);
    setExplanation('');

    let uploadError: string | null = null;
    if (accessToken) {
      setSubmitting(true);
      let cloudId = selectedFarm.cloudId;
      if (!cloudId) {
        // The farm was registered while signed out or offline.
        const sync = await uploadFarm(selectedFarm, selectedFarm.sections, accessToken);
        cloudId = sync.cloudId;
        uploadError = sync.error ?? null;
        if (cloudId) setFarmCloudId(selectedFarm.id, cloudId);
      }
      if (cloudId) {
        const res = await apiRequest(`/farms/${cloudId}/correction-requests`, {
          method: 'POST',
          accessToken,
          body: JSON.stringify({ issue_category: newReq.issueCategory, explanation: newReq.explanation }),
        });
        if (!res.success) uploadError = res.error?.message ?? 'The request could not be uploaded.';
      }
      setSubmitting(false);
    }

    setMessage(
      uploadError
        ? `Request saved on this device only. Upload failed: ${uploadError}`
        : 'Correction request saved. Your registered farm boundary has not been changed.'
    );
  };

  const handleConfirmApply = (reqId: string) => {
    const next = requests.map((r) =>
      r.id === reqId
        ? { ...r, status: 'applied' as const, confirmedAt: new Date().toISOString() }
        : r
    );
    saveRequests(next);
    setMessage(
      'Request marked as confirmed. This records your confirmation; the farm boundary on the map has not been changed.'
    );
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link to="/farms" className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to My Farms
        </Link>
        <h1 className="mt-1 font-display text-2xl font-bold text-foreground">Formal Farm Correction Request</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Registered farms are locked by default to protect your crop history, reports, and boundary records. Submit a formal request here whenever a boundary or zone needs correction.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <FileEdit className="h-4 w-4 text-primary" /> Submit a Correction Request
          </CardTitle>
          <CardDescription>
            Submitting a request never overwrites your current registered boundary.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Registered Farm</label>
              <select
                value={selectedFarm?.id ?? ''}
                onChange={(e) => setSelectedFarmId(e.target.value)}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              >
                {activeFarms.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} ({f.district}, {f.state})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">What needs correction?</label>
              <select
                value={issueCategory}
                onChange={(e) => setIssueCategory(e.target.value as LocalCorrectionRequest['issueCategory'])}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              >
                <option value="boundary_error">Farm boundary corner or edge is inaccurate</option>
                <option value="zone_error">Internal zone division needs updating</option>
                <option value="area_mismatch">Calculated farm area does not match records</option>
                <option value="identity_correction">Farm name or location details need correction</option>
                <option value="other">Other registered farm correction</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium">Describe the issue clearly *</label>
            <textarea
              rows={3}
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              placeholder="Explain which side of the farm boundary or which zone needs to be corrected and why..."
              className="w-full rounded-md border border-border bg-background p-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>

          {message ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
              {message}
            </div>
          ) : null}

          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <Lock className="h-3.5 w-3.5" /> Original version & history are always preserved
            </span>
            <Button onClick={handleSubmitRequest} disabled={submitting || explanation.trim().length < 10 || !selectedFarm}>
              Submit Correction Request
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Request History & Explicit Confirmation */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Your Correction Requests</CardTitle>
          <CardDescription>
            Review submitted requests and confirm the ones that are correct.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {requests.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No correction requests submitted yet.
            </p>
          ) : (
            <div className="space-y-3">
              {requests.map((r) => (
                <div key={r.id} className="rounded-xl border border-border p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-foreground">{r.farmName}</p>
                      <p className="text-xs text-muted-foreground">
                        Submitted {new Date(r.createdAt).toLocaleDateString()} · Category: {r.issueCategory.replaceAll('_', ' ')}
                      </p>
                    </div>
                    <Badge
                      variant="outline"
                      className={
                        r.status === 'applied'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-amber-200 bg-amber-50 text-amber-800'
                      }
                    >
                      {r.status === 'applied' ? (
                        <><CheckCircle2 className="mr-1 h-3 w-3" /> Confirmed</>
                      ) : (
                        <><Clock className="mr-1 h-3 w-3" /> Pending Confirmation</>
                      )}
                    </Badge>
                  </div>
                  <p className="text-xs text-foreground">{r.explanation}</p>
                  {r.status === 'submitted' ? (
                    <div className="pt-2 flex items-center justify-between border-t border-border/60">
                      <span className="text-[11px] text-muted-foreground">
                        Your registered farm is not changed by this request.
                      </span>
                      <Button size="sm" variant="default" onClick={() => handleConfirmApply(r.id)}>
                        <ShieldCheck className="mr-1.5 h-3.5 w-3.5" /> Confirm Request
                      </Button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
