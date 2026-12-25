// Auth + booking API for GlobeTrek. Exported as a connect-style middleware so it can run
// inside the Vite dev server (see vite.config.js) or the standalone server (server/index.js).
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { db, q } from "./db.js";
import { readCatalog, refresh as refreshCatalog, sendImage } from "./catalog.js";
import {
  DOWNPAYMENT_RATE,
  MAX_TRAVELERS,
  bookingClosed,
  canPayDown,
  findCountry,
  findSlot,
  findTour,
  isOnSale,
  quote,
  todayISO,
  toursIn,
  validateTraveler,
} from "../js/booking-data.js";

const scrypt = promisify(scryptCb);

const COOKIE = "gt_session";
const SHORT_SESSION = 60 * 60 * 24; // 1 day
const LONG_SESSION = 60 * 60 * 24 * 30; // 30 days ("Remember me")
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/* ---------- passwords ---------- */
async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}

async function verifyPassword(password, stored) {
  const [scheme, saltHex, keyHex] = String(stored).split("$");
  if (scheme !== "scrypt" || !saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, "hex");
  const actual = await scrypt(password, Buffer.from(saltHex, "hex"), expected.length);
  return timingSafeEqual(expected, actual);
}

// Used so a login for an unknown email takes as long as one for a real account.
const DUMMY_HASH = await hashPassword(randomBytes(12).toString("hex"));

/* ---------- sessions ---------- */
const sha256 = (s) => createHash("sha256").update(s).digest("hex");

function startSession(res, userId, maxAge, secure) {
  const token = randomBytes(32).toString("base64url");
  q.insertSession.run(sha256(token), userId, `+${maxAge} seconds`);
  setCookie(res, token, maxAge, secure);
}

function setCookie(res, value, maxAge, secure) {
  const parts = [`${COOKIE}=${value}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAge}`];
  if (secure) parts.push("Secure");
  res.setHeader("Set-Cookie", parts.join("; "));
}

function readToken(req) {
  const header = req.headers.cookie || "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === COOKIE) return v.join("=");
  }
  return null;
}

function currentUser(req) {
  const token = readToken(req);
  return token ? q.sessionUser.get(sha256(token)) : undefined;
}

const publicUser = (u) => ({
  id: u.id,
  firstName: u.first_name,
  lastName: u.last_name,
  email: u.email,
});

/* ---------- rate limits (in memory, per server process) ---------- */
// Each key gets a 15-minute window, counted from its first hit.
const WINDOW_MS = 15 * 60 * 1000;
const LIMITS = {
  loginEmail: 8, // failed logins for one email from one IP (guessing one password)
  loginIp: 30, // failed logins from one IP across all emails (trying many accounts)
  signupIp: 10, // sign-ups from one IP, incl. "email already registered" (spam, email probing)
};
const hits = new Map(); // key → { first, count }

const liveEntry = (key) => {
  const a = hits.get(key);
  return a && Date.now() - a.first <= WINDOW_MS ? a : null;
};
const isLimited = (key, max) => (liveEntry(key)?.count ?? 0) >= max;
function hit(key) {
  const a = liveEntry(key);
  if (a) a.count++;
  else hits.set(key, { first: Date.now(), count: 1 });
}
/** Seconds until `key`'s window resets, for the Retry-After header. */
const retryAfter = (key) => {
  const a = liveEntry(key);
  return a ? Math.max(1, Math.ceil((a.first + WINDOW_MS - Date.now()) / 1000)) : 1;
};

// Drop expired windows so the map doesn't grow forever. unref(): don't keep the process alive.
setInterval(() => {
  const now = Date.now();
  for (const [key, a] of hits) if (now - a.first > WINDOW_MS) hits.delete(key);
}, 5 * 60 * 1000).unref();

function tooMany(res, key) {
  res.setHeader("Retry-After", String(retryAfter(key)));
  send(res, 429, { error: "Too many attempts. Please wait a few minutes and try again." });
}

// The visitor's IP. Behind a reverse proxy (nginx, a host's load balancer) every request
// comes from the proxy, so set TRUST_PROXY=1 there to use the X-Forwarded-For address instead.
function clientIp(req) {
  if (process.env.TRUST_PROXY === "1") {
    const forwarded = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
    if (forwarded) return forwarded;
  }
  return req.socket.remoteAddress || "unknown";
}

/* ---------- helpers ---------- */
function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

function readJson(req, maxBytes = 10_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error("Body too large"), { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {});
      } catch {
        reject(Object.assign(new Error("Invalid JSON"), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

const str = (v) => (typeof v === "string" ? v.trim() : "");
const isSecure = (req) =>
  req.socket.encrypted || String(req.headers["x-forwarded-proto"] || "").startsWith("https");

/* ---------- route handlers ---------- */
async function signup(req, res) {
  const body = await readJson(req);
  const firstName = str(body.firstName);
  const lastName = str(body.lastName);
  const email = str(body.email).toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";

  const errors = {};
  if (!firstName) errors.firstName = "Enter your first name.";
  else if (firstName.length > 60) errors.firstName = "First name is too long.";
  if (!lastName) errors.lastName = "Enter your last name.";
  else if (lastName.length > 60) errors.lastName = "Last name is too long.";
  if (!EMAIL_RE.test(email) || email.length > 254) errors.email = "Enter a valid email address.";
  if (password.length < 8) errors.password = "Use at least 8 characters.";
  else if (password.length > 128) errors.password = "Password is too long.";
  if (body.terms !== true) errors.terms = "Please accept the terms & conditions.";
  if (Object.keys(errors).length) return send(res, 422, { error: "Please fix the highlighted fields.", errors });

  // Counts new accounts and "already registered" answers, so one IP can't
  // mass-create accounts or test which emails have one.
  const ipKey = `signup-ip:${clientIp(req)}`;
  if (isLimited(ipKey, LIMITS.signupIp)) return tooMany(res, ipKey);
  hit(ipKey);

  if (q.userByEmail.get(email)) {
    return send(res, 409, {
      error: "An account with this email already exists.",
      errors: { email: "This email is already registered. Try logging in." },
    });
  }

  const hash = await hashPassword(password);
  let userId;
  try {
    userId = Number(q.insertUser.run(firstName, lastName, email, hash).lastInsertRowid);
  } catch (err) {
    if (String(err.message).includes("UNIQUE")) {
      return send(res, 409, { error: "An account with this email already exists." });
    }
    throw err;
  }
  q.touchLogin.run(userId);
  startSession(res, userId, SHORT_SESSION, isSecure(req));
  send(res, 201, { user: { id: userId, firstName, lastName, email } });
}

async function login(req, res) {
  const body = await readJson(req);
  const email = str(body.email).toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";
  if (!email || !password) {
    return send(res, 422, { error: "Enter your email and password." });
  }

  const ip = clientIp(req);
  const ipKey = `login-ip:${ip}`;
  const emailKey = `login:${ip}|${email}`;
  if (isLimited(ipKey, LIMITS.loginIp)) return tooMany(res, ipKey);
  if (isLimited(emailKey, LIMITS.loginEmail)) return tooMany(res, emailKey);

  const user = q.userByEmail.get(email);
  const ok = await verifyPassword(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok) {
    hit(ipKey);
    hit(emailKey);
    return send(res, 401, { error: "Incorrect email or password." });
  }

  // Clear this email's count only: the per-IP count stays, so logging in to one
  // account can't reset the limit for guessing at others.
  hits.delete(emailKey);
  q.touchLogin.run(user.id);
  startSession(res, user.id, body.remember === true ? LONG_SESSION : SHORT_SESSION, isSecure(req));
  send(res, 200, { user: publicUser(user) });
}

function logout(req, res) {
  const token = readToken(req);
  if (token) q.deleteSession.run(sha256(token));
  setCookie(res, "", 0, isSecure(req));
  send(res, 200, { ok: true });
}

function me(req, res) {
  const user = currentUser(req);
  send(res, 200, { user: user ? publicUser(user) : null });
}

/* ---------- bookings ---------- */
function seatsLeftFor(tour) {
  const booked = new Map(q.bookedSeats.all(tour.id).map((r) => [r.slot_start, Number(r.seats)]));
  return (slot) => Math.max(0, slot.seats - (booked.get(slot.start) || 0));
}

// GET /api/availability?country=china → seats left on every date of every tour in that country
function availability(req, res) {
  const id = new URL(req.url, "http://localhost").searchParams.get("country");
  const country = findCountry(id);
  if (!isOnSale(country)) return send(res, 404, { error: "Unknown destination." });

  const today = todayISO();
  const tours = {};
  for (const tour of toursIn(country.id)) {
    const seatsLeft = seatsLeftFor(tour);
    tours[tour.id] = tour.slots.map((s) => ({ id: s.id, seatsLeft: seatsLeft(s), closed: bookingClosed(s, today) }));
  }
  send(res, 200, { today, tours });
}

const usd = (cents) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
const longDate = (iso) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

const REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O or 1/I look-alikes
const newReference = () =>
  "GT-" + [...randomBytes(6)].map((b) => REF_ALPHABET[b % REF_ALPHABET.length]).join("");

// POST /api/bookings — the lead traveler must be logged in.
// NOTE: no money is charged here. Hook a payment provider in before going live;
// card details never reach this server (only the last 4 digits for the receipt).
// The payment is saved as a pending payment record: it's taken off the balance (paid_cents)
// once an admin accepts it in the admin app. Until then the booking is 'payment_pending'.
// The passport photo sent with a booking: a JPEG, PNG or WebP data URL. The file's first bytes
// must match its type. Returns { mime, bytes } or { error }.
const MAX_PASSPORT_BYTES = 4 * 1024 * 1024;
const IMAGE_SIGNATURES = {
  "image/jpeg": (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  "image/png": (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  "image/webp": (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP",
};
function readPassportPhoto(value) {
  const m = typeof value === "string" && /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!m) return { error: "Upload a photo of your passport's photo page (JPEG, PNG or WebP)." };
  const bytes = Buffer.from(m[2], "base64");
  if (bytes.length > MAX_PASSPORT_BYTES) return { error: "The passport photo is too large (max 4 MB)." };
  if (!IMAGE_SIGNATURES[m[1]](bytes)) return { error: "That file isn't a readable photo. Please upload a JPEG, PNG or WebP photo." };
  return { mime: m[1], bytes };
}

async function createBooking(req, res) {
  const user = currentUser(req);
  if (!user) return send(res, 401, { error: "Please log in to book a package." });

  const body = await readJson(req, 6_000_000); // includes the passport photo
  const today = todayISO();
  const tour = findTour(body.tourId);
  const slot = findSlot(tour, body.slotId);
  if (!tour || !slot) return send(res, 422, { error: "Choose a travel date.", step: "dates" });
  if (!isOnSale(findCountry(tour.country))) {
    return send(res, 409, { error: "This tour isn't available to book right now.", step: "dates" });
  }
  if (bookingClosed(slot, today)) {
    return send(res, 409, { error: "Online booking for this date has closed. Please choose another date.", step: "dates" });
  }

  const travelers = Number(body.travelers);
  if (!Number.isInteger(travelers) || travelers < 1 || travelers > MAX_TRAVELERS) {
    return send(res, 422, { error: `Choose between 1 and ${MAX_TRAVELERS} travelers.`, step: "dates" });
  }

  const t = body.traveler && typeof body.traveler === "object" ? body.traveler : {};
  const errors = validateTraveler(t, slot, today);
  if (Object.keys(errors).length) {
    return send(res, 422, { error: "Please check the traveler details.", errors, step: "traveler" });
  }
  const passportPhoto = readPassportPhoto(t.passportPhoto);
  if (passportPhoto.error) {
    return send(res, 422, { error: "Please check the traveler details.", errors: { passportPhoto: passportPhoto.error }, step: "traveler" });
  }

  const p = body.payment && typeof body.payment === "object" ? body.payment : {};
  const option = p.option === "full" ? "full" : p.option === "down" ? "down" : null;
  const method = ["card", "alipay", "paypal"].includes(p.method) ? p.method : null;
  const last4 = method === "card" ? str(p.last4) : null;
  if (!option || !method || (method === "card" && !/^\d{4}$/.test(last4))) {
    return send(res, 422, { error: "Choose a payment option and method.", step: "payment" });
  }
  if (option === "down" && !canPayDown(slot, today)) {
    return send(res, 422, { error: "This trip leaves soon, so it must be paid in full.", step: "payment" });
  }

  const { totalCents, dueNowCents, remainingCents, balanceDue } = quote(tour, slot, travelers, option);

  // Check seats and save in one transaction so two people can't take the last seat.
  db.exec("BEGIN IMMEDIATE");
  let reference;
  let open = true;
  const rollback = () => {
    if (open) db.exec("ROLLBACK");
    open = false;
  };
  try {
    const left = seatsLeftFor(tour)(slot);
    if (left < travelers) {
      rollback();
      return send(res, 409, {
        error: left
          ? `Only ${left} seat${left === 1 ? "" : "s"} left on this date. Please adjust your booking.`
          : "Sorry, this date just sold out. Please choose another date.",
        step: "dates",
        seatsLeft: left,
      });
    }
    for (let i = 0; ; i++) {
      reference = newReference();
      try {
        q.insertBooking.run(
          reference, user.id, tour.id, slot.start, travelers,
          str(t.fullName), str(t.email).toLowerCase(), str(t.phone), str(t.birthDate),
          str(t.nationality), str(t.gender), str(t.passportNo).toUpperCase(), str(t.passportExpiry),
          option, method, last4, totalCents, 0,
          remainingCents ? balanceDue : null,
          "payment_pending"
        );
        break;
      } catch (err) {
        if (i < 4 && String(err.message).includes("UNIQUE")) continue; // reference clash: try another
        throw err;
      }
    }
    q.insertPassportPhoto.run(reference, passportPhoto.mime, passportPhoto.bytes);
    q.insertPayment.run(reference, user.id, option === "full" ? "full" : "downpayment", dueNowCents, method, last4);
    q.insertMessage.run(
      user.id, "system", "GlobeTrek Booking",
      `Booking ${reference} confirmed`,
      remainingCents
        ? `Thanks for booking ${tour.city}! We received your downpayment of ${usd(dueNowCents)}. ` +
          "Our team will confirm it shortly, and we'll let you know here once it's applied. " +
          `The remaining ${usd(remainingCents)} is due by ${longDate(balanceDue)}.`
        : `Thanks for booking ${tour.city}! We received your payment of ${usd(totalCents)}. ` +
          "Our team will confirm it shortly, and we'll let you know here once your trip is fully paid."
    );
    db.exec("COMMIT");
    open = false;
  } catch (err) {
    rollback();
    throw err;
  }

  send(res, 201, {
    booking: {
      reference,
      tourId: tour.id,
      slotId: slot.id,
      travelers,
      option,
      method,
      last4,
      email: str(t.email).toLowerCase(),
      totalCents,
      paidCents: dueNowCents, // paid now; counts towards the balance once the agency accepts it
      pendingReview: true,
      remainingCents,
      balanceDue: remainingCents ? balanceDue : null,
    },
  });
}

/* ---------- paying the balance, or paying again after a rejection (pay.html) ---------- */
const REF_RE = /^GT-[A-Z0-9]{6}$/;

/**
 * What the customer pays next on pay.html: the first payment again if the agency rejected it
 * (booking still 'payment_pending'), otherwise the balance.
 */
function nextPayment(b) {
  if (b.status === "payment_pending") {
    const full = b.payment_option === "full";
    return { kind: full ? "full" : "downpayment", amountCents: full ? b.total_cents : Math.round(b.total_cents * DOWNPAYMENT_RATE) };
  }
  return { kind: "balance", amountCents: b.total_cents - b.paid_cents };
}

/** The agency's reason, when the booking's latest payment was rejected (and nothing since). */
function lastRejection(ref) {
  const p = q.lastPayment.get(ref);
  return p?.status === "rejected"
    ? { amountCents: p.amount_cents, kind: p.kind, note: p.rejection_note || "", rejectedAt: `${p.rejected_at.replace(" ", "T")}Z` }
    : null;
}

function bookingView(b) {
  const tour = findTour(b.tour_id);
  const slot = findSlot(tour, b.slot_start);
  return {
    reference: b.reference,
    tourId: b.tour_id,
    city: tour?.city ?? b.tour_id,
    countryName: (tour && findCountry(tour.country)?.name) || "",
    start: b.slot_start,
    end: slot?.end ?? b.slot_start,
    travelers: b.travelers,
    leadName: b.lead_name,
    totalCents: b.total_cents,
    paidCents: b.paid_cents, // accepted payments only
    remainingCents: b.total_cents - b.paid_cents,
    pendingCents: Number(b.pending_cents ?? 0), // paid, waiting for the agency to accept it
    next: nextPayment(b), // { kind, amountCents }: what pay.html charges
    rejection: lastRejection(b.reference), // { amountCents, kind, note, rejectedAt } or null
    balanceDue: b.balance_due,
    status: b.status,
    balancePaidAt: b.balance_paid_at,
    balanceMethod: b.balance_method,
    balanceLast4: b.balance_card_last4,
  };
}

// GET /api/booking?ref=GT-XXXXXX → one of the logged-in user's bookings
function getBooking(req, res) {
  const user = currentUser(req);
  if (!user) return send(res, 401, { error: "Please log in to see your booking." });
  const ref = str(new URL(req.url, "http://localhost").searchParams.get("ref")).toUpperCase();
  const b = REF_RE.test(ref) && q.userBooking.get(ref, user.id);
  if (!b) return send(res, 404, { error: "We couldn't find that booking on your account." });
  send(res, 200, { today: todayISO(), booking: bookingView(b) });
}

// POST /api/booking/pay-balance { reference, method, last4 }
// NOTE: like POST /api/bookings, no money is charged here. Hook a payment provider in before going live.
// Saves a pending payment: the balance, or the first payment again after the agency rejected it.
// It's taken off the balance once an admin accepts it.
async function payBalance(req, res) {
  const user = currentUser(req);
  if (!user) return send(res, 401, { error: "Please log in to pay your balance." });

  const body = await readJson(req);
  const ref = str(body.reference).toUpperCase();
  const b = REF_RE.test(ref) && q.userBooking.get(ref, user.id);
  if (!b) return send(res, 404, { error: "We couldn't find that booking on your account." });

  if (b.paid_cents >= b.total_cents) {
    return send(res, 409, { error: "This booking is already paid in full.", booking: bookingView(b) });
  }
  if (b.pending_cents > 0) {
    return send(res, 409, {
      error: "We're still confirming a payment on this booking. You can pay the rest once it's confirmed.",
      booking: bookingView(b),
    });
  }
  if (b.status !== "payment_pending" && b.status !== "downpayment_paid") {
    return send(res, 409, { error: "Please contact us about this booking's payment.", booking: bookingView(b) });
  }
  if (b.slot_start <= todayISO()) {
    return send(res, 409, { error: "This trip has already started. Please contact us about the balance." });
  }

  const method = ["card", "alipay", "paypal"].includes(body.method) ? body.method : null;
  const last4 = method === "card" ? str(body.last4) : null;
  if (!method || (method === "card" && !/^\d{4}$/.test(last4))) {
    return send(res, 422, { error: "Choose a payment method." });
  }

  const next = nextPayment(b);
  let changes;
  db.exec("BEGIN IMMEDIATE");
  try {
    ({ changes } = q.insertLaterPayment.run({
      kind: next.kind, amount: next.amountCents, method, last4, ref, userId: user.id, status: b.status,
    }));
    if (changes === 1) {
      const city = findTour(b.tour_id)?.city ?? "your";
      const balance = next.kind === "balance";
      q.insertMessage.run(
        user.id, "system", "GlobeTrek Booking",
        `${balance ? "Balance payment" : "Payment"} received for ${ref}`,
        `We received your ${balance ? "final payment" : "payment"} of ${usd(next.amountCents)} for your ${city} trip. ` +
          (balance || next.kind === "full"
            ? "Our team will confirm it shortly, and we'll let you know here once your trip is fully paid."
            : "Our team will confirm it shortly, and we'll let you know here once it's applied.")
      );
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  const updated = bookingView(q.userBooking.get(ref, user.id));
  if (changes !== 1) {
    return send(res, 409, {
      error: updated.remainingCents <= 0
        ? "This booking is already paid in full."
        : "We're still confirming a payment on this booking. You can pay the rest once it's confirmed.",
      booking: updated,
    });
  }
  send(res, 200, { paidNowCents: next.amountCents, paidKind: next.kind, booking: updated });
}

/* ---------- notifications (bell on every page) ---------- */
const DAY_MS = 24 * 60 * 60 * 1000;
const daysBetween = (fromISO, toISO) =>
  Math.round((Date.parse(`${toISO}T00:00:00Z`) - Date.parse(`${fromISO}T00:00:00Z`)) / DAY_MS);

// GET /api/notifications → balance reminders + messages from the agency for the logged-in user.
function notifications(req, res) {
  const user = currentUser(req);
  if (!user) return send(res, 401, { error: "Please log in to see your notifications." });

  const today = todayISO();
  const reminders = q.openBalances.all(user.id, today).map((b) => {
    const tour = findTour(b.tour_id);
    const country = tour && findCountry(tour.country);
    const daysLeft = daysBetween(today, b.balance_due);
    return {
      reference: b.reference,
      tour: tour ? [tour.city, country?.name].filter(Boolean).join(", ") : b.tour_id,
      departure: b.slot_start,
      travelers: b.travelers,
      totalCents: b.total_cents,
      paidCents: b.paid_cents,
      remainingCents: b.total_cents - b.paid_cents,
      pendingCents: Number(b.pending_cents), // paid, waiting for the agency to accept it
      status: b.status,
      next: nextPayment(b), // { kind, amountCents }: what the Pay button charges
      rejection: b.pending_cents ? null : lastRejection(b.reference), // the agency's reason, if rejected
      balanceDue: b.balance_due,
      daysLeft,
      overdue: daysLeft < 0 && !b.pending_cents && b.status === "downpayment_paid",
    };
  });

  const messages = q.recentMessages.all(user.id).map((m) => ({
    id: m.id,
    channel: m.channel,
    sender: m.sender,
    subject: m.subject,
    body: m.body,
    sentAt: m.created_at.replace(" ", "T") + "Z", // SQLite UTC → ISO
    read: m.read_at !== null,
  }));

  send(res, 200, {
    reminders,
    messages,
    // Unpaid balances count (not ones with a payment being confirmed); messages count until the panel is opened.
    unread: reminders.filter((r) => !r.pendingCents).length + messages.filter((m) => !m.read).length,
  });
}

// POST /api/notifications/read → marks every message as read (balance reminders stay until paid).
function markNotificationsRead(req, res) {
  const user = currentUser(req);
  if (!user) return send(res, 401, { error: "Please log in." });
  q.markMessagesRead.run(user.id);
  send(res, 200, { ok: true });
}

/* ---------- destinations added in the admin app ---------- */
// GET /api/catalog → the added countries and tours shown on the site (js/catalog.js adds them
// to the built-in ones). Hidden countries are left out.
// GET /api/faq → the FAQ page: topics in order, each with its shown questions. Topics
// without any shown question are left out.
function faq(req, res) {
  const items = new Map();
  for (const i of q.faqItems.all()) {
    if (!items.has(i.topic_id)) items.set(i.topic_id, []);
    items.get(i.topic_id).push({ id: i.id, question: i.question, answer: i.answer });
  }
  const topics = q.faqTopics.all()
    .map((t) => ({ id: t.id, name: t.name, items: items.get(t.id) ?? [] }))
    .filter((t) => t.items.length);
  send(res, 200, { topics });
}

function catalog(req, res) {
  const { countries, tours } = readCatalog(db);
  const shown = countries.filter((c) => c.visible);
  const ids = new Set(shown.map((c) => c.id));
  send(res, 200, {
    countries: shown,
    tours: tours.filter((t) => ids.has(t.country)),
  });
}

const routes = {
  "GET /api/catalog": catalog,
  "GET /api/faq": faq,
  "GET /api/catalog/image": (req, res) => sendImage(db, req, res),
  "GET /api/booking": getBooking,
  "POST /api/booking/pay-balance": payBalance,
  "GET /api/notifications": notifications,
  "POST /api/notifications/read": markNotificationsRead,
  "POST /api/signup": signup,
  "POST /api/login": login,
  "POST /api/logout": logout,
  "GET /api/me": me,
  "GET /api/availability": availability,
  "POST /api/bookings": createBooking,
};

export async function apiMiddleware(req, res, next) {
  const path = (req.url || "").split("?")[0];
  if (!path.startsWith("/api/")) return next();

  const handler = routes[`${req.method} ${path}`];
  if (!handler) return send(res, 404, { error: "Not found." });

  try {
    refreshCatalog(db); // destinations may have changed in the admin app
    await handler(req, res);
  } catch (err) {
    if (err.status) return send(res, err.status, { error: err.message });
    console.error("[api]", err);
    send(res, 500, { error: "Something went wrong. Please try again." });
  }
}
