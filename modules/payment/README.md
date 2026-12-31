# SSLCommerz checkout

Use the [official v4 integration guide](https://developer.sslcommerz.com/doc/v4/) and [order validation reference](https://developer.sslcommerz.com/doc/v4/order-validation.html). The server uses form POST for session creation and authenticated GET for validation and session queries. Never log gateway URLs containing credentials, session keys or callback bodies.

## Configuration

Set the server variables from .env.example. Keep SSLCOMMERZ_STORE_ID and SSLCOMMERZ_STORE_PASS on the server. Use SSLCOMMERZ_STORE_IS_LIVE=false and sandbox credentials for tests. Set BETTER_AUTH_URL to the client origin. PAYMENT_CALLBACK_ORIGIN is the externally reachable Express origin without /api. Client NEXT_PUBLIC_API_URL points at that API origin without /api.

The local defaults support browser redirects. For gateway-to-server notifications configure public HTTPS and register /api/payments/ipn in the merchant panel. Keep sandbox data and live orders in separate environments. MongoDB must support transactions and the unique indexes created at startup.

## Workflow

1. The signed-in buyer posts listingId, expectedPrice and shippingAddress (name, phone, address, city, postcode) to /api/payments/init. The price is a stale-page check. Only the database determines the charge.
2. A partial unique index permits one reservation per listing. A buyer can resume the original session for up to 30 minutes. Opening a new checkout after expiry first queries the prior session. An expired charge that arrives after release is held for review.
3. The browser returns to /api/payments/success, /fail or /cancel by form POST. SSLCommerz can send /api/payments/ipn independently. The browser is redirected by HTTP 303. These endpoints do not depend on a login cookie.
4. The server checks the validation ID with SSLCommerz. Only a matching transaction, BDT amount, currency, successful validation and low risk can create an order. A MongoDB transaction records the receipt, confirms the order and marks the item sold. Duplicate notifications reuse the recorded result. A failed or cancelled callback alone never releases a listing.
5. The payment result pages read /api/payments/verify/:transactionId using the buyer token. Pending payments can be reconciled by session key even if the original callback was missed. /api/payments/me lists the buyer's history. /api/payments/admin supports status and search filters.
6. Review transactions require manual reconciliation with the gateway before fulfillment or refund. No automatic refund transfer is implemented. The admin order refund decision is separate from money movement.

## Sandbox checks

Use fictional contact details and a disposable test listing. Exercise success, failure, cancellation and high risk. Verify one confirmed order on success, no fulfillment on other outcomes, no second order on IPN replay, and no receipt for another account. Run npm test for the offline checks.
