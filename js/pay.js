// Balance page (pay.html?ref=GT-XXXXXX): pay what's left on a downpayment booking.
// Linked from the payment reminders in the notification bell (js/notifications.js).
// The payment is saved as pending: the agency confirms it in the admin app, and only then
// is it taken off the balance. While a payment is being confirmed, this page says so.
// If the agency rejected the last payment, this page shows its reason and the customer pays
// again: the first payment (booking still 'payment_pending') or the balance.
import "./catalog.js"; // destinations added in the admin app
import { BALANCE_DUE_DAYS, COUNTRIES, findTour, todayISO } from "./booking-data.js";
import { currentUser } from "./session.js";
import { dateRange, daysBetween, moneyExact, plural, shortDate } from "./format.js";
import {
  cardLast4,
  clearPaymentFields,
  formatCardInputs,
  paymentErrors,
  showErrors,
  wireFieldErrors,
} from "./payment-form.js";

// Written as new URL(..., import.meta.url) so Vite bundles it into the build
// (a plain "/assets/..." string in JS isn't copied to dist/ and would 404).
const FALLBACK_IMAGE = new URL("../assets/images/about-hero.jpg", import.meta.url).href;

const ref = (new URLSearchParams(location.search).get("ref") || "").trim().toUpperCase();
const messageBox = document.getElementById("pay-message");
const card = document.getElementById("pay-card");
const form = document.getElementById("pay-form");
const payStep = card.querySelector('[data-step="pay"]');
const doneStep = card.querySelector('[data-step="done"]');

const setText = (name, text) => card.querySelectorAll(`[data-bind="${name}"]`).forEach((el) => (el.textContent = text));
const bound = (name) => card.querySelector(`[data-bind="${name}"]`);

let booking = null;
let today = todayISO();
let method = "card";
let busy = false;

/* ---------- states: message (loading, log in, not found) ---------- */
function showMessage(title, text, action) {
  card.hidden = true;
  messageBox.hidden = false;
  messageBox.replaceChildren();
  const h = document.createElement("h1");
  h.textContent = title;
  const p = document.createElement("p");
  p.textContent = text;
  messageBox.append(h, p);
  if (action) {
    const a = document.createElement("a");
    a.className = "bk-btn";
    a.href = action.href;
    a.textContent = action.label;
    messageBox.append(a);
  }
}

/* ---------- pay ---------- */
function renderPay() {
  const b = booking;
  const tour = findTour(b.tourId);
  const img = bound("image");
  img.src = tour?.image || COUNTRIES[tour?.country]?.image || FALLBACK_IMAGE;
  img.onerror = () => img.remove();

  setText("place", [b.city, b.countryName].filter(Boolean).join(", "));
  setText("trip-line", `${dateRange(b.start, b.end)} · ${plural(b.travelers, "traveler")}`);
  setText("total", moneyExact(b.totalCents));
  setText("paid", moneyExact(b.paidCents));
  setText("remaining", moneyExact(b.remainingCents));
  setText("ref-line", `Booking ${b.reference} · Lead traveler ${b.leadName}`);

  const firstPayment = b.status === "payment_pending"; // paying the first payment again
  const amount = b.next.amountCents;
  setText("title", firstPayment ? "Complete Your Payment" : "Pay Your Remaining Balance");
  setText(
    "subtitle",
    firstPayment ? "Your seats are held. Pay again to confirm your booking." : "Settle the rest of your trip and you're all set to go."
  );

  const rejectedBox = bound("rejected-box");
  rejectedBox.hidden = !b.rejection;
  if (b.rejection) {
    setText("rejected-title", `We couldn't confirm your payment of ${moneyExact(b.rejection.amountCents)}`);
    setText("rejected-note", b.rejection.note || "Please try again, or contact us if you need help.");
  }

  const days = b.balanceDue && !firstPayment ? daysBetween(today, b.balanceDue) : null;
  const box = bound("due-box");
  box.classList.toggle("is-overdue", firstPayment || (days !== null && days < 0));
  setText("due-amount", moneyExact(amount));
  if (firstPayment) {
    const kind = b.next.kind === "full" ? "Full payment" : "Downpayment";
    setText("due-title", `${kind} due now`);
    setText("due-text", `Pay now to keep your seats. Your trip starts ${shortDate(b.start)}.`);
  } else if (days === null) {
    setText("due-title", "Balance due before departure");
    setText("due-text", `Your trip starts ${shortDate(b.start)}.`);
  } else if (days < 0) {
    setText("due-title", `Overdue since ${shortDate(b.balanceDue)}`);
    setText("due-text", `Please pay now to keep your seats. Your trip starts ${shortDate(b.start)}.`);
  } else {
    setText("due-title", days === 0 ? "Due today" : `Due ${shortDate(b.balanceDue)}`);
    setText(
      "due-text",
      days === 0
        ? `Balances are due ${BALANCE_DUE_DAYS} days before departure.`
        : `${plural(days, "day")} left · ${BALANCE_DUE_DAYS} days before departure`
    );
  }
  setText("pay-btn", `Pay ${moneyExact(amount)}`);

  messageBox.hidden = true;
  card.hidden = false;
  payStep.hidden = false;
  doneStep.hidden = true;
}

function showMethodFields() {
  form.elements.method.forEach((r) => (r.checked = r.value === method));
  const wallet = method !== "card";
  form.querySelector('[data-method-fields="card"]').hidden = wallet;
  form.querySelector('[data-method-fields="wallet"]').hidden = !wallet;
  setText("wallet-label", method === "paypal" ? "PayPal email" : "Alipay account (email or mobile number)");
}

form.addEventListener("change", (e) => {
  if (e.target.name !== "method") return;
  method = e.target.value;
  showErrors(form, {});
  showMethodFields();
});
wireFieldErrors(form);
formatCardInputs(form);

const payError = (msg) => (form.querySelector('[data-error="payment"]').textContent = msg || "");

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (busy) return;
  payError("");
  if (!showErrors(form, paymentErrors(form, method, today))) return;

  const btn = bound("pay-btn");
  const label = btn.textContent;
  busy = true;
  btn.disabled = true;
  btn.textContent = "Processing…";

  let res = null;
  let body = {};
  try {
    res = await fetch("/api/booking/pay-balance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        reference: booking.reference,
        method,
        last4: method === "card" ? cardLast4(form) : undefined,
      }),
    });
    body = await res.json().catch(() => ({}));
  } catch {
    res = null;
  }

  busy = false;
  btn.disabled = false;
  btn.textContent = label;

  if (!res) return payError("Can't reach the server. Check your connection and try again.");
  if (res.status === 401) {
    return showMessage("Please log in again", "Your session ended. Log in, then open this page again from your notifications.", {
      href: "/login.html",
      label: "Log In",
    });
  }
  if (res.ok) {
    const via = method === "card" ? `card ending ${cardLast4(form)}` : method === "paypal" ? "PayPal" : "Alipay";
    clearPaymentFields(form);
    booking = body.booking;
    return renderDone(body.paidNowCents, via, body.paidKind);
  }
  if (res.status === 409 && body.booking?.remainingCents === 0) {
    booking = body.booking;
    return renderDone(null);
  }
  if (res.status === 409 && body.booking?.pendingCents > 0) {
    booking = body.booking;
    return showPending();
  }
  payError(body.error || "Something went wrong. Please try again.");
});

/* ---------- a payment is being confirmed ---------- */
function showPending() {
  const b = booking;
  showMessage(
    "Payment being confirmed",
    `We received your payment of ${moneyExact(b.pendingCents)} for booking ${b.reference}. ` +
      "Our team will confirm it shortly and take it off your balance. You'll see a notification once it's done.",
    { href: "/", label: "Back to Home" }
  );
}

/* ---------- done ---------- */
// paidNowCents: just paid here (then waiting for the agency to confirm it), or null when
// there was nothing left to pay.
function renderDone(paidNowCents, via = "", kind = "balance") {
  const b = booking;
  const fresh = paidNowCents !== null;

  setText("done-title", fresh ? "Payment Received!" : "Already Paid in Full");
  setText(
    "done-text",
    fresh
      ? kind === "downpayment"
        ? `Thank you! We received your downpayment for your ${b.city} trip. Our team will confirm it shortly, and you'll get a notification once it's applied to your booking.`
        : `Thank you! We received your ${kind === "balance" ? "final payment" : "payment"} for your ${b.city} trip. Our team will confirm it shortly, and you'll get a notification once your trip is fully paid.`
      : `There's nothing left to pay on this booking. Your ${b.city} trip on ${shortDate(b.start)} is all set.`
  );
  setText("reference", b.reference);
  setText("paid-now", fresh ? `${moneyExact(paidNowCents)}${via ? ` via ${via}` : ""} (being confirmed)` : "—");
  setText("paid-total", fresh ? `${moneyExact(b.paidCents)} confirmed so far` : moneyExact(b.paidCents));
  bound("paid-now").closest("div").hidden = !fresh;

  messageBox.hidden = true;
  card.hidden = false;
  payStep.hidden = true;
  doneStep.hidden = false;
  doneStep.querySelector("h2").focus();
}

/* ---------- start ---------- */
async function start() {
  if (!/^GT-[A-Z0-9]{6}$/.test(ref)) {
    return showMessage("Booking not found", "This payment link is missing a booking reference. Open it again from your notifications.", {
      href: "/",
      label: "Go to Home",
    });
  }

  const user = await currentUser();
  if (!user) {
    return showMessage("Log in to pay your balance", `Log in to the account you booked with to pay for booking ${ref}.`, {
      href: "/login.html",
      label: "Log In",
    });
  }

  let res = null;
  let body = {};
  try {
    res = await fetch(`/api/booking?ref=${encodeURIComponent(ref)}`, { credentials: "same-origin" });
    body = await res.json().catch(() => ({}));
  } catch {
    res = null;
  }
  if (!res) {
    return showMessage("Can't reach the server", "Check your connection and refresh the page.", null);
  }
  if (!res.ok) {
    return showMessage("Booking not found", body.error || "We couldn't load this booking.", { href: "/contacts.html", label: "Contact Us" });
  }

  booking = body.booking;
  today = body.today || today;

  if (booking.remainingCents <= 0) return renderDone(null);
  if (booking.pendingCents > 0) return showPending();
  if (booking.start <= today) {
    return showMessage(
      "This trip has already started",
      `Booking ${booking.reference} still shows ${moneyExact(booking.remainingCents)} unpaid. Please contact us to settle it.`,
      { href: "/contacts.html", label: "Contact Us" }
    );
  }

  document.title = `${booking.status === "payment_pending" ? "Complete Payment" : "Pay Balance"} · ${booking.reference} — GlobeTrek`;
  renderPay();
  showMethodFields();
}

start();
