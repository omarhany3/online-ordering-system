# Deployment Readiness

## Current state

[Cloudflare Pages](https://fork-flame.pages.dev/). The Express/Socket.IO API is
deployed at
`https://online-ordering-system-production-17294d14.up.railway.app` and uses the
Supabase PostgreSQL database. The API health, categories, products, Pages-origin
CORS, and frontend build have been verified. A real customer login and
authenticated Socket.IO session have not been verified during this release
check.

The existing backend starts an Express app through Node's HTTP server and adds
Socket.IO. Supabase is the PostgreSQL host, Railway runs the API, and Pages
continues to serve the frontend. This keeps the existing Express and Socket.IO
implementation instead of rewriting it for Workers.

The Cloudflare Pages project is deployed directly and is not connected to a Git
provider. The workspace itself has no Git metadata; the release source is the
private `omarhany3/online-ordering-system` repository. Verify Railway's service
and deployment branch before publishing source changes.

## Readiness gate

- The original nine-migration chain has been applied to a dedicated local
  PostgreSQL database and tested against synthetic legacy customer, product, inventory,
  order, and payment records. Those records remained intact; an order without
  prior history received one baseline status-history entry. Check the target
  environment's migration ledger before every deployment rather than assuming
  its current state.
- Extras adds the forward-only migration
  `server/prisma/migrations/20261206180100_separate_extras`. Apply it only after
  verifying a current backup and testing the migration and Extras checkout on a
  dedicated local database.
- Add-on stock adds the forward-only migration
  `server/prisma/migrations/20261206190000_addon_inventory`. Existing Add-ons
  default to unlimited stock, and historical snapshot quantities are backfilled
  from their order-item quantities. Back up the target database and test this
  migration with pending and confirmed Add-on orders before deployment.
- `server/.env` currently points to a non-loopback, non-test database. Do not
  run migrations or database tests with that URL; explicitly override both
  `TEST_DATABASE_URL` and `DATABASE_URL` with the dedicated local test URL.
- The backend suite and frontend production build pass locally. A locally
  signed Paymob refund callback reverses redeemed and earned loyalty points
  once; a real provider callback and partial-refund behavior are not covered.
- The history migration records each legacy order's status at migration time;
  it cannot reconstruct transitions that were never recorded.
- Before production migrations, take a backup and verify that it can be
  restored to an isolated, protected target. Never run
  `prisma migrate reset` or `db:seed` against production.

## Local production build

```powershell
npm ci
npm run db:generate -w server
$env:VITE_API_URL = "http://localhost:5000/api/v1"
$env:VITE_SOCKET_URL = "http://localhost:5000"
npm run build -w client
Remove-Item Env:VITE_API_URL, Env:VITE_SOCKET_URL
```

The API starts with `npm start -w server`. Configure the frontend's
`VITE_API_URL` and `VITE_SOCKET_URL` at build time for the chosen API origin.
The API needs a PostgreSQL `DATABASE_URL`, `PORT`, `CLIENT_URL`, and distinct
long random `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` values. Use
`.env.example` only as a variable-name template; never commit actual secrets.
Paymob card checkout is restricted to TEST MODE. Sandbox use additionally
requires the test secret/public keys, integration ID, HMAC secret, and a public
HTTPS `PAYMOB_NOTIFICATION_URL`; localhost callbacks cannot be verified.

## Supabase + Railway settings

1. Supabase uses the **Session pooler** connection string (port 5432), suitable
   for a persistent Node service. If the database password has been exposed,
   rotate it in Supabase and update Railway's `DATABASE_URL`.
2. The Railway service uses the repository root. Its build and runtime commands
   are:
   - Build command: `npm run db:generate -w server`
   - Pre-deploy/release migration command: `npm run db:deploy -w server`
   - Current start command: `npm run db:deploy -w server && npm start -w server`
   - Health check path: `/api/health`
   The current Railway config invokes migrations both before deployment and at
   startup; `migrate deploy` is idempotent, but the duplicate invocation can be
   removed from the start command. Never run migrations from the build command.
   Run them only after a verified backup and staging checks.
3. Add Railway variables: `DATABASE_URL` (Supabase Session Pooler URI),
   `CLIENT_URL=https://fork-flame.pages.dev`, `TRUST_PROXY_HOPS=1`, and separate
   strong values for `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`. Railway
   provides `PORT`; do not hard-code it. Never place secrets in Pages variables.
4. The current API origin is
   `https://online-ordering-system-production-17294d14.up.railway.app`. It is
   configured in `client/.env.production`. For future Pages builds, set
   `VITE_API_URL=https://online-ordering-system-production-17294d14.up.railway.app/api/v1`
   and `VITE_SOCKET_URL=https://online-ordering-system-production-17294d14.up.railway.app`
   under **Workers & Pages → fork-flame → Settings → Variables and Secrets**.
   Set Cloudflare Pages' root directory to the repository root, build command
   to `npm ci && npm run build -w client`, and output directory to
   `client/dist`. Railway's `CLIENT_URL` must exactly match
   `https://fork-flame.pages.dev`.
5. For Paymob TEST MODE, set the test-only `PAYMOB_*` variables in Railway and
   configure the processed callback as
   `https://online-ordering-system-production-17294d14.up.railway.app/api/v1/paymob/webhook`.
   Update the Paymob return URL and verify signed sandbox webhooks.
6. Before requesting deployment approval, test on staging: login and
   authorization, product management, checkout and inventory, all seven
   advanced features, order status transitions and Socket.IO tracking, Arabic
   and English layouts, and Paymob sandbox payment/webhook behavior. Do not use
   production credentials for local or staging tests.

## Dedicated local database verification

Create a separate local PostgreSQL database (for example `forkflame_test`) and
a database role restricted to it. Do not reuse the production `DATABASE_URL`.
Set both variables in the same PowerShell session so Prisma migrations and the
integration test target the dedicated test database:

```powershell
$env:TEST_DATABASE_URL = "postgresql://<test-user>:<URL-encoded-local-password>@localhost:5432/forkflame_test?schema=public"
$env:DATABASE_URL = $env:TEST_DATABASE_URL
npm run db:deploy -w server
npm test -w server
```

For data-preservation verification, use a sanitized isolated copy of the
pre-migration schema or synthetic baseline records. Compare `User`, `Product`,
`Order`, and `OrderItem` before and after applying migrations. Do not use a
production connection or run `prisma migrate reset`.

Railway usage and Supabase plan limits may incur charges or pause/sleep when
idle; review the providers' current pricing and availability settings before
deploying. The API now runs independently of the local device.
