# Data Model

The PostgreSQL schema is defined in
[server/prisma/schema.prisma](../server/prisma/schema.prisma). The diagram describes the ten implemented models; role and workflow values are
enums, not separate tables.

```mermaid
erDiagram
  USER ||--o{ ADDRESS : owns
  USER ||--o{ ORDER : places
  USER ||--o{ NOTIFICATION : receives
  USER ||--o{ REFRESH_TOKEN : has
  CONTACT_MESSAGE {
    uuid id PK
    string name
    string email
    string subject
    string message
    datetime createdAt
  }
  CATEGORY ||--o{ PRODUCT : groups
  ADDRESS o|--o{ ORDER : delivery_for
  ORDER ||--|{ ORDER_ITEM : contains
  PRODUCT ||--o{ ORDER_ITEM : referenced_by
  ORDER ||--o| PAYMENT : records
  USER {
    uuid id PK
    string email UK
    string passwordHash
    enum role
  }
  CATEGORY {
    uuid id PK
    string name UK
    string slug UK
  }
  PRODUCT {
    uuid id PK
    uuid categoryId FK
    decimal price
    int stock
    boolean available
  }
  ADDRESS {
    uuid id PK
    uuid userId FK
    string street
    string city
  }
  ORDER {
    uuid id PK
    string orderNumber UK
    uuid userId FK
    uuid addressId FK
    decimal subtotal
    decimal deliveryFee
    decimal total
    enum status
  }
  ORDER_ITEM {
    uuid id PK
    uuid orderId FK
    uuid productId FK
    int quantity
    decimal unitPrice
    decimal lineTotal
  }
  PAYMENT {
    uuid id PK
    uuid orderId FK, UK
    enum method
    enum status
    decimal amount
  }
  NOTIFICATION {
    uuid id PK
    uuid userId FK
    boolean read
  }
  REFRESH_TOKEN {
    uuid id PK
    uuid userId FK
    string tokenHash UK
    datetime expiresAt
    datetime revokedAt
  }
```

## Integrity and implementation notes

- `User.email`, category name/slug, order number, refresh-token hash, and
  `Payment.orderId` are unique.
- Product category, order owner, order line product/order, address owner,
  payment order, notification owner and refresh-token owner are relations.
- Product prices, order totals, payment amount and line totals use
  `Decimal(10,2)`.
- Stock is an integer; checkout reserves it through a conditional update.
- User deletion cascades to addresses, notifications and refresh tokens. Order
  deletion cascades to order items and payment. Product/category restrictions
  preserve historical references.
- There is no persisted Cart, cart-item, order-status-history, or role-assignment
  model. The frontend cart is browser-local; roles use a PostgreSQL enum.
- Public contact form submissions are validated and stored in `ContactMessage`;
  the endpoint is rate limited and does not require an account.

No live database schema comparison was possible in the current environment.
The Prisma schema was generated successfully; see [TESTING.md](./TESTING.md).
