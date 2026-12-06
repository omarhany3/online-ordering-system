# Fork & Flame — Online Food Ordering System

Single-shop food ordering coursework project using React, CSS, JavaScript, Node.js, Express, PostgreSQL, Prisma and Socket.IO.

## Setup
1. Install Node.js 20+ and PostgreSQL.
2. Create a database named `food_ordering`.
3. Copy `.env.example` to `server/.env` and set DATABASE_URL plus long random JWT secrets.
4. From the repository root, run:

```powershell
npm ci
npm run db:generate -w server
npm run db:migrate -w server
npm run db:seed -w server
npm run dev
```

For PowerShell, create the local environment file with `Copy-Item .env.example server\.env`,
then edit it to use the PostgreSQL credentials and unique random JWT secrets for
your machine. Never commit the resulting file. `.env.example` uses placeholders.

Frontend: http://localhost:5173<br>
Backend: http://localhost:5000<br>
Health: http://localhost:5000/api/health

The health endpoint confirms the API process is responding; it does not confirm
PostgreSQL connectivity. Database-backed actions return HTTP 503 with a setup
hint when PostgreSQL is unavailable.

The advanced restaurant features use the forward-only migration
`server/prisma/migrations/20261206150000_advanced_restaurant_features`. Run
`npm run db:migrate -w server` before using them. In the administrator workspace,
open **Features & settings** to enable each feature and configure its rules.
Variant and meal-choice groups can target all products, selected products, or
selected categories. Order item choices and prices are snapshotted at checkout;
loyalty points are awarded only after eligible delivered orders.

Extras are managed separately from Add-ons in the Add-ons administrator page.
The forward-only migration
`server/prisma/migrations/20261206180100_separate_extras` creates their settings,
catalog, assignments, inventory, and order snapshots. Apply pending migrations
to the intended database before running the updated server; use a dedicated
local test database when validating the migration and checkout behavior.

Add-ons can optionally track stock; existing Add-ons remain unlimited by
default. The forward-only migration
`server/prisma/migrations/20261206190000_addon_inventory` adds stock fields and
backfills historical Add-on snapshot quantities from their order items.

## Demo accounts
All use password `Demo12345!`:
- admin@example.com (ADMIN)
- staff@example.com (STAFF)
- customer@example.com (CUSTOMER)

Change demo passwords before public deployment.

## Included
- Three roles enforced in backend middleware.
- bcrypt password hashing, HS256 JWTs, atomic refresh-token rotation, logout revocation, and client session renewal.
- Menu, category filtering, search and server pagination.
- Browser-persisted cart, checkout, order creation, stock deduction, order status workflow.
- Persisted notifications and Socket.IO realtime events.
- Paymob Unified Checkout for card payments in TEST MODE only; verified HMAC
  webhooks confirm payment and finalize stock exactly once.
- Admin aggregate dashboard and product/category management.
- Optional database-backed product variants, meal customization, loyalty points,
  favorites, reorder, moderated reviews, and order-status history. Administrators
  manage these features at `/admin/features`; each feature is disabled by default.
- PostgreSQL schema with order, inventory, delivery, coupon, and payment models,
  indexes, and seed data.
- Helmet, CORS allow-list, rate limiting, Zod validation, Prisma parameterized queries.
- API and PostgreSQL integration tests (database-backed tests require the dedicated test database).
- OpenAPI definition at [docs/openapi.yaml](docs/openapi.yaml), design and setup documentation under [docs/](docs/).
- CI verification workflow at [.github/workflows/ci.yml](.github/workflows/ci.yml); it does not deploy the application.

## Important
Card checkout uses Paymob TEST MODE only. Configure test keys, an integration ID,
the HMAC secret, and a publicly reachable HTTPS notification URL before using it;
Paymob cannot send webhooks to localhost. Live keys and non-Egypt Accept payment
hosts are rejected. No sandbox transaction has been claimed as verified. Never
use real card data or live credentials during development. Cloud deployment,
production payment verification, and full end-to-end/accessibility testing still
require owner credentials and verification. The CI workflow does not deploy.

## Checkout, cancellation, and stock

- `POST /api/v1/orders` requires a customer JWT. Each product can appear once,
  with 1–30 units per line. The server reserves available stock with a conditional
  decrement, reads each stored price while holding the product lock, and calculates
  money using decimals. Delivery is EGP 25 below EGP 500, otherwise free. The
  reservations, address, order, items, payment record, and notification commit
  together. If one product cannot be reserved, everything rolls back.
- `PATCH /api/v1/orders/:id/status` with `{"status":"CANCELLED"}` allows the owner,
  an admin, or staff (the existing staff permission) to cancel `PENDING` and
  `CONFIRMED` orders. `PREPARING`, `READY`, `OUT_FOR_DELIVERY`, and `DELIVERED`
  cannot be cancelled. The winning request changes the status, restores each
  item's stock, and saves a notification in one transaction. An authorized
  repeat returns `200` with the cancelled order and does not restore stock again.
  Real-time events are emitted only after commit.
- Invalid input returns `400`, missing products or orders return `404`, and
  stock conflicts or invalid transitions return `409`. When two status changes
  race, the loser may need to refresh and retry.

**Capstone explanation:** A PostgreSQL conditional update combines the stock
check and deduction into one operation. If two buyers race for the last unit,
the second update waits for the first and rechecks the stock before writing.
Cancellation uses the same idea on the order status: only the transaction
that changes it may put stock back. Product rows are updated in a consistent
order to reduce lock contention between multi-item requests.

The checkout button blocks duplicate in-flight submissions in the same screen.
Paymob intention retries reuse the existing order checkout, and verified webhook
events are deduplicated by transaction ID. There is no general order-creation
idempotency key: after a lost response, check My Orders before retrying. Paid
card orders cannot be cancelled without a refund; refunds are not implemented.

To enable test checkout, set the blank `PAYMOB_*` variables from the root
`.env.example` in `server/.env`, using Paymob dashboard **test-mode** values. Set
`PAYMOB_NOTIFICATION_URL` to the public HTTPS address ending in
`/api/v1/paymob/webhook`; use a secure tunnel for local sandbox testing. Deploy
the pending Prisma migrations to the intended database before using payment
routes or Extras.

### PostgreSQL order integration tests

Use a new, disposable PostgreSQL database on localhost whose name ends in
`_test`. Do not use a tunnel to a shared or production database. The suite
uses `TEST_DATABASE_URL`, ignores the application's normal `DATABASE_URL`,
sets its own JWT signing secret, and cleans up only the records it creates.
It skips when `TEST_DATABASE_URL` is unset.

After installing workspace dependencies (`npm ci` at the repository root), run
the following in PowerShell:

```powershell
$env:TEST_DATABASE_URL = "postgresql://localhost:5432/fork_flame_test?schema=public"
$env:DATABASE_URL = $env:TEST_DATABASE_URL
npx prisma validate --schema server/prisma/schema.prisma
npm run db:generate -w server
# Apply the forward-only migrations to this disposable test database:
npm run db:deploy -w server
npm test -w server
```

For ordinary app startup, configure `DATABASE_URL`, `JWT_ACCESS_SECRET`,
and `JWT_REFRESH_SECRET` as shown in `.env.example`.

## Project documentation

- [Capstone audit](docs/CAPSTONE_AUDIT.md) and [implementation plan](docs/IMPLEMENTATION_PLAN.md)
- [Software requirements](docs/SRS.md), [data model](docs/DATA_MODEL.md), and [system design](docs/SYSTEM_DESIGN.md)
- [User guide](docs/USER_GUIDE.md), [testing instructions](docs/TESTING.md), and [deployment readiness](docs/DEPLOYMENT.md)
- [OpenAPI definition](docs/openapi.yaml)
