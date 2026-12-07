// Auth API for GlobeTrek. Exported as a connect-style middleware so it can run
// inside the Vite dev server (see vite.config.js) or the standalone server (server/index.js).
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { q } from "./db.js";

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

/* ---------- simple login rate limit (per IP + email, in memory) ---------- */
const attempts = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS = 8;

function tooManyAttempts(key) {
  const a = attempts.get(key);
  if (!a || Date.now() - a.first > WINDOW_MS) return false;
  return a.count >= MAX_FAILS;
}
function recordFail(key) {
  const a = attempts.get(key);
  if (!a || Date.now() - a.first > WINDOW_MS) attempts.set(key, { first: Date.now(), count: 1 });
  else a.count++;
}

/* ---------- helpers ---------- */
function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > 10_000) {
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

  const key = `${req.socket.remoteAddress}|${email}`;
  if (tooManyAttempts(key)) {
    return send(res, 429, { error: "Too many attempts. Please wait a few minutes and try again." });
  }

  const user = q.userByEmail.get(email);
  const ok = await verifyPassword(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok) {
    recordFail(key);
    return send(res, 401, { error: "Incorrect email or password." });
  }

  attempts.delete(key);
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

const routes = {
  "POST /api/signup": signup,
  "POST /api/login": login,
  "POST /api/logout": logout,
  "GET /api/me": me,
};

export async function apiMiddleware(req, res, next) {
  const path = (req.url || "").split("?")[0];
  if (!path.startsWith("/api/")) return next();

  const handler = routes[`${req.method} ${path}`];
  if (!handler) return send(res, 404, { error: "Not found." });

  try {
    await handler(req, res);
  } catch (err) {
    if (err.status) return send(res, err.status, { error: err.message });
    console.error("[api]", err);
    send(res, 500, { error: "Something went wrong. Please try again." });
  }
}
