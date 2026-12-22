import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronLeft, ChevronRight, Leaf, SkipForward } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ClassificationBadge } from '@/components/common/StatusBadge';
import { cn } from '@/lib/utils';

const ONBOARDING_STEPS = [
  { step: 1, title: 'Registration & Verification', optional: false, detail: 'Account identity, password security, and terms acceptance.' },
  { step: 2, title: 'Farmer Profile', optional: false, detail: 'Contact info, Country, State, District, and preferred language.' },
  { step: 3, title: 'Farm Creation', optional: false, detail: 'Farm name, location, area, and farm type.' },
  { step: 4, title: 'Digital Farm Mapping (GIS)', optional: false, detail: 'Search location, GPS assist, draw closed boundary polygon, calculate geodesic area.' },
  { step: 5, title: 'Virtual Sections', optional: true, detail: 'Divide the farm into virtual geographical zones (or skip and add later).' },
  { step: 6, title: 'Crop Assignment', optional: true, detail: 'Assign crop, variety, section, planting date, and expected harvest.' },
  { step: 7, title: 'Soil Information', optional: true, detail: 'Upload laboratory soil report for OCR extraction and verification.' },
  { step: 8, title: 'Optional Sensor Connection', optional: true, detail: 'IOTREX works 100% standalone. Connect field sensors only if you own it.' },
  { step: 9, title: 'Personalised Dashboard Ready', optional: false, detail: 'Launch your Digital Farm Twin built strictly from the data you provided.' },
];

export function OnboardingPage() {
  const navigate = useNavigate();
  const [currentIdx, setCurrentIdx] = useState(0);
  const activeStep = ONBOARDING_STEPS[currentIdx];

  const handleNext = () => {
    if (currentIdx < ONBOARDING_STEPS.length - 1) {
      setCurrentIdx((i) => i + 1);
    } else {
      navigate('/dashboard');
    }
  };

  return (
    <div className="min-h-dvh bg-background px-4 py-8 lg:px-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <Leaf className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold">IOTREX Onboarding</h1>
              <p className="text-xs text-muted-foreground">Resumable 9-step Digital Farm Twin setup</p>
            </div>
          </div>
          <Button variant="ghost" size="sm" onClick={() => navigate('/dashboard')}>
            Exit to Dashboard
          </Button>
        </div>

        {/* Step Indicator */}
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-9">
          {ONBOARDING_STEPS.map((s, idx) => {
            const done = idx < currentIdx;
            const current = idx === currentIdx;
            return (
              <button
                key={s.step}
                type="button"
                onClick={() => setCurrentIdx(idx)}
                className={cn(
                  'flex items-center justify-center gap-1 rounded-lg border px-2 py-2 font-mono text-xs transition-colors',
                  current
                    ? 'border-primary bg-primary text-primary-foreground font-semibold'
                    : done
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-border bg-card text-muted-foreground hover:bg-accent'
                )}
              >
                {done ? <Check className="h-3.5 w-3.5" /> : s.step}
              </button>
            );
          })}
        </div>

        <Card className="border-border/80 shadow-xs">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold uppercase tracking-wider text-primary">
                Step {activeStep.step} of {ONBOARDING_STEPS.length}
              </span>
              <div className="flex items-center gap-2">
                {activeStep.optional ? (
                  <span className="rounded-md bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                    Optional — Skippable
                  </span>
                ) : null}
                <ClassificationBadge classification="REAL" label="PHASE 1 WIZARD SHELL" />
              </div>
            </div>
            <CardTitle className="font-display text-2xl">{activeStep.title}</CardTitle>
            <CardDescription>{activeStep.detail}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="rounded-xl border border-dashed border-border bg-muted/40 p-6 text-sm text-muted-foreground">
              Your progress is saved as you complete each step. You can pause and return anytime.
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <Button
                variant="outline"
                onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                disabled={currentIdx === 0}
              >
                <ChevronLeft className="mr-1 h-4 w-4" />
                Back
              </Button>
              <div className="flex items-center gap-2">
                {activeStep.optional ? (
                  <Button variant="ghost" onClick={handleNext}>
                    <SkipForward className="mr-1.5 h-4 w-4" />
                    Skip for now
                  </Button>
                ) : null}
                <Button onClick={handleNext}>
                  {currentIdx === ONBOARDING_STEPS.length - 1 ? 'Open Dashboard' : 'Continue'}
                  <ChevronRight className="ml-1 h-4 w-4" />
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
