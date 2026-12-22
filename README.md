# GlobeTrek Booking

A travel agency website for group city tours in Asia (China, Malaysia, Korea, Japan, Singapore and Vietnam). Customers browse packages, create an account and book a tour. They can pay in full or pay a 50% downpayment now and the balance later. A notification bell shows balance reminders and messages from the agency.

The six built-in countries are in `js/booking-data.js`. Admins can add more countries and cities, with photos, prices, nights and departure dates, on the **Destinations** page of the admin app (`../Travel_agency_admin`). See [Destinations added by admins](#destinations-added-by-admins).

### Payment review

Every payment (the downpayment or full payment when booking, and the balance later) is saved as a **pending** payment record in the `payments` table. It's taken off the booking's balance only once an admin accepts it on the **Payments** page of the admin app (`../Travel_agency_admin`). Until then the customer sees "Payment being confirmed" in the notification bell and on the balance page, and can't pay the balance yet. When it's accepted, they get a "Payment confirmed" message.

An admin can also **reject** a payment with a message (for example, the payment wasn't received). The booking and its seats stay as they were. The customer gets "Payment not confirmed" with that message, and a **Pay again** button in the bell. `pay.html` then shows the message and takes the payment again: the downpayment or full payment if that was rejected, otherwise the balance.

Booking status: `payment_pending` (first payment not accepted yet, or rejected) → `downpayment_paid` (downpayment accepted, balance owing) → `paid` (everything accepted). `paid_cents` only counts accepted payments.

The first time the server starts with this version, it records what existing bookings had already paid as accepted payments, so their balances don't change.

> **Payments are simulated.** No money is charged. The card form is checked in the browser, and only the last 4 digits are sent to the server, for the receipt. Before going live, connect a real payment provider such as Stripe, PayPal or Alipay. Use its hosted checkout so card details never touch this site.

## Requirements

- **Node.js 22.13 or newer.** The server uses Node's built-in SQLite (`node:sqlite`), so there's no separate database to install. Node may print `ExperimentalWarning: SQLite is an experimental feature`; that's expected.

## Getting started

```sh
npm install
npm run dev
```

This opens the site in your browser with the API running alongside it. Accounts and bookings are saved in `data/globetrek.db`, which is created on first run. The `data/` folder is git-ignored. Delete it to start with an empty database.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` (or `npm start`) | Development server with live reload, plus the API. |
| `npm run build` | Builds the site into `dist/`. |
| `npm run preview` | Serves the built `dist/` with the API, for a last check before deploying. |
| `npm run serve` | Production server (`server/index.js`): serves `dist/` and the API on port 3000. Run `npm run build` first. |
| `npm run message` | Sends a message to a customer's notification bell (see below). |

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Port for `npm run serve`. |
| `DB_PATH` | `data/globetrek.db` | Where the SQLite database is stored. |
| `TRUST_PROXY` | off | Set to `1` when the site runs behind a reverse proxy or load balancer (nginx, a hosting platform). Without it, rate limits treat every visitor as the proxy's IP address, so one busy period can lock everyone out of logging in. |

## Project layout

```
index.html, packages.html, destination.html, ...   Pages (one HTML file each)
css/        Styles. base.css is shared; the rest are per page.
js/         Browser scripts, one per page plus shared modules:
  booking-data.js   Built-in countries and tours, booking rules, and applyCatalog() for added ones (used by browser AND server)
  catalog.js        Loads the destinations added by admins before a page runs
  booking.js        Booking popup: dates → traveler → payment → confirmation
  pay.js            Balance payment page (pay.html?ref=GT-XXXXXX)
  notifications.js  Notification bell on every page
  session.js        Logged-in user, header "Hi, Name / Log Out"
assets/     Images and flags (bundled by Vite)
server/
  api.js            All /api routes (accounts, bookings, payments, notifications, catalog)
  catalog.js        Reads added destinations from the database; serves their photos
  db.js             SQLite tables and queries (including payment records)
  index.js          Production web server
  send-message.js   Agency tool for messaging customers
```

The country pages are a single template, `destination.html?country=china`. You can link to one tour with `&tour=shanghai`.

## Editing tours, prices and dates

This section is about the built-in tours. To add a country or city without editing code, use the admin app (see [Destinations added by admins](#destinations-added-by-admins)).

The built-in tour data lives in **`js/booking-data.js`**. The browser and the server both read it, so prices, seat counts and deadlines always match.

Each tour in `TOUR_LIST` has:

- `price`: per person, in USD
- `nights`: the trip is `nights + 1` days long
- `dates`: one `"YYYY-MM-DD:seats"` entry per departure, separated by spaces. `seats` is how many places are sold online, and `0` means sold out. Seats already booked are subtracted automatically.
- `itinerary`: one line per day
- `photo` (optional): create a `public/images/tours/` folder, put the photo there, and set for example `photo: "/images/tours/shanghai.jpg"`. Without a photo, the card uses the country photo.

The booking rules are at the top of the same file:

| Setting | Default | Meaning |
| --- | --- | --- |
| `DOWNPAYMENT_RATE` | `0.5` | Share paid up front with the downpayment option. |
| `BALANCE_DUE_DAYS` | `30` | The balance is due this many days before departure. Trips that leave sooner must be paid in full. |
| `BOOKING_CUTOFF_DAYS` | `7` | Online booking closes this many days before departure. |
| `PASSPORT_VALID_MONTHS` | `6` | The passport must be valid this long after the trip ends. |
| `MAX_TRAVELERS` | `10` | Largest group per online booking. |

**Adding a new country** also takes the country itself in `COUNTRIES` (with a photo in `assets/images/` and a flag in `assets/flags/`), plus its card on `packages.html`.

Dates are worked out in UTC.

## Destinations added by admins

Countries and cities added on the admin app's **Destinations** page are stored in this site's database (`catalog_countries`, `catalog_tours`, `catalog_slots`, and photos in `catalog_images`). The server creates these tables when it starts.

- `GET /api/catalog` returns the visible added countries and their cities, and cities added to built-in countries. `js/catalog.js` loads it before `packages.html`, `destination.html` and `pay.html` run, and `applyCatalog()` adds them to `COUNTRIES` and `TOURS`. The pages then treat them like built-in ones.
- The server re-reads the tables before each API request, so prices, seats and dates are checked against the latest data when booking.
- Photos are served from `/api/catalog/image?id=…`.
- Added countries get a card on Tour Packages automatically once they have a city. They have no flag.
- A hidden country isn't listed, and new bookings for it are refused. Existing bookings still show normally.

## Messaging a customer

After emailing or chatting with a customer, post a copy to their account so it appears in their notification bell:

```sh
npm run message -- ana@example.com "Your visa documents" "We emailed you the checklist."
npm run message -- ana@example.com "Hotel upgrade" "Good news, you're upgraded!" --chat --from "Mika (GlobeTrek)"
```

The customer must already have an account. `--chat` labels it as a chat reply instead of an email. `--from` sets the sender name. The command writes to the database in `DB_PATH`, so run it on the machine (or against the database) the live site uses.

## Security notes

- Passwords are hashed with scrypt. Sessions are random tokens in an `HttpOnly` cookie, and only a hash of each token is stored.
- Seats are checked and booked in one database transaction, so two people can't take the last seat.
- Logins and sign-ups are rate-limited per IP address: 8 failed logins per email, 30 failed logins per IP, and 10 sign-ups per IP, each per 15 minutes. The limits are kept in memory, so they reset when the server restarts.
- The session cookie is marked `Secure` automatically when the site is served over HTTPS.
