# System Design

## Architecture

```mermaid
flowchart LR
  Browser[React + Vite browser app]
  API[Express REST API]
  Socket[Socket.IO]
  DB[(PostgreSQL / Prisma)]
  Browser -->|JSON, JWT| API
  Browser <-->|JWT-authenticated events| Socket
  API --> DB
  API --> Socket
```

The API owns validation, authentication, authorization, price calculation, and
stock/order persistence. The browser does not submit trusted prices. Express
serves REST endpoints under `/api/v1`; the health probe is `/api/health`.
Socket.IO joins authenticated clients to a per-user room. The application can
persist notifications even if a live connection is absent.

## Main workflows

### Checkout

1. The customer sends product IDs, quantities, delivery address, and payment
   method.
2. The API validates the input and verifies the account is a CUSTOMER.
3. A Prisma transaction conditionally reserves products in sorted ID order and
   reads stored prices.
4. The transaction creates the address, pending order, order items, payment
   record, and notification. For tracked products, stock is reserved until
   confirmation.
5. Any validation/stock/database failure aborts the transaction. Realtime
   notification emission occurs after the committed operation returns.

### Paymob test payment

1. For a CARD order, the authenticated customer asks the API to create or resume
   a Paymob Intention. The API uses the stored order total and returns the hosted
   Unified Checkout URL.
2. Paymob sends a transaction notification to the configured public HTTPS
   webhook. The API verifies the documented SHA-512 HMAC, order reference,
   integration, currency, and amount before updating payment state.
3. A verified success atomically marks payment paid, confirms the order, and
   deducts tracked stock once. A verified failure/cancellation marks payment
   failed, cancels the order, and releases its stock reservation.
4. Transaction IDs deduplicate webhook retries. Browser redirect parameters
   never establish payment success. Live credentials are rejected.

### Cancellation and status

1. The API reads the order and checks role/ownership and allowed status
   transition.
2. A conditional status update claims the transition.
3. Cancellation restores every item quantity and stores a notification in the
   same transaction.
4. The committed update is emitted to the owner's Socket.IO room.
5. Repeated cancellation is idempotent and does not restore stock again.

## Text wireframes

These are structural descriptions, not screenshots:

- **Customer menu:** sticky brand/navigation header; hero; search input; category
  filters; responsive product cards; pagination; cart link.
- **Cart/checkout:** product rows with quantity controls/removal; order summary;
  delivery address and payment-method form; validation/error feedback.
- **Staff orders:** order number, customer, item summary, status selector, and
  order workflow controls.
- **Admin menu:** category form/list and product form/list with edit and
  availability controls; admin-only dashboard link.

Cloud topology, HTTPS termination, image storage, payment provider, and
deployment specifics remain dependent on the selected hosting provider.
