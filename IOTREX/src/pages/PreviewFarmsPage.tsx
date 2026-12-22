import { PageHeader } from '@/components/layout/PageHeader';
import { ClassificationBadge, AreaStateBadge } from '@/components/common/StatusBadge';
import { DataFreshness } from '@/components/common/DataFreshness';
import { UncertaintyBanner } from '@/components/common/UncertaintyBanner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useNavigate } from 'react-router-dom';
import { Eye, Layers, Satellite, Upload, Sparkles, GitCompare, AlertTriangle } from 'lucide-react';

const PREVIEW_TABS = [
  { id: 'overview', label: 'Overview', icon: Eye },
  { id: 'sentinel', label: 'IO Sentinel', icon: Satellite },
  { id: 'drone', label: 'Drone Intelligence', icon: Upload },
  { id: 'ai-analysis', label: 'AI Analysis', icon: Sparkles },
  { id: 'compare', label: 'Historical Comparison', icon: GitCompare },
  { id: 'findings', label: 'Findings', icon: AlertTriangle },
];

export function PreviewFarmsPage() {
  const navigate = useNavigate();

  return (
    <div className="space-y-6">
      <PageHeader
        pageNumber="05"
        title="Preview Farms"
        description="Central AI monitoring workspace combining IO Sentinel (Sentinel-2), Drone Intelligence, U-Net segmentation, anomaly polygons, and historical comparison."
        breadcrumbs={[{ label: 'IOTREX' }, { label: 'AI Intelligence' }, { label: 'Preview Farms' }]}
        badges={
          <>
            <ClassificationBadge classification="REAL" label="6-TAB SHELL" />
            <ClassificationBadge classification="PLANNED" label="PHASES 8–11 PIPELINES" />
          </>
        }
        actions={
          <Button size="sm" onClick={() => navigate('/crop-doctor')}>
            Investigate with IO Crop Doctor
          </Button>
        }
      />

      <div className="flex flex-wrap gap-2">
        <DataFreshness source="Sentinel-2" status="insufficient_data" detail="Periodic (~5d nominal)" />
        <DataFreshness source="Drone" status="not_connected" detail="Not uploaded" />
      </div>

      <Tabs defaultValue="overview" className="space-y-4">
        <TabsList className="flex h-auto flex-wrap justify-start gap-1 bg-muted/70 p-1">
          {PREVIEW_TABS.map((tab) => {
            const Icon = tab.icon;
            return (
              <TabsTrigger key={tab.id} value={tab.id} className="gap-1.5 text-xs">
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </TabsTrigger>
            );
          })}
        </TabsList>

        <TabsContent value="overview" className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="border-border/80">
              <CardHeader>
                <CardTitle className="text-base">Area 1 · Farm Map &amp; Anomaly Polygons</CardTitle>
                <CardDescription>MapLibre GL JS + PostGIS boundary, sections &amp; 5-state overlays (Phase 3 &amp; 11).</CardDescription>
              </CardHeader>
              <CardContent className="flex h-48 items-center justify-center rounded-lg border border-dashed border-border bg-muted/40 text-xs text-muted-foreground">
                MapLibre canvas attaches in Phase 3
              </CardContent>
            </Card>
            <Card className="border-border/80">
              <CardHeader>
                <CardTitle className="text-base">Area 2 · Imagery Viewer</CardTitle>
                <CardDescription>True-colour Sentinel-2, NDVI (10m), NDRE (20m), and georeferenced drone overlays.</CardDescription>
              </CardHeader>
              <CardContent className="flex h-48 items-center justify-center rounded-lg border border-dashed border-border bg-muted/40 text-xs text-muted-foreground">
                No satellite or drone imagery uploaded yet
              </CardContent>
            </Card>
            <Card className="border-border/80">
              <CardHeader>
                <CardTitle className="text-base">Area 3 · Farm Health Panel</CardTitle>
                <CardDescription>Section health breakdown with explicit GREY insufficient-data guard.</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                <AreaStateBadge state="GREY" showCode />
                <span className="text-xs text-muted-foreground">
                  Awaiting valid cloud-masked observations.
                </span>
              </CardContent>
            </Card>
            <Card className="border-border/80">
              <CardHeader>
                <CardTitle className="text-base">Area 4 · AI Findings Panel</CardTitle>
                <CardDescription>Model version, evidence quality, confidence &amp; physical inspection guidance.</CardDescription>
              </CardHeader>
              <CardContent>
                <UncertaintyBanner code="no_satellite_observation" />
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="sentinel">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Satellite className="h-4 w-4 text-primary" /> IO Sentinel — Copernicus Sentinel-2 (Phase 8)
              </CardTitle>
              <CardDescription>
                CDSE STAC v1 catalogue search, farm-level SCL cloud masking, NDVI (10m B8/B4), and NDRE (20m B8A/B5).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <UncertaintyBanner code="satellite_too_cloudy" />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="drone">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Layers className="h-4 w-4 text-primary" /> Drone Intelligence (Phase 9)
              </CardTitle>
              <CardDescription>
                Single/batch uploads, quality gate, EXIF/GeoTIFF georeferencing. Ordinary RGB uploads never fabricate NDVI/NDRE.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <UncertaintyBanner code="drone_not_georeferenced" />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="ai-analysis">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Computer Vision &amp; U-Net Segmentation (Phase 10)</CardTitle>
              <CardDescription>Async job queue with versioned `ai_model_registry` tracking.</CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Segmentation masks, vegetation coverage %, and plant-gap density will appear here once Phase 10 workers are connected.
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="compare">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Historical Comparison (Date A vs Date B)</CardTitle>
              <CardDescription>Checks registration alignment, cloud quality, crop stage, and harvest activity before comparing.</CardDescription>
            </CardHeader>
            <CardContent>
              <UncertaintyBanner code="historical_data_insufficient" />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="findings">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Geographical Findings &amp; Inspection Queue</CardTitle>
              <CardDescription>Every finding links directly to its affected polygon and IO Crop Doctor investigation.</CardDescription>
            </CardHeader>
            <CardContent>
              <UncertaintyBanner code="conflicting_evidence" />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
