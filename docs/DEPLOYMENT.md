# Deployment Readiness

## Current state

The React/Vite frontend has been deployed to
[Cloudflare Pages](https://fork-flame.pages.dev/). The site returns HTTP 200, but
the API is currently exposed through a temporary Quick Tunnel at
`https://adventures-yang-supervisor-spin.trycloudflare.com`. Health, categories,
and products have been verified through the Pages origin, and the menu renders.
This is still not a stable deployment: login, ordering, admin operations, and
payments depend on the local API process and temporary tunnel staying online.

No backend Worker, stable API hostname, Hyperdrive connection, or fixed HTTPS
Paymob webhook has been deployed. The configured Prisma database connection was
verified with a read and a write inside a rolled-back temporary-table
transaction; this does not verify connectivity from Cloudflare or application
workflows.

The existing backend starts an Express app through Node's HTTP server and adds
Socket.IO. The repository now includes a Render Blueprint at `render.yaml` for
the current Node API and its Prisma migrations. Supabase is the recommended
PostgreSQL host; Render runs the API, and Pages continues to serve the frontend.
This keeps the existing Express and Socket.IO implementation instead of
rewriting it for Workers.

The workspace is not connected to a Git remote and no Supabase or Render
project has been provisioned, so these cloud resources cannot be created from
this checkout yet.

## Local production build

```powershell
npm ci
npm run db:generate -w server
npm run build -w client
```

The API starts with `npm start -w server`. Configure the frontend's
`VITE_API_URL` and `VITE_SOCKET_URL` at build time for the chosen API origin.
The API needs a PostgreSQL `DATABASE_URL`, `PORT`, `CLIENT_URL`, and distinct
long random `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` values. Use
`.env.example` only as a variable-name template; never commit actual secrets.
Paymob card checkout is restricted to TEST MODE. Sandbox use additionally
requires the test secret/public keys, integration ID, HMAC secret, and a public
HTTPS `PAYMOB_NOTIFICATION_URL`; localhost callbacks cannot be verified.

## Supabase + Render deployment steps

1. Create a Supabase PostgreSQL project. In **Connect**, choose the **Session
   pooler** connection string (port 5432), which is suitable for a persistent
   Node service and avoids depending on IPv6-only direct connectivity. Keep its
   password private.
2. Put this workspace in a Git repository and connect that repository to Render.
   Create a Render Blueprint from `render.yaml`. Set `DATABASE_URL` to the
   Supabase session-pooler URI; Render generates distinct JWT secrets. The
   build runs `prisma migrate deploy`, then starts Express and Socket.IO.
3. Wait for the Render service to become healthy at `/api/health`. Its proxy
   trust is limited to one hop. Keep the Render API host and Supabase database
   credentials out of the frontend.
4. Set the Cloudflare Pages build variables to
   `VITE_API_URL=https://<render-host>/api/v1` and
   `VITE_SOCKET_URL=https://<render-host>`, then rebuild and redeploy Pages.
   The Render `CLIENT_URL` must exactly match `https://fork-flame.pages.dev`.
5. For Paymob TEST MODE, set the test-only `PAYMOB_*` variables in Render and
   use `https://<render-host>/api/v1/paymob/webhook` as the processed callback.
   Update the Paymob return URL and verify signed sandbox webhooks.
6. Test health, CORS, login, product reads, order creation, inventory,
   cancellation, Socket.IO notifications, and Paymob sandbox payments.

The Blueprint uses Render's free plan to avoid unexpected charges. Free
services may sleep while idle, and free Supabase projects may pause after
extended inactivity; the first request can be delayed. Upgrade the services if
the storefront must stay warm and available without cold starts.
