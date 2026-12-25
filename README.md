# Caterly Server

REST API for Caterly, a catering booking platform for Dhaka. Customers book catering packages, catering managers run the events, and an admin manages the platform.

Repository: https://github.com/officialbondondatta/caterly_server

The Next.js client (caterly_client) handles login with BetterAuth. This server verifies the JWT that BetterAuth issues and enforces every role, price and status rule on its own.

## Live links

- **API:** https://caterly-server-beta.vercel.app (health check at `/api/health`)
- **Website:** https://caterly-bondon.vercel.app

## Stack

- Node.js 20+, Express 5, TypeScript (ESM)
- MongoDB native driver (shared database with the client's BetterAuth collections)
- jose for JWT verification against BetterAuth's JWKS
- zod for request validation
- Stripe for verifying payments
- Cloudinary for signed image uploads
- Google Gemini for Caterly Assistant

## npm packages

| Package | Used for |
| --- | --- |
| `express` | REST API |
| `mongodb` | Database driver and aggregation pipelines |
| `jose` | Verifying BetterAuth JWTs against the client's JWKS |
| `zod` | Request validation |
| `cors` | Allowing requests from the client's origin |
| `dotenv` | Loading environment variables |
| `stripe` | Verifying Checkout sessions and refunds |
| `cloudinary` | Signing image uploads |
| `@google/genai` | Caterly Assistant (Gemini) |
| `tsx`, `typescript` and `@types/*` | Running and type checking TypeScript (dev) |
| `better-auth`, `@better-auth/mongo-adapter` | Used by the seed script to create demo accounts (dev) |

## Features

- **JWT verification on every private route.** Tokens are checked against `BETTER_AUTH_URL/api/auth/jwks` (issuer and audience included). Role and active status are reloaded from the database on every request, so a role change or deactivation applies at once.
- **Role middleware:** `verifyToken`, `verifyAdmin`, `verifyManager`, `verifyCustomer`.
- **Server-side search, filter, sort and pagination** for packages, bookings, users, payments and reviews.
- **Server-side pricing.** Total = price per person x guests, calculated from the package. Price or status fields sent by the client are ignored.
- **Booking workflow:** Pending → Confirmed or Rejected → Preparation → In Progress → Completed → Paid. Each step is an atomic update on the current status, so steps can't be skipped or applied twice.
- **Payments:**
  - Stripe Checkout sessions are verified on the server, with a unique transaction id like `CTL-20261223-AB12CD34`.
  - A unique index stops a booking being paid twice; a wrong amount or a second payment is refunded automatically.
  - Transaction statuses: Pending, Paid, Failed and Refunded. A completed booking that isn't paid yet shows as Awaiting Payment.
- **MongoDB aggregation pipelines** for the customer, manager and admin dashboards (`/api/stats/*`).
- **Notifications** at each booking and payment step.
- **Reviews and package ratings**, with admin moderation.
- **Caterly Assistant**, a chat powered by Gemini. It answers from the live package list and the booking rules. Logged-in customers can also ask about their own bookings.

## Run locally

```bash
npm install
cp .env.example .env   # fill in the values
npm run seed           # categories, demo caterers, packages, customers and booking history
npm run dev
```

The API runs on http://localhost:5050. Check it at http://localhost:5050/api/health.

Login needs the Next.js client running too (http://localhost:3000), because it issues the tokens and serves the JWKS.

## Environment variables

| Name | Required | Description |
| --- | --- | --- |
| `PORT` | no | Local port, default 5050 (macOS AirPlay uses 5000) |
| `NODE_ENV` | no | `production` hides error details |
| `CLIENT_URL` | yes | Allowed frontend origins, comma-separated |
| `MONGODB_URI` | yes | MongoDB connection string |
| `MONGODB_DB` | yes | Database name, the same one the client uses (`caterly`) |
| `BETTER_AUTH_URL` | yes | URL of the Next.js app (JWT issuer, audience and JWKS host) |
| `CLOUDINARY_CLOUD_NAME` | yes | Cloudinary account |
| `CLOUDINARY_API_KEY` | yes | Cloudinary account |
| `CLOUDINARY_API_SECRET` | yes | Cloudinary account |
| `STRIPE_SECRET_KEY` | yes | Stripe test secret key (`sk_test_...`) |
| `GEMINI_API_KEY` | yes | Key from https://aistudio.google.com/apikey |
| `GEMINI_MODEL` | no | Model to try first. Fallbacks: gemini-3.5-flash-lite, gemini-3.1-flash-lite, gemini-3.8-flash |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | no | Lets `npm run seed` create an admin |
| `SEED_DEMO_PASSWORD` | no | Password for demo accounts, default `CaterlyDemo#2026` |

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Start with reload |
| `npm run build` / `npm start` | Compile to `dist` and run it |
| `npm run typecheck` | Type check only |
| `npm run seed` | Upload seed photos to Cloudinary and create demo data. Safe to run again; nothing is duplicated |
| `npm run seed:fresh` | Same, but rebuilds the demo bookings so their dates line up with today |

## Demo accounts

All demo accounts use the password `CaterlyDemo#2026`, or `SEED_DEMO_PASSWORD` if it's set.

| Role | Email |
| --- | --- |
| Catering manager (Shorshe Kitchen) | shorshe.kitchen@example.com |
| Catering manager (Tandoor Table) | tandoor.table@example.com |
| Customer | customer.demo@example.com |
| Customers | sadia.islam@, tanvir.kabir@, rumana.chowdhury@, imran.hossain@example.com |

The customer account `customer.demo@example.com` has:
- a completed, unpaid booking, to try the Stripe payment
- a paid booking with no review yet
- a pending booking that can be cancelled, or accepted by Shorshe Kitchen

Admins are created by setting `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD`. Everyone who registers gets the Customer role; only an admin can make someone a manager or an admin.

## API

Send private requests with `Authorization: Bearer <token>`. The client gets the token from BetterAuth at `/api/auth/token`.

Errors return `{ "message": "...", "errors": { "field": "..." } }`, with status 400, 401, 403, 404, 409, 429 or 5xx.

**Public**

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/health` | API and database status |
| GET | `/api/categories` | Categories with package counts |
| GET | `/api/categories/:idOrSlug` | One category |
| GET | `/api/packages` | `search`, `category`, `minPrice`, `maxPrice`, `sort` (newest, price_asc, price_desc, popular), `page`, `limit` |
| GET | `/api/packages/price-range` | Lowest and highest price |
| GET | `/api/packages/featured` | Featured packages |
| GET | `/api/packages/:id` | Package with menu and caterer |
| GET | `/api/reviews/testimonials` | Recent 4 and 5 star reviews |
| GET | `/api/reviews/package/:packageId` | Package reviews with star breakdown |
| POST | `/api/assistant/chat` | `{ messages: [{ role, content }] }` → `{ reply, packages }` |

**Any logged-in user**

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/auth/me` | The user and role the API sees |
| GET, PATCH | `/api/profile` | Own name, photo and phone |
| GET | `/api/uploads/signature?folder=` | Signed Cloudinary upload parameters |
| GET | `/api/notifications` | `unread`, `page` |
| GET | `/api/notifications/unread-count` | Unread count |
| PATCH | `/api/notifications/read-all`, `/api/notifications/:id/read` | Mark as read |
| DELETE | `/api/notifications/:id` | Delete one |
| GET | `/api/bookings/:id` | Booking details (the customer, its manager, or an admin) |
| GET | `/api/payments/:id` | Transaction details (same access rule) |

**Customer**

| Method | Path | Description |
| --- | --- | --- |
| POST | `/api/bookings/quote` | Price for a package and guest count |
| POST | `/api/bookings` | Request a booking |
| GET | `/api/bookings/my` | `status` (including Awaiting Payment), `page` |
| PATCH | `/api/bookings/:id/cancel` | Cancel while Pending |
| POST | `/api/payments/checkout-verify` | Verify a Stripe Checkout session and record the payment |
| GET | `/api/payments/my` | Payment history |
| POST | `/api/reviews` | Review a completed, paid booking |
| GET | `/api/reviews/my` | Own reviews |
| GET | `/api/stats/customer` | Dashboard numbers and charts |

**Catering manager**

| Method | Path | Description |
| --- | --- | --- |
| GET, POST | `/api/manager/packages` | Own packages, create one |
| GET, PATCH, DELETE | `/api/manager/packages/:id` | View, edit, delete (archived if it has bookings) |
| PATCH | `/api/manager/packages/:id/availability` | Pause or resume bookings |
| GET | `/api/manager/bookings` | `status`, `search`, `from`, `to`, `sort`, `page` |
| GET | `/api/manager/bookings/counts` | Count per status |
| PATCH | `/api/manager/bookings/:id/accept`, `/reject` | Decide a pending request |
| GET | `/api/manager/events` | `view` = upcoming, ongoing, completed, all |
| GET | `/api/manager/events/calendar?month=YYYY-MM` | Events in a month |
| PATCH | `/api/manager/events/:id/progress` | Move to the next status |
| GET | `/api/payments/manager` | Payments received with summary |
| PATCH | `/api/profile/business` | Business details |
| GET | `/api/reviews/manager` | Reviews of own packages |
| GET | `/api/stats/manager` | Dashboard numbers and charts |

**Admin**

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/admin/users` | `role`, `search`, `status`, `sort`, `page` |
| GET | `/api/admin/users/:id` | User with recent bookings |
| PATCH | `/api/admin/users/:id/role`, `/status` | Change role, activate or deactivate |
| GET, POST | `/api/admin/managers` | Managers with stats, make an existing user a manager |
| GET | `/api/admin/managers/:id` | Manager with packages and bookings |
| PATCH | `/api/admin/managers/:id/status` | Activate or deactivate (hides their packages) |
| GET | `/api/admin/bookings` | All bookings: `status`, `search`, `manager`, `payment`, `from`, `to` (event date, YYYY-MM-DD), `sort`, `page` |
| GET | `/api/admin/bookings/counts` | Booking counts per status |
| GET | `/api/admin/bookings/managers` | Caterers that have bookings, for the caterer filter |
| PATCH | `/api/admin/bookings/:id/cancel` | Cancel a reported or fraudulent booking. Needs a `reason`; paid bookings are refused. Notifies the customer and caterer |
| GET | `/api/admin/packages` | All packages with filters |
| GET, PATCH, DELETE | `/api/admin/packages/:id` | View, edit, remove |
| PATCH | `/api/admin/packages/:id/visibility`, `/featured` | Show or hide, feature |
| POST, PATCH, DELETE | `/api/categories`, `/api/categories/:id` | Manage categories |
| GET | `/api/payments/admin` | All transactions with summary |
| GET | `/api/reviews/admin` | All reviews |
| PATCH | `/api/reviews/:id/visibility` | Hide or show a review |
| GET | `/api/stats/admin` | Platform analytics |

## Deploy on Vercel

1. Import this repository in Vercel. Vercel detects Express and uses the default export of `src/app.ts`. No `vercel.json` is needed. Locally, `src/index.ts` starts the server with `listen`.
2. Add the environment variables above. Set `NODE_ENV=production`, `CLIENT_URL` to the deployed client URL, and `BETTER_AUTH_URL` to the deployed client URL as well.
3. In MongoDB Atlas, allow access from anywhere (`0.0.0.0/0`), since Vercel has no fixed IPs.
4. Deploy, then open `/api/health`. It should report `"database": "ok"`.
5. Put the server URL in the client's `NEXT_PUBLIC_API_URL`.
