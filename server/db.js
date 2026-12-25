// SQLite database for GlobeTrek accounts and bookings (uses Node's built-in node:sqlite, Node 22.5+).
//
// Booking status: 'payment_pending' (first payment not accepted yet) → 'downpayment_paid'
// (downpayment accepted, balance owing) → 'paid' (all accepted). paid_cents only counts
// payments an admin has accepted; see the payments table. If the first payment is rejected,
// the booking stays 'payment_pending' (seats still held) until the customer pays again.
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { DOWNPAYMENT_RATE } from "../js/booking-data.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const DB_PATH = process.env.DB_PATH || resolve(root, "data", "globetrek.db");

mkdirSync(dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    first_name    TEXT    NOT NULL,
    last_name     TEXT    NOT NULL,
    email         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT    NOT NULL,
    terms_accepted_at TEXT NOT NULL,
    created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
    last_login_at TEXT
  );

  -- Only a SHA-256 hash of each session token is stored, never the token itself.
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT    PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT    NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT    NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

  -- Tour bookings. Card numbers are never stored: only the last 4 digits.
  CREATE TABLE IF NOT EXISTS bookings (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    reference       TEXT    NOT NULL UNIQUE,
    user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tour_id         TEXT    NOT NULL,
    slot_start      TEXT    NOT NULL,
    travelers       INTEGER NOT NULL,
    lead_name       TEXT    NOT NULL,
    email           TEXT    NOT NULL,
    phone           TEXT    NOT NULL,
    birth_date      TEXT    NOT NULL,
    nationality     TEXT    NOT NULL,
    gender          TEXT    NOT NULL,
    passport_no     TEXT    NOT NULL,
    passport_expiry TEXT    NOT NULL,
    payment_option  TEXT    NOT NULL CHECK (payment_option IN ('down', 'full')),
    payment_method  TEXT    NOT NULL CHECK (payment_method IN ('card', 'alipay', 'paypal')),
    card_last4      TEXT,
    total_cents     INTEGER NOT NULL,
    paid_cents      INTEGER NOT NULL,
    balance_due     TEXT,
    status          TEXT    NOT NULL,
    created_at      TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_bookings_slot ON bookings(tour_id, slot_start);
  CREATE INDEX IF NOT EXISTS idx_bookings_user ON bookings(user_id);

  -- Messages from the agency to a customer's account (emails sent, chat replies, booking notices).
  -- Shown in the notification bell; read_at is set once the customer opens the panel.
  CREATE TABLE IF NOT EXISTS messages (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    channel    TEXT    NOT NULL CHECK (channel IN ('email', 'chat', 'system')),
    sender     TEXT    NOT NULL DEFAULT 'GlobeTrek Booking',
    subject    TEXT    NOT NULL,
    body       TEXT    NOT NULL,
    created_at TEXT    NOT NULL DEFAULT (datetime('now')),
    read_at    TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_messages_user ON messages(user_id, created_at);
`);

// Columns added after the first release: add them to databases that don't have them yet.
const bookingCols = new Set(db.prepare("PRAGMA table_info(bookings)").all().map((c) => c.name));
for (const [name, type] of [
  ["balance_paid_at", "TEXT"],
  ["balance_method", "TEXT"],
  ["balance_card_last4", "TEXT"],
]) {
  if (!bookingCols.has(name)) db.exec(`ALTER TABLE bookings ADD COLUMN ${name} ${type}`);
}

// Payment records. Every payment a customer makes (the downpayment or full payment when
// booking, and the balance later) is saved here as 'pending'. An admin then accepts or rejects
// it in the admin app (Travel_agency_admin, Payments). Only accepted payments count towards
// bookings.paid_cents. A rejected one carries the admin's message, and the customer pays again.
const paymentsTable = (name) => `
  CREATE TABLE ${name} (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    booking_reference TEXT    NOT NULL REFERENCES bookings(reference) ON DELETE CASCADE,
    user_id           INTEGER NOT NULL,
    kind              TEXT    NOT NULL CHECK (kind IN ('downpayment', 'full', 'balance')),
    amount_cents      INTEGER NOT NULL CHECK (amount_cents > 0),
    method            TEXT    NOT NULL CHECK (method IN ('card', 'alipay', 'paypal')),
    card_last4        TEXT,
    status            TEXT    NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
    created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
    accepted_at       TEXT,
    accepted_by       INTEGER, -- the admin's user id; NULL for payments recorded before payment review
    rejected_at       TEXT,
    rejected_by       INTEGER, -- the admin's user id
    rejection_note    TEXT     -- the admin's message to the customer
  )`;

// Created (or upgraded) in one transaction with the first-start fill below, so a crash
// can't leave it half done.
db.exec("BEGIN IMMEDIATE");
try {
  const existing = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'payments'").get();
  const hadPayments = Boolean(existing);
  if (!existing) {
    db.exec(paymentsTable("payments"));
  } else if (!existing.sql.includes("'rejected'")) {
    // Tables from before rejections existed: SQLite can't change a CHECK, so copy the rows
    // into a new table (ids and all) and swap it in. Its trigger goes with the old table.
    db.exec(`
      ${paymentsTable("payments_new")};
      INSERT INTO payments_new (id, booking_reference, user_id, kind, amount_cents, method, card_last4,
                                status, created_at, accepted_at, accepted_by)
        SELECT id, booking_reference, user_id, kind, amount_cents, method, card_last4,
               status, created_at, accepted_at, accepted_by FROM payments;
      DROP TABLE payments;
      ALTER TABLE payments_new RENAME TO payments;
    `);
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_payments_booking ON payments(booking_reference);
    CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(status, created_at);

    -- Once accepted or rejected, a payment is final.
    CREATE TRIGGER IF NOT EXISTS payments_reviewed_no_update BEFORE UPDATE ON payments
      WHEN OLD.status != 'pending'
      BEGIN SELECT RAISE(ABORT, 'Accepted or rejected payments cannot be changed'); END;
  `);

  // First start with the payments table: record what bookings made before it had already
  // paid, as accepted payments, so their balances stay exactly as they were.
  if (!hadPayments) {
    const insert = db.prepare(`
      INSERT INTO payments (booking_reference, user_id, kind, amount_cents, method, card_last4, status, created_at, accepted_at)
      VALUES (?, ?, ?, ?, ?, ?, 'accepted', ?, ?)
    `);
    for (const b of db.prepare("SELECT * FROM bookings WHERE paid_cents > 0 ORDER BY id").all()) {
      const balancePaid = b.balance_paid_at && b.payment_option === "down";
      const first = balancePaid ? Math.round(b.total_cents * DOWNPAYMENT_RATE) : b.paid_cents;
      const kind = b.payment_option === "full" ? "full" : "downpayment";
      insert.run(b.reference, b.user_id, kind, first, b.payment_method, b.card_last4, b.created_at, b.created_at);
      if (balancePaid && b.total_cents > first) {
        insert.run(
          b.reference, b.user_id, "balance", b.total_cents - first,
          b.balance_method || b.payment_method, b.balance_card_last4, b.balance_paid_at, b.balance_paid_at
        );
      }
    }
  }
  db.exec("COMMIT");
} catch (err) {
  db.exec("ROLLBACK");
  throw err;
}

// Destinations added in the admin app (Travel_agency_admin, Destinations): countries, their
// city tours and departure dates, and photos. The built-in ones stay in js/booking-data.js;
// these are added to them at run time (server/catalog.js). country_id can be a built-in
// country (a new city in China) or one in catalog_countries.
db.exec(`
  CREATE TABLE IF NOT EXISTS catalog_images (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    mime       TEXT    NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
    data       BLOB    NOT NULL,
    created_at TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS catalog_countries (
    id         TEXT    PRIMARY KEY,               -- used in links: destination.html?country=<id>
    name       TEXT    NOT NULL,
    region     TEXT    NOT NULL DEFAULT 'Asia',
    blurb      TEXT    NOT NULL DEFAULT '',       -- the card text on Tour Packages
    tag        TEXT    NOT NULL DEFAULT '',       -- the label on its photo, e.g. "New"
    image_id   INTEGER REFERENCES catalog_images(id),
    visible    INTEGER NOT NULL DEFAULT 1,        -- 0 = hidden from the booking site for now
    created_at TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS catalog_tours (
    id         TEXT    PRIMARY KEY,               -- bookings.tour_id
    country_id TEXT    NOT NULL,
    city       TEXT    NOT NULL,
    price      INTEGER NOT NULL CHECK (price > 0), -- per person, in USD
    nights     INTEGER NOT NULL CHECK (nights BETWEEN 1 AND 30),
    blurb      TEXT    NOT NULL DEFAULT '',
    itinerary  TEXT    NOT NULL DEFAULT '',       -- one line per day
    image_id   INTEGER REFERENCES catalog_images(id),
    created_at TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT    NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_catalog_tours_country ON catalog_tours(country_id);

  -- Departures: seats offered online on each date (0 = sold out). Seats already booked are
  -- subtracted from these, as for the built-in tours.
  CREATE TABLE IF NOT EXISTS catalog_slots (
    tour_id TEXT    NOT NULL REFERENCES catalog_tours(id) ON DELETE CASCADE,
    start   TEXT    NOT NULL,
    seats   INTEGER NOT NULL CHECK (seats >= 0),
    PRIMARY KEY (tour_id, start)
  );
`);

// A photo of the lead traveler's passport (the page with their photo and details), uploaded
// when booking. Only admins see it, on the admin app's Payments page; the booking site never
// serves it. Bookings made before photos were asked for have none.
db.exec(`
  CREATE TABLE IF NOT EXISTS passport_photos (
    booking_reference TEXT    PRIMARY KEY REFERENCES bookings(reference) ON DELETE CASCADE,
    mime              TEXT    NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
    data              BLOB    NOT NULL,
    created_at        TEXT    NOT NULL DEFAULT (datetime('now'))
  );
`);

// FAQ (faq.html), edited on the admin app's FAQ page. Topics are the headings; their ids are
// the page anchors (faq.html#payment). The first time, it's filled with the questions that
// used to be written into faq.html.
const hadFaq = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'faq_topics'").get());
db.exec("BEGIN");
try {
  db.exec(`
    CREATE TABLE IF NOT EXISTS faq_topics (
      id         TEXT    PRIMARY KEY,             -- the anchor: faq.html#<id>
      name       TEXT    NOT NULL,
      position   INTEGER NOT NULL DEFAULT 0,      -- order on the page
      created_at TEXT    NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS faq_items (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      topic_id   TEXT    NOT NULL REFERENCES faq_topics(id),
      question   TEXT    NOT NULL,
      answer     TEXT    NOT NULL,                -- plain text; a blank line starts a new paragraph
      position   INTEGER NOT NULL DEFAULT 0,      -- order within the topic
      visible    INTEGER NOT NULL DEFAULT 1,      -- 0 = hidden from faq.html for now
      created_at TEXT    NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT    NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_faq_items_topic ON faq_items(topic_id, position);
  `);
  if (!hadFaq) {
    const topic = db.prepare("INSERT INTO faq_topics (id, name, position) VALUES (?, ?, ?)");
    const item = db.prepare("INSERT INTO faq_items (topic_id, question, answer, position) VALUES (?, ?, ?, 0)");
    const seed = [
      ["booking", "Booking", "How do I book a travel package?",
        "Choose a package you like, then reach us by email, phone or at our office in Cagayan De Oro City. We'll confirm availability, go through the details with you and reserve your slot once the downpayment is settled."],
      ["payment", "Payment", "How much is the downpayment?",
        "The downpayment depends on the package and your travel dates. Your travel agent will give you the exact amount, the accepted payment options and the schedule for the remaining balance when you book."],
      ["requirements", "Requirements", "What information do I need to provide?",
        "We'll need each traveller's full name as it appears on their passport, passport details, contact information and preferred travel dates. Some destinations need a visa or extra documents, and we'll tell you exactly what your trip requires."],
      ["cancellation", "Cancellation & Changes", "Can I cancel or change my booking?",
        "Contact us as early as possible. What can be changed or refunded, and any fees involved, depend on the package and on airline and hotel policies. We'll explain your options before you confirm anything."],
      ["package-details", "Package Details", "What is included in the travel package?",
        "Inclusions vary per package and are listed with each one. Packages can cover flights, hotel stays, tours and transfers. If anything is unclear, just ask and we'll walk you through it."],
      ["confirmation", "Confirmation", "How will I receive my booking confirmation?",
        "Once your booking is processed, we'll send your confirmation and travel documents by email. You can also contact us any time to check on your booking."],
    ];
    seed.forEach(([id, name, question, answer], i) => {
      topic.run(id, name, i);
      item.run(id, question, answer);
    });
  }
  db.exec("COMMIT");
} catch (err) {
  db.exec("ROLLBACK");
  throw err;
}

// Drop expired sessions on start-up.
db.prepare("DELETE FROM sessions WHERE expires_at <= datetime('now')").run();

export const q = {
  insertPassportPhoto: db.prepare("INSERT INTO passport_photos (booking_reference, mime, data) VALUES (?, ?, ?)"),

  faqTopics: db.prepare("SELECT id, name FROM faq_topics ORDER BY position, name"),
  faqItems: db.prepare("SELECT id, topic_id, question, answer FROM faq_items WHERE visible = 1 ORDER BY position, id"),

  userByEmail: db.prepare("SELECT * FROM users WHERE email = ?"),
  insertUser: db.prepare(`
    INSERT INTO users (first_name, last_name, email, password_hash, terms_accepted_at)
    VALUES (?, ?, ?, ?, datetime('now'))
  `),
  touchLogin: db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?"),

  insertSession: db.prepare(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, datetime('now', ?))"
  ),
  sessionUser: db.prepare(`
    SELECT u.id, u.first_name, u.last_name, u.email, u.created_at
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > datetime('now')
  `),
  deleteSession: db.prepare("DELETE FROM sessions WHERE token_hash = ?"),

  bookedSeats: db.prepare(`
    SELECT slot_start, SUM(travelers) AS seats
    FROM bookings WHERE tour_id = ? AND status != 'cancelled'
    GROUP BY slot_start
  `),
  insertBooking: db.prepare(`
    INSERT INTO bookings (
      reference, user_id, tour_id, slot_start, travelers,
      lead_name, email, phone, birth_date, nationality, gender, passport_no, passport_expiry,
      payment_option, payment_method, card_last4, total_cents, paid_cents, balance_due, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `),

  // Bookings that still have money owing on a trip that hasn't left yet, with how much of it
  // the customer has paid and is waiting for the agency to accept (pending_cents).
  openBalances: db.prepare(`
    SELECT reference, tour_id, slot_start, travelers, total_cents, paid_cents, balance_due, status, payment_option,
           (SELECT COALESCE(SUM(amount_cents), 0) FROM payments p
             WHERE p.booking_reference = bookings.reference AND p.status = 'pending') AS pending_cents
    FROM bookings
    WHERE user_id = ? AND status IN ('payment_pending', 'downpayment_paid') AND paid_cents < total_cents
      AND slot_start >= ?
    ORDER BY balance_due
  `),

  // One booking, only if it belongs to this user.
  userBooking: db.prepare(`
    SELECT reference, tour_id, slot_start, travelers, lead_name, total_cents, paid_cents, payment_option,
           balance_due, status, payment_method, card_last4, balance_paid_at, balance_method, balance_card_last4,
           (SELECT COALESCE(SUM(amount_cents), 0) FROM payments p
             WHERE p.booking_reference = bookings.reference AND p.status = 'pending') AS pending_cents
    FROM bookings WHERE reference = ? AND user_id = ?
  `),

  /* ---------- payments (pending until an admin accepts or rejects them in the admin app) ---------- */
  insertPayment: db.prepare(`
    INSERT INTO payments (booking_reference, user_id, kind, amount_cents, method, card_last4)
    VALUES (?, ?, ?, ?, ?, ?)
  `),
  // A payment made on pay.html (the balance, or again after a rejection), as pending. Only while
  // the booking is still in :status and no other payment is waiting, so a double submit is a
  // no-op (changes = 0).
  insertLaterPayment: db.prepare(`
    INSERT INTO payments (booking_reference, user_id, kind, amount_cents, method, card_last4)
    SELECT b.reference, b.user_id, :kind, :amount, :method, :last4
    FROM bookings b
    WHERE b.reference = :ref AND b.user_id = :userId AND b.status = :status AND b.paid_cents < b.total_cents
      AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.booking_reference = b.reference AND p.status = 'pending')
  `),
  // The booking's most recent payment, to tell the customer when it was rejected and why.
  lastPayment: db.prepare(`
    SELECT status, kind, amount_cents, rejection_note, rejected_at
    FROM payments WHERE booking_reference = ? ORDER BY id DESC LIMIT 1
  `),

  insertMessage: db.prepare(
    "INSERT INTO messages (user_id, channel, sender, subject, body) VALUES (?, ?, ?, ?, ?)"
  ),
  recentMessages: db.prepare(`
    SELECT id, channel, sender, subject, body, created_at, read_at
    FROM messages WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 30
  `),
  markMessagesRead: db.prepare(
    "UPDATE messages SET read_at = datetime('now') WHERE user_id = ? AND read_at IS NULL"
  ),
};
