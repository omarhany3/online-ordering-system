# User Guide

## Customer

1. Open the menu and browse/search or filter by category.
2. Add products to the cart; adjust quantities or remove items there.
3. Sign in or create an account before checkout.
4. Enter delivery address and choose CASH or the clearly demo-only CARD option.
5. Review the confirmation and use **My Orders** to view order status or cancel
   an eligible pending/confirmed order.

The cart is stored in this browser. The server recalculates the total and checks
current stock at order submission.

## Staff

Sign in with a STAFF account and open **Manage Orders**. Select only the next
valid status in the order workflow; the API rejects invalid transitions.
Staff does not receive product/category or dashboard administration access.

## Administrator

Sign in with an ADMIN account. **Menu Admin** supports category creation,
editing, and deletion, product creation and editing, and hiding/restoring
products from the public menu. A category with products cannot be deleted.
**Dashboard** shows aggregate metrics. Product image URLs must refer to an
externally hosted image; file upload is not implemented.

## UI guide

The layout uses responsive product cards, a top navigation bar, an order
summary, and stacked forms on narrow screens. Loading and error states appear
where data is fetched. No screenshot is included because a browser-based
visual/accessibility audit has not been run.
