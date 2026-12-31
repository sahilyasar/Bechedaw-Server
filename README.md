# Bechedaw Server

The Express API for Bechedaw, a marketplace for buying and selling secondhand goods. Buyers can search listings, save favorites, pay for orders and review delivered purchases. Sellers manage listings and fulfillment. Admins approve sellers, moderate listings and handle refund requests.

[Live API](https://bechedaw-server-mu-ruddy.vercel.app) · [Browse categories](https://bechedaw-server-mu-ruddy.vercel.app/api/categories) · [Frontend repository](https://github.com/sahilyasar/bechedaw-client)

## Run locally

Use Node.js 24, npm and a MongoDB deployment that supports transactions, such as MongoDB Atlas or a local replica set.

```sh
git clone https://github.com/sahilyasar/Bechedaw-Server.git
cd Bechedaw-Server
npm ci
cp .env.example .env
```

Set `MONGODB_URI` in `.env`. The server uses the `BecheDaw` database and creates indexes on startup. Give the database user permission to create indexes. For authenticated requests, run the frontend against the same database.

Run `npm run dev` to start the server with automatic restarts. Use `npm start` for a normal start or `npm test` to run the Node.js test suite.

Open [the local server](http://localhost:8000/) and expect `Bechedaw server is running`. Then try [the categories endpoint](http://localhost:8000/api/categories) to check database reads.

## Configuration

Use [`.env.example`](.env.example) as a template. Keep credentials in your local `.env` or deployment settings.

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | MongoDB connection string |
| `PORT` | Local HTTP port, defaults to `8000` |
| `BETTER_AUTH_URL` | Frontend origin for CORS and token verification, defaults to `http://localhost:3000` |
| `IMGBB_API_KEY` | Image hosting for uploads processed with Sharp |
| `GEMINI_API_KEY` | Enables Gemini to interpret shopping questions in English and Bangla |
| `GEMINI_MODEL` | Defaults to `gemini-3.5-flash-lite` |
| `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASS` | Merchant credentials for checkout and validation |
| `SSLCOMMERZ_STORE_IS_LIVE` | Use `false` with sandbox credentials for testing |
| `PAYMENT_CALLBACK_ORIGIN` | Public HTTPS server origin for gateway callbacks, without `/api` |

## Authentication and API routes

The frontend issues a Better Auth JWT. Send it as `Authorization: Bearer <token>` on protected requests. The server uses JOSE to verify the signature against the frontend's `/api/auth/jwks` endpoint, checks the issuer, audience and expiration, then loads the user from MongoDB to enforce access rules.

| Feature | Example requests |
| --- | --- |
| Public catalog | `GET /api/categories`, `GET /api/listings`, `GET /api/listings/:id` |
| Shopping assistant | `POST /api/assistant` |
| Wishlist | `GET /api/wishlist`, `POST /api/wishlist/:id`, `DELETE /api/wishlist/:id` |
| Selling | `POST /api/seller-applications`, `POST /api/images`, `POST /api/listings` |
| Checkout | `POST /api/payments/init`, `GET /api/payments/verify/:id` |
| Purchases and sales | `GET /api/orders`, `GET /api/sales`, `POST /api/reviews` |
| Dashboards | `GET /api/dashboard/user`, `GET /api/dashboard/seller`, `GET /api/dashboard/admin` |
| Administration | `GET /api/admin/users`, `GET /api/admin/listings`, `GET /api/admin/orders` |

## SSLCommerz checkout

The server validates payment details with SSLCommerz before marking an order paid. A browser redirect alone cannot confirm payment. Register `/api/payments/ipn` on the public API origin in the merchant panel so notifications can reach the server even if the buyer closes the browser. Refund requests require manual settlement.

See the [checkout guide](modules/payment/README.md) for validation rules and sandbox testing.

## Project structure and deployment

- [`modules/`](modules/) groups routes and business logic by feature.
- [`middlewares/auth.js`](middlewares/auth.js) verifies tokens and enforces roles.
- [`config/db.js`](config/db.js) connects to MongoDB and creates indexes.
- [`index.js`](index.js) starts the local HTTP listener. [`app.js`](app.js) builds the Express app and exports the Vercel handler.

On Vercel, set `BETTER_AUTH_URL` to the deployed frontend origin and `PAYMENT_CALLBACK_ORIGIN` to the public API origin. In the frontend, set `NEXT_PUBLIC_API_URL` to the same public API origin without `/api`. Redeploy after changing environment variables.
