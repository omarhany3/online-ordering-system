# Implementation Plan

This plan follows the final audit in [CAPSTONE_AUDIT.md](./CAPSTONE_AUDIT.md).
No database reset, destructive migration, production write, or credential
fabrication was performed.

## Execution status

1. **DONE — Validate backend contracts and safety**
   - Added focused role/input/pagination tests and rejected malformed bearer
     headers.
   - Added startup validation for distinct random JWT secrets.
   - Kept database integration coverage isolated behind a local `_test` URL.

2. **DONE — Complete API and session behavior**
   - Tightened product/category/order query and mutation schemas and added
     product detail retrieval.
   - Made refresh-token rotation transactional and single-use; added client
     refresh/session-expiry handling.
   - Added explicit menu errors and a visible product detail route.

3. **PARTIAL — Complete management workflows**
   - Added ADMIN-only product/category UI and order details/allowed transitions.
   - CRUD persistence, dashboard queries and staff workflows still need a live
     disposable PostgreSQL verification.
   - Customer/staff account administration is not implemented.

4. **PARTIAL — Improve customer workflow**
   - Persisted cart, 30-item cap, product details and order-detail/cancel UI are
     implemented.
   - Browser interaction tests and a notification-center/fallback UI remain.
   - Card remains explicitly labeled as a non-processing demo option.

5. **DONE — Document current behavior and API contracts**
   - Added OpenAPI, SRS, ERD/data model, system workflow, user, testing, and
     deployment documents and updated README PowerShell instructions.
   - Official OpenAPI schema validation and screenshots remain unverified.

6. **PARTIAL — Add CI and run available verification**
   - Added CI with an ephemeral PostgreSQL service; workflow YAML parsed.
   - Backend tests: 26 passed and the PostgreSQL suite skipped; frontend build,
     Prisma generation/validation and API/YAML checks passed.
   - The CI run itself and all PostgreSQL integration cases remain unverified.

7. **BLOCKED — External services and database**
   - Cloud hosting, HTTPS, managed PostgreSQL, payment processing, and other
     credentialed integrations remain blocked until the project owner provides
     provider access and secrets.

## Remaining work in priority order

1. Run the application against an owner-provided disposable PostgreSQL database
   and verify checkout, cancellation, refresh rotation, and CRUD integrations.
2. Triage the remaining npm advisories; do not apply `npm audit fix --force`
   without reviewing its breaking dependency changes.
3. Add frontend/browser interaction tests and a notification fallback view.
4. Add account administration only if required by the instructor's rubric.
5. Run the GitHub workflow and provision cloud deployment only after provider,
   domain, and secret access are available.

## Verification gates

- Every code change must preserve the PostgreSQL/Prisma architecture.
- No migration is applied in the absence of a known disposable database and
  reviewed migration plan.
- Report unit/API tests separately from skipped PostgreSQL integration tests.
- Do not mark cloud deployment or payment processing complete without live,
  owner-authorized verification.
