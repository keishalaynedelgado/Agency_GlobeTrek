# GlobeTrek Booking

A travel agency website for group city tours. Customers browse packages, create an account and book a tour. They can pay in full or pay a 50% downpayment now and the balance later. A notification bell shows balance reminders and messages from the agency.

Every tour package is added on the **Destinations** page of the admin app (`../Travel_agency_admin`): countries and cities, with photos, prices, nights and departure dates. See [Destinations added by admins](#destinations-added-by-admins).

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
  booking-data.js   Booking rules, retired tours, and applyCatalog() for the added ones (used by browser AND server)
  catalog.js        Loads the destinations added by admins before a page runs
  home.js           Home page: Upcoming Trips cards
  packages.js       Tour Packages: country cards and search
  faq.js            FAQ page: draws the questions from /api/faq
  footer-faq.js     Footer FAQ links: one per topic from /api/faq (About, Contacts, Packages, Destination)
  booking.js        Booking popup: dates → traveler → payment → confirmation
  pay.js            Balance payment page (pay.html?ref=GT-XXXXXX)
  notifications.js  Notification bell on every page
  session.js        Logged-in user, header "Hi, Name / Log Out"
assets/     Images and flags (bundled by Vite)
server/
  api.js            All /api routes (accounts, bookings, payments, notifications, catalog, FAQ)
  catalog.js        Reads added destinations from the database; serves their photos
  db.js             SQLite tables and queries (including payment records)
  index.js          Production web server
  send-message.js   Agency tool for messaging customers
```

The country pages are a single template, `destination.html?country=china`. You can link to one tour with `&tour=shanghai`.

## Tours, prices and booking rules

Tours, prices, nights, dates and seats are all set on the admin app's **Destinations** page (see [Destinations added by admins](#destinations-added-by-admins)).

The booking rules are at the top of **`js/booking-data.js`**. The browser and the server both read it, so deadlines and amounts always match:

| Setting | Default | Meaning |
| --- | --- | --- |
| `DOWNPAYMENT_RATE` | `0.5` | Share paid up front with the downpayment option. |
| `BALANCE_DUE_DAYS` | `30` | The balance is due this many days before departure. Trips that leave sooner must be paid in full. |
| `BOOKING_CUTOFF_DAYS` | `7` | Online booking closes this many days before departure. |
| `PASSPORT_VALID_MONTHS` | `6` | The passport must be valid this long after the trip ends. |
| `MAX_TRAVELERS` | `10` | Largest group per online booking. |

**Retired tours.** The same file keeps `RETIRED_COUNTRIES` and `RETIRED_TOURS`: Shanghai (China) and Da Nang & Hoi An (Vietnam), with only their booked dates. They used to be built into this site and were taken off sale when all packages moved to the admin app. Bookings GT-HEJYK9 and GT-3364WL were made on them, so they're kept so those bookings still show their trip and can be paid. They're never listed or bookable, and their ids (`china`, `vietnam`, `shanghai`, `danang-hoian`) stay reserved, so a China added in the admin app gets the id `china-2`. Once those trips are over, they can be removed.

Dates are worked out in UTC.

## Destinations added by admins

Countries and cities added on the admin app's **Destinations** page are stored in this site's database (`catalog_countries`, `catalog_tours`, `catalog_slots`, and photos in `catalog_images`). The server creates these tables when it starts.

- `GET /api/catalog` returns the visible countries and their cities. `js/catalog.js` loads it before the home page, `packages.html`, `destination.html` and `pay.html` run, and `applyCatalog()` adds them to `COUNTRIES` and `TOURS`.
- Tour Packages (`js/packages.js`) shows a card for each visible country with at least one city. The home page's **Upcoming Trips** (`js/home.js`) shows up to three of them, the ones with the soonest departures still open for booking, and shows a "No packages yet" card when there are none.
- The server re-reads the tables before each API request, so prices, seats and dates are checked against the latest data when booking.
- Photos are served from `/api/catalog/image?id=…`.
- A hidden country isn't listed, and new bookings for it are refused. Existing bookings still show normally.

## FAQ page

The questions on `faq.html` are stored in the database (`faq_topics` and `faq_items`) and edited on the admin app's **FAQ** page. The first time the server starts with this version, it creates the tables and fills them with the questions that used to be written into `faq.html`.

- `GET /api/faq` returns the topics in order, each with its shown questions. Hidden questions, and topics with nothing shown, are left out. `js/faq.js` draws them.
- Answers are plain text: a blank line starts a new paragraph.
- Each topic's id is its anchor, so `faq.html#payment` jumps to it. The footer's FAQ links are built from the same topics (`js/footer-faq.js`), so a topic renamed or deleted in the admin app changes there too. Each question can be linked as `faq.html#q-<id>`, which opens it.

## Passport photos

When booking, the lead traveler uploads a photo of their passport's photo page, along with their passport number and expiry date. It's required. The browser resizes it (long side at most 2000 pixels, JPEG) before it's sent with the booking. The server checks that it's really a JPEG, PNG or WebP file of at most 4 MB, then stores it in `passport_photos` with the booking.

This site never serves passport photos. Only admins see them, on the admin app's **Payments** page. Bookings made before this have no photo.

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
- Passport photos are personal data: they're stored in the database file, which should be backed up and protected like the rest of it, and they're only shown to admins in the admin app.
