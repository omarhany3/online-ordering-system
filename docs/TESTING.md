# Testing

## Automated checks

At the repository root:

```powershell
npm ci
$env:DATABASE_URL = "postgresql://localhost:5432/fork_flame_test?schema=public"
npx prisma validate --schema server/prisma/schema.prisma
npm run db:generate -w server
npm test -w server
npm run build -w client
```

The API suite includes health/404 behavior, unauthenticated guards, role denial,
malformed authorization, invalid input, and refresh-token rejection checks.
The database integration suite exercises transactional checkout, stock
conflicts/rollback, ownership, cancellation, concurrency and stock restoration.
Paymob unit tests cover test-key enforcement, amount conversion, intention
payloads, and the documented HMAC field order. The PostgreSQL suite also contains
verified success, pending-to-success, duplicate-callback, and failed-payment
cases; these require the dedicated test database and are not covered by the
unit-only run.

## PostgreSQL integration suite

Use only a disposable local PostgreSQL database whose name ends in `_test`.
Never point `TEST_DATABASE_URL` at a production/shared database. The suite
requires an initialized schema; on a newly created disposable database only:

```powershell
$env:TEST_DATABASE_URL = "postgresql://localhost:5432/fork_flame_test?schema=public"
$env:DATABASE_URL = $env:TEST_DATABASE_URL
npx prisma db push --schema server/prisma/schema.prisma
npm test -w server
```

Do not run `db push` against an existing application database without reviewing
the current schema and data implications first.

## Current evidence and limitations

- Backend API tests passed locally after changes; exact final counts are recorded
  in the implementation report.
- The PostgreSQL suite is skipped when `TEST_DATABASE_URL` is unset. It must not
  be described as passed unless actually run against PostgreSQL.
- A real Paymob sandbox checkout additionally requires dashboard test
  credentials and a publicly reachable HTTPS webhook URL. No card payment or
  webhook from Paymob is claimed as verified by the automated tests.
- Frontend production build is verified; no frontend test runner, browser
  automation, accessibility audit, or visual regression tests are configured.
- CI provisions an ephemeral PostgreSQL service and executes the integration
  suite in a disposable CI database.
