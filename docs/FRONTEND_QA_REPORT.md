# Fork & Flame Frontend QA Report

## Scope and status key

This audit covers the React frontend only. No backend code, database schema, or
API behavior was changed. Missing API responses and CORS failures are recorded
as backend integration requirements, not frontend defects.

- **PASS** — exercised and working in the tested environment.
- **FAIL** — exercised and found broken.
- **NOT TESTED** — not verified; no pass is implied.
- **BACKEND REQUIRED** — depends on an available API or authenticated backend.

## Pages and routes

The 13 registered route patterns in `client/src/App.jsx` were checked:

| Route | Result |
| --- | --- |
| `/` | PASS — direct load and refresh |
| `/menu` | PASS — direct load and refresh; catalog data is backend-dependent |
| `/products/:id` | PASS — route resolves; product data is backend-dependent |
| `/contact` | PASS — direct load and refresh |
| `/cart` | PASS — local cart interactions exercised |
| `/checkout` | PASS — client-side validation exercised; order submission is backend-dependent |
| `/orders` | PASS — route resolves; order data is backend-dependent |
| `/manage` | PASS — route resolves; authenticated content is backend-dependent |
| `/dashboard` | PASS — route resolves; authenticated content is backend-dependent |
| `/admin/menu` | PASS — route resolves; authenticated content is backend-dependent |
| `/login` | PASS — route and required-field validation exercised |
| `/register` | PASS — route and required-field validation exercised |
| `*` (not found) | PASS — localized not-found page rendered |

All 13 patterns were loaded directly at each of the eight viewport widths below
in English and Arabic (208 route/language/viewport combinations). Browser
history, direct URL loading, and refresh were checked. **PASS:** no horizontal
overflow was observed.

| Viewport width | Result |
| ---: | --- |
| 320, 375, 390, 430 px | PASS — mobile widths |
| 768, 1024 px | PASS — tablet/small desktop widths |
| 1366, 1920 px | PASS — desktop/wide desktop widths |

`/orders/:id` is not a registered route. A direct visit to `/orders/123` renders
the localized not-found page. Order-detail routing is therefore **NOT PRESENT**
in the current frontend route table.

## Visual system, color, and typography

**PASS:** the shared tokens in `client/src/style.css` now use the requested
palette consistently:

- Charcoal: `#171717`
- Burnt orange: `#D97736`
- Warm cream: `#F5EFE6`
- Warm brown: `#79513A`
- White: `#FFFFFF`

The browser theme color in `client/index.html` is warm cream. Green remains only
for semantic success/availability states; warning and error states retain their
own semantic colors. The layout and route behavior were preserved.

Browser contrast checks used the computed token colors and WCAG relative
luminance:

| Foreground / background | Contrast |
| --- | ---: |
| Charcoal on cream | 15.68:1 |
| Warm brown on cream | 6.02:1 |
| Burnt orange on charcoal, or charcoal on orange | 5.67:1 |
| White on warm brown | 6.88:1 |
| Muted text on cream | 5.83:1 |
| Burnt orange on cream | 2.77:1 |

Because orange on cream is below the 3:1 large-text threshold, the highlighted
homepage heading text uses the existing warm-brown token instead. Orange remains
the primary action fill with charcoal text, and is used for decorative accents,
icons, borders, and on dark surfaces where contrast is adequate.

**PASS:** Inter and Cairo loaded in the browser. The English and Arabic
translation files each contain 291 keys with matching placeholders. Arabic RTL
and English LTR were exercised.

## Interactions exercised

- **PASS:** primary navigation, mobile navigation, browser back/forward, and
  language switching.
- **PASS:** menu search input, contact branch anchor, and telephone link.
- **PASS:** contact, login, and registration required-field validation; contact
  validation was also checked in Arabic.
- **PASS:** cart increase/decrease/remove and totals using a temporary local
  cart fixture (EGP 225.00 → EGP 325.00 → EGP 225.00). The fixture was removed
  after testing.
- **PASS:** checkout client-side validity states. No payment or order success
  was simulated.
- **NOT TESTED:** every filter/sort combination and all controls on authenticated
  dashboards.
- **BACKEND REQUIRED:** real catalog/product data, authentication, contact
  submission, checkout/order creation, customer order history, and staff/admin
  data or mutations.

## Images, loading, and errors

- **PASS:** the homepage hero image loaded; Inter and Cairo font requests
  completed. Product-card images include explicit dimensions and lazy loading.
- **BACKEND REQUIRED:** real product imagery and catalog states depend on API
  data; they could not be comprehensively checked with the API unavailable.
- **PASS:** route-level loading and validation states rendered during browser
  checks. The frontend build retains the lazy-loaded admin menu route.
- **PASS:** after a catalog request failed, the homepage replaced its loading
  status with a localized error alert.
- **BACKEND REQUIRED:** requests to `http://localhost:5000/api/v1` produced
  CORS/network errors in the browser. These include catalog/category and
  product requests. They were not changed or classified as frontend defects.
- **NOT TESTED:** external image failure and throttled-network behavior across
  every page.

## Accessibility and responsive behavior

- **PASS:** visible keyboard focus and reduced-motion styling were checked.
- **PASS:** form labels/required-field messages, button/link semantics, Arabic
  direction, and viewport overflow were sampled in both locales.
- **NOT TESTED:** automated axe/WCAG scan, full screen-reader testing, and
  exhaustive keyboard traversal of all authenticated screens.

## Performance and production build

**PASS:** `npm run build` completed with Vite 6.4.6 after the final palette and
contrast adjustment:

| Output | Size | Gzip |
| --- | ---: | ---: |
| Main JavaScript | 370.23 kB | 115.53 kB |
| Admin menu JavaScript chunk | 9.78 kB | 2.88 kB |
| CSS | 39.37 kB | 7.85 kB |
| HTML | 0.88 kB | 0.48 kB |

The production preview served the route paths successfully. No Lighthouse,
FCP/LCP/INP/CLS, API latency, or before/after performance measurements were
captured; no performance scores or improvements are claimed.

## Remaining issues and follow-up

1. **BACKEND REQUIRED:** configure the API/CORS origin and provide working
   catalog, product, account, checkout, order, and staff/admin endpoints before
   those workflows can be verified end to end.
2. **NOT PRESENT:** there is no `/orders/:id` route; add one only with the
   intended order-detail UI and API contract.
3. **NOT TESTED:** complete authenticated customer/staff/admin workflows,
   automated accessibility scanning, and performance measurements.
4. No frontend test runner or browser automation suite is configured; browser
   checks above were performed manually.
