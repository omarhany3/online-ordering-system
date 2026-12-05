# Software Requirements Specification

## Purpose and scope

Fork & Flame is a single-restaurant online ordering application. Customers
browse one café's menu, place orders for delivery, and view order status.
Authorized ADMIN and STAFF users manage orders; ADMIN users additionally manage
menu content and view dashboard statistics. The application does not implement
a marketplace or a live payment processor.

## User roles

| Role | Capabilities |
|---|---|
| CUSTOMER | Register, sign in, browse the public menu, maintain a browser cart, place orders, view own orders, and cancel eligible own orders. |
| STAFF | View orders and apply allowed order-status transitions. |
| ADMIN | Staff capabilities plus dashboard access and product/category management. |

Roles are enforced by backend middleware and order ownership checks. Public
registration creates CUSTOMER accounts only.

## Functional requirements

1. The public menu shows available products with category, description, price,
   optional image, search, category filtering, and pagination.
2. A customer can register and authenticate with a password stored as a bcrypt
   hash.
3. The customer can add menu items to a browser-held cart, adjust quantities,
   remove items, and submit an order with delivery address and CASH or demo CARD
   selection.
4. The server validates order lines, computes money from stored product prices,
   reserves stock, writes the order, payment record and notification within a
   database transaction, and returns a conflict if stock is unavailable.
5. A customer can view only their own order list and cancel eligible orders.
   Cancellation restores reserved stock once within a transaction.
6. STAFF and ADMIN can view orders and advance valid statuses. Socket.IO and
   stored notifications communicate status changes.
7. ADMIN can create/edit/disable products and create/edit/delete categories.
   Category deletion is rejected while products reference it.
8. ADMIN can view order/customer/product/revenue summary metrics.
9. API validation errors use 400, unauthenticated requests use 401,
   unauthorized roles use 403, missing resources use 404, and conflicts use
   409 where handled by the API.

## Non-functional requirements

- React and Vite frontend; Node.js and Express REST API; PostgreSQL through
  Prisma.
- Password hashing, signed short-lived JWT access tokens, hashed refresh-token
  records, role middleware, request validation, CORS allow-list, Helmet, and
  rate limiting.
- Monetary database columns use fixed-precision Decimal values.
- Responsive layouts include a narrow-screen breakpoint.
- Database operations must preserve stock and order consistency.

## Constraints and exclusions

- PostgreSQL is required for application functionality; it must be configured
  separately from source code.
- The browser cart is not a database entity and is stored in local browser
  storage.
- CARD is a demonstration selection only; no charge or refund is processed.
- Email, image hosting, cloud deployment, HTTPS and CI deployment require
  external services/credentials and are not claimed as active.
- There is no customer/staff account administration interface or order-status
  history entity in the current data model.
