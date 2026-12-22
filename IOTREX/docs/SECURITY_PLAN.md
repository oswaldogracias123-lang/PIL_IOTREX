# IOTREX — Security & Data Privacy Plan

## 1. Authentication & Authorization
- **Identity Provider:** Supabase Auth (email/password verification, secure HTTP-only/PKCE sessions, password reset).
- **RBAC Extensibility (Addendum §47):** `farm_memberships` supports `owner`, `manager`, `field_worker`, `expert`, and `viewer` enforced at both Express API middleware and PostgreSQL RLS.
- **Protected Routes:** All 16 main pages require authenticated session + completed/resumable onboarding context.

## 2. Database & Tenant Isolation
- **Row Level Security (RLS):** Mandatory on every farmer-owned table (`farms`, `farm_sections`, `crop_cycles`, `satellite_observations`, `drone_uploads`, `affected_areas`, `crop_doctor_reports`, `soil_reports`, `expenses`, `harvest_records`, `alerts`, `notifications`, etc.).
- **Zero Direct Privileged Access:** Frontend never receives `SUPABASE_SERVICE_ROLE_KEY`, DB connection strings, satellite secrets, or private provider keys.
- **Cross-Tenant Tests:** Automated RLS tests verifying User A cannot read, mutate, or request signed URLs for User B's farms or imagery.

## 3. Storage & Upload Validation
- **Private Buckets:** `drone-imagery`, `crop-doctor-photos`, `inspection-photos`, `soil-reports`, `expense-bills`, `exports`.
- **Signed URLs:** Short-lived signed URLs issued only after server-side ownership verification.
- **File Security:** MIME/magic-byte check, max size limits, corruption check, image pixel decompression-bomb guard.

## 4. Audit Logging & Privacy Rights
- Immutable `audit_logs` on farm/boundary edits, crop assignments, model deployments, alert status transitions, financial edits, permission changes, and data exports.
- Settings & Profile provides **Export Personal Data**, **Export Farm Data**, **Revoke Connected Services (field sensor)**, and **Account Deletion** with explicit destructive confirmation.
