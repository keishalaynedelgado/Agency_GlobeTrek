// SQLite database for GlobeTrek accounts and bookings (uses Node's built-in node:sqlite, Node 22.5+).
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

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

// Drop expired sessions on start-up.
db.prepare("DELETE FROM sessions WHERE expires_at <= datetime('now')").run();

export const q = {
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

  // Bookings that still have money owing on a trip that hasn't left yet.
  openBalances: db.prepare(`
    SELECT reference, tour_id, slot_start, travelers, total_cents, paid_cents, balance_due
    FROM bookings
    WHERE user_id = ? AND status = 'downpayment_paid' AND paid_cents < total_cents AND slot_start >= ?
    ORDER BY balance_due
  `),

  // One booking, only if it belongs to this user.
  userBooking: db.prepare(`
    SELECT reference, tour_id, slot_start, travelers, lead_name, total_cents, paid_cents,
           balance_due, status, payment_method, card_last4, balance_paid_at, balance_method, balance_card_last4
    FROM bookings WHERE reference = ? AND user_id = ?
  `),
  // Pays off the rest. The status check makes a double submit a no-op (changes = 0).
  payBalance: db.prepare(`
    UPDATE bookings
    SET paid_cents = total_cents, status = 'paid', balance_paid_at = datetime('now'),
        balance_method = ?, balance_card_last4 = ?
    WHERE reference = ? AND user_id = ? AND status = 'downpayment_paid'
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
