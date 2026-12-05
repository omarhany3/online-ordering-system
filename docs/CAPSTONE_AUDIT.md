# Fork & Flame Capstone Audit

## Status definitions

- **PASS** — Implemented and verified with the available checks.
- **PARTIAL** — Implementation exists, but an important behavior or verification
  remains incomplete.
- **MISSING** — Not implemented.
- **BLOCKED** — Requires an unavailable database, external account, credential,
  or deployment access.

Verification results below distinguish source inspection, local automated
checks, and blocked database/live-service checks. A successful build alone is
not treated as proof that a database-backed workflow works.

## Final requirements checklist

| Requirement | Status | Implementation and evidence | Remaining work / verification |
|---|---|---|---|
| Single-restaurant concept | PASS | One shared menu and ordering flow; no restaurant tenancy in [client/src/App.jsx](../client/src/App.jsx), [server/src/app.js](../server/src/app.js), or [server/prisma/schema.prisma](../server/prisma/schema.prisma). | Source inspection and frontend build. |
| Required React, Node, Express, PostgreSQL, Prisma stack | PASS | React/Vite client and Express/Prisma/PostgreSQL server remain in use. React Router and Zod were upgraded without changing the stack. | Dependency installation and frontend build passed; Prisma schema validation passed. |
| Responsive UI and application routing | PARTIAL | Responsive CSS and React routes exist in [client/src/App.jsx](../client/src/App.jsx), [client/src/AdminMenu.jsx](../client/src/AdminMenu.jsx), [client/src/style.css](../client/src/style.css). Loading/error/empty states were improved. | Build passes; no automated browser, mobile, accessibility, or visual regression suite. Some routes rely on component-level role checks rather than a reusable route guard. |
| Registration, login, password hashing | PARTIAL | Registration/login use Zod and bcrypt; client saves tokens after auth. Database initialization failures now return HTTP 503 with a setup hint. | Login failure was reproduced as a missing-PostgreSQL condition; successful auth still needs a configured database. Existing tests verify malformed input, not successful auth. |
| ADMIN, STAFF, CUSTOMER authorization | PARTIAL | Role middleware, customer ownership checks, and admin-only endpoints remain backend-enforced in [server/src/auth.js](../server/src/auth.js), [server/src/order-service.js](../server/src/order-service.js), [server/src/app.js](../server/src/app.js). Tests verify customers cannot create products/categories and staff cannot view the admin dashboard. | Admin/staff/customer successful database-backed route matrix and own-order visibility tests require PostgreSQL and remain unrun. |
| JWT, refresh rotation, logout | PARTIAL | JWT uses HS256; server startup rejects missing, placeholder, short, or duplicate secrets. Refresh-token rotation is transactional and conditionally claims the old token; client refreshes once and clears expired sessions. | Invalid-token/guard tests pass; concurrent refresh integration test was added but is skipped without PostgreSQL. Tokens remain in browser localStorage, which is an XSS exposure trade-off. |
| Relational schema and data integrity | PARTIAL | Nine Prisma models, foreign keys, uniqueness constraints, indexes, and `Decimal(10,2)` monetary fields in [server/prisma/schema.prisma](../server/prisma/schema.prisma). | Prisma generation and schema validation pass. No local database is listening, so connectivity/current-schema comparison was not possible. There is no existing migration directory to review; no migration was applied. |
| Menu browse, categories, search, pagination | PARTIAL | Public list endpoints validate pagination/category filters; UI shows loading, empty, retry, and error states in [server/src/app.js](../server/src/app.js), [client/src/App.jsx](../client/src/App.jsx). | Syntax, role/input tests, and build pass. Actual menu/category data access needs PostgreSQL. |
| Product detail view | PARTIAL | Added public product detail endpoint and React details route with category, description, price, stock, and add-to-cart action. | Build and malformed-ID test pass; a valid product query needs PostgreSQL. |
| Cart add/update/remove and persistence | PARTIAL | Cart is stored in browser localStorage, quantity changes/removal work, and per-product quantity is capped at 30. | Build verified; no automated browser interaction test. Client-side cart contents are untrusted and server validation remains authoritative. |
| Checkout, delivery, payment selection | PARTIAL | Checkout submits product IDs/quantities/address/payment choice; server uses stored prices, stock checks, Decimal totals, and transaction logic in [server/src/order-service.js](../server/src/order-service.js). CARD uses Paymob Unified Checkout in TEST MODE only. | Paymob unit/HMAC tests pass; PostgreSQL webhook tests are skipped without `TEST_DATABASE_URL`. No sandbox transaction was claimed as verified. |
| Order history, detail, tracking, cancellation | PARTIAL | Customer list includes expandable item/address/payment details and cancellation for eligible statuses. Ownership and status rules are enforced server-side. | Database integration suite is skipped; end-to-end customer flow was not run. |
| Transactional checkout/cancellation workflows | PARTIAL | Checkout reservation/rollback and idempotent cancellation/stock restore are implemented; PostgreSQL tests cover rollback, races, ownership and stock. | Integration behaviors are present as tests but remain unverified here because PostgreSQL is unavailable. |
| Live status updates and notification fallback | PARTIAL | Socket.IO uses authenticated per-user rooms; notifications persist in the database; app listens for order/notification events. | No full notification-center UI or DB-backed reconnect/fallback test; requires database and live Socket.IO exercise. |
| Admin dashboard and staff order workflow | PARTIAL | Admin summary endpoint; staff/admin order page has order details, allowed status transitions, loading/error/empty states. | Build passes; dashboard/order database queries and status changes remain unverified without PostgreSQL. |
| Product/category management | PARTIAL | Added ADMIN-only menu management UI for product create/edit/availability and category create/edit/delete; API schemas reject unknown/empty updates and validate IDs. | UI build and API role/input guards pass. CRUD persistence and category conflict handling require PostgreSQL. |
| Customer/staff account administration | MISSING | User roles exist; public registration creates customers only. | No admin UI/API to create, deactivate, or manage staff/customer accounts. Do not expose role assignment through registration. |
| REST validation, errors, pagination | PARTIAL | `/api/v1`, centralized errors, product/order pagination validation, route ID validation, and status schemas are implemented in [server/src/app.js](../server/src/app.js). | Focused API validation/authorization tests pass. Not every route has uniform pagination/filtering or a fully standardized response envelope. |
| OpenAPI/API documentation | PARTIAL | [docs/openapi.yaml](./openapi.yaml) documents auth, menu, orders, roles, schemas, and common errors; YAML parsed successfully and contains 17 paths. | No Swagger UI and no official OpenAPI schema validator or endpoint-to-spec conformance test was run. |
| Security controls | PARTIAL | Helmet, CORS allow-list, rate limiting, Zod, Prisma, bcrypt, explicit HS256, atomic refresh rotation, startup secret checks, and role middleware. `.env` files are ignored. | `npm audit` still reports 9 advisories (7 high, 2 moderate); `npm audit --omit=dev` reports 7 high. Fixes recommend major/transitive changes, including a Socket.IO client downgrade, so no force-upgrade was applied. localStorage tokens and demo seed credentials require deployment safeguards. |
| Backend automated tests | PARTIAL | [server/test/api.test.js](../server/test/api.test.js) now exercises guards, role denial, malformed inputs, pagination filters, and refresh rejection; [server/test/order-postgres.test.js](../server/test/order-postgres.test.js) covers DB workflows and atomic refresh. | `npm test -w server`: 26 passed, 1 skipped. The PostgreSQL suite is one skipped test group; its individual transactional cases and newly added concurrent refresh case did not execute. |
| Frontend automated tests | MISSING | No frontend test runner or interaction test suite exists. | Add browser/component tests when a supported test harness is selected. |
| SRS, data model, system design, user/testing/deployment docs | PARTIAL | Added [SRS.md](./SRS.md), [DATA_MODEL.md](./DATA_MODEL.md), [SYSTEM_DESIGN.md](./SYSTEM_DESIGN.md), [USER_GUIDE.md](./USER_GUIDE.md), [TESTING.md](./TESTING.md), and [DEPLOYMENT.md](./DEPLOYMENT.md). | The UI guide is text wireframes, not screenshots; documentation does not claim unverified integrations. Review against instructor-specific formatting requirements. |
| README setup and feature docs | PASS | [README.md](../README.md) now has PowerShell setup/test commands, links to docs, menu admin, CI and database/payment limitations. | PostgreSQL-based setup could not be completed on this machine. |
| CI/CD checks | PARTIAL | Added [.github/workflows/ci.yml](../.github/workflows/ci.yml) for npm ci, Prisma validation/generation, ephemeral PostgreSQL integration tests, and frontend build. YAML syntax parsed successfully. | Workflow was not run by GitHub; no deployment job is configured. |
| Cloud deployment, HTTPS, managed database | BLOCKED | No provider, hosting access, domain, or credentials are present. [DEPLOYMENT.md](./DEPLOYMENT.md) records prerequisites. | Owner must select/provision services and verify TLS/health after deployment. No deployment URL is claimed. |
| PostgreSQL connectivity and migrations | BLOCKED | Port 5432 connection probe failed; no PostgreSQL service/client is available. No migrations were applied and no data was modified. | Provide a dedicated local PostgreSQL instance; inspect any existing schema before migration. |
| Payment/email/image hosting/external services | PARTIAL | Paymob test-mode intention, Unified Checkout, and HMAC webhook handling are implemented; live payment is disabled. Email and image URLs remain external. | Test dashboard credentials, a public HTTPS callback, and PostgreSQL integration execution are required to verify sandbox checkout. No real/sandbox transaction is claimed. |

## Final verification record

| Check | Result | Evidence |
|---|---|---|
| Dependency install/update | PASS | Workspace install succeeded after manifest updates. |
| Prisma Client generation | PASS | `npm run db:generate -w server` generated Prisma Client 6.19.3. |
| Prisma schema validation | PASS | `npx prisma validate --schema server/prisma/schema.prisma` succeeded with a local-only URL; this validates schema syntax, not DB connectivity. |
| Backend tests | PARTIAL | `npm test -w server`: 27 total, 26 passed, 0 failed, 1 skipped (PostgreSQL suite). |
| PostgreSQL connectivity | BLOCKED | `Test-NetConnection localhost -Port 5432` returned `False`. |
| PostgreSQL integration tests | BLOCKED | Skipped because `TEST_DATABASE_URL` and local PostgreSQL were unavailable. No database was initialized or changed. |
| Frontend production build | PASS | `npm run build -w client` succeeded after the final UI changes. |
| OpenAPI/CI YAML syntax | PASS | Parsed with `js-yaml`; OpenAPI has 17 paths and CI has one verification job. This is syntax validation, not official schema/action validation. |
| Local development URLs | PASS | `http://localhost:5173` and `http://localhost:5000/api/health` returned HTTP 200. Database-backed pages show an explicit API error until PostgreSQL is configured. |
| Sign-in database failure | PARTIAL | Login request reproduced; API now returns HTTP 503 with `Database unavailable. Start PostgreSQL and verify DATABASE_URL.` rather than a generic 500. |
| Dependency security audit | PARTIAL | `npm audit`: 7 high and 2 moderate; no critical. Force remediation not applied because it requires breaking dependency changes. |
| Cloud deployment / HTTPS | BLOCKED | No external hosting or domain access. |
