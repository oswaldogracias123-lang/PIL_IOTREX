# IOTREX — UI/UX Design System & 16-Page Route Plan

## 1. Visual Identity & Design Research
- **References:** `recent.design` (modern SaaS visual hierarchy, editorial whitespace, clean bento composition), `shadcn/ui` & `shadcn.io` (core accessible primitives), `React Bits` (subtle kinetic headings/transitions), `Aceternity UI` (bento grids, interactive cards, spotlight accents), `Mobbin` (SaaS layout/mobile patterns — MCP currently requires paid plan).
- **Aesthetic:** Precision scientific agricultural SaaS — calm, high-contrast, information-rich, nature-grounded.
- **Colour Tokens (CSS Variables — no hardcoded page colours):**
  - Primary: Deep Forest `#14532d`, Botanical `#15803d`, Sage `#4d7c0f` / `#dcfce7`, Warm Off-White `#fafaf7`, Stone `#f4f4f0`, Charcoal `#18181b`.
  - Functional Area States: Healthy `#16a34a` (Green), Monitor `#eab308` (Yellow), Inspect Soon `#f97316` (Orange), Priority Inspection `#dc2626` (Red), Insufficient Data `#71717a` (Grey), Informational `#2563eb` (Blue).
- **Typography:** `Geist` / `Inter` / `Manrope` + `font-variant-numeric: tabular-nums` on all numeric metrics, areas, coordinates, and financial columns.
- **Motion Policy:** Selective `motion/react` & ReactBits transitions only; zero constantly moving backgrounds on operational/map screens; full `prefers-reduced-motion` support.

---

## 2. Exact 16-Page Navigation & Route Plan (Part 4)

| Group | # | Page | Route | Primary Layout |
|---|---|---|---|---|
| **OVERVIEW** | 01 | Dashboard | `/dashboard` | Bento metrics + map preview + weather + timeline |
| **FARM MANAGEMENT** | 02 | My Farms | `/farms` | Card/table grid + Farm detail drawer |
| | 03 | Digital Farm Map | `/map` | Full-height MapLibre workspace + layer/section/anomaly drawers |
| | 04 | Crop Management | `/crops` | Crop cycle table + stage timeline + comparison view |
| **AI INTELLIGENCE** | 05 | Preview Farms | `/preview-farms` | 4-area split intelligence workspace (6 internal tabs) |
| | 06 | IO Crop Doctor + Crop Risk Prediction | `/crop-doctor` | 2 internal tabs: Investigation assistant + Risk engine |
| **SOIL & ENVIRONMENT** | 07 | Soil Intelligence | `/soil` | Upload + OCR verification split view + sample history |
| | 08 | Weather Intelligence | `/weather` | Farm-coordinate current + hourly/daily + risk cards |
| **FARM OPERATIONS** | 09 | Farm Activities | `/activities` | Calendar / Timeline / Table ledger |
| | 10 | Irrigation Management | `/irrigation` | Schedule + actual logs + optional field sensor card |
| | 11 | Expense Management | `/expenses` | Ledger table + category/monthly/crop summaries (INR) |
| | 12 | Harvest & Revenue | `/harvest` | Harvest inventory + multi-sale revenue & profit ledger |
| **REPORTS & HISTORY** | 13 | Farm Analytics | `/analytics` | Multi-domain Recharts workspace + CSV/Excel/PDF export |
| | 14 | Farm History | `/history` | Filterable chronological audit & digital twin timeline |
| **ACCOUNT & SUPPORT** | 15 | Notifications | `/notifications` | Categorised inbox + deep links to map/Crop Doctor |
| | 16 | Settings & Profile | `/settings` | Profile, units/i18n, notifications, field sensor, security, export |

*Supporting (non-16) routes:* `/login`, `/register`, `/onboarding` (9-step resumable wizard), `/inspect/:alertId` (mobile-first field inspection flow).

---

## 3. Core Reusable Component Library (32+ Components)
Built on `shadcn/ui`:
`AppSidebar`, `AppHeader`, `PageHeader`, `Breadcrumbs`, `FarmSelector`, `GlobalSearch`, `NotificationCenter`, `ProfileMenu`, `MetricCard`, `StatusBadge`, `DataFreshness`, `EvidenceTraceability`, `UncertaintyBanner`, `EmptyState`, `ErrorState`, `LoadingSkeleton`, `DataTable`, `FilterBar`, `DateRangeSelector`, `ChartCard`, `MapPanel`, `MapLayerControl`, `SectionDetailsPanel`, `AnomalyDetailsPanel`, `EvidenceCard`, `AIJobStatus`, `FileUploader`, `ImageGallery`, `InspectionForm`, `ConfirmationDialog`, `ActivityTimeline`, `ReportViewer`, `ExportMenu`.

### Mandatory DataFreshness & Uncertainty States
- `DataFreshness` statuses: `Live`, `Recently updated`, `Updated`, `Delayed`, `Stale`, `Unavailable`, `Not connected`, `Insufficient data`.
- All 16 explicit uncertainty states (Addendum §46) render dedicated `UncertaintyBanner` explanations and recovery actions — never showing `0` or `Green` for missing data.

---

## 4. Mobile-First Field Inspection & i18n
- **Mobile Field Flow:** Alert → Affected polygon → Navigate → Start inspection → Camera capture with photo guidance → Notes + Outcome → Offline queue + sync status (`Pending / Synced / Conflict`).
- **i18n (India-First, Global-Ready):** `react-i18next` translation keys from Phase 1 (`en` initial, `hi` & regional Indian languages ready), configurable `INR`, `acres/hectares`, `°C`, Indian date formatting, and farm-level country support.
