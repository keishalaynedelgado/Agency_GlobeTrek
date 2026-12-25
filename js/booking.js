// Booking popup: choose a date → lead traveler → payment → confirmation.
// Logged-out visitors get the "Create an account" popup first, then carry on booking.
import "./catalog.js"; // destinations added in the admin app, before anything below runs
import {
  BALANCE_DUE_DAYS,
  MAX_TRAVELERS,
  PASSPORT_VALID_MONTHS,
  addMonths,
  bookingClosed,
  canPayDown,
  findCountry,
  findSlot,
  findTour,
  quote,
  todayISO,
  toursIn,
  validateTraveler,
} from "./booking-data.js";
import { currentUser, setUser } from "./session.js";
import { wireAuthForm, wirePasswordToggles } from "./auth-forms.js";
import {
  cardLast4,
  clearPaymentFields,
  fieldError,
  formatCardInputs,
  paymentErrors,
  showErrors,
  wireFieldErrors,
} from "./payment-form.js";

import { dateRange, longDate, money, moneyExact, monthLabel, plural } from "./format.js";

// Re-exported for js/destination.js.
export { dateRange, longDate, money, monthLabel };

function setImage(img, src, fallback) {
  img.onerror = fallback
    ? () => {
        img.onerror = null;
        img.src = fallback;
      }
    : null;
  img.src = src;
}

/* =================== availability =================== */
let avail = null; // { today, offline, tours: { [tourId]: [{ id, seatsLeft, closed }] } }

/** Loads seats left for every tour in a country. Falls back to the static data if the server is down. */
export async function loadAvailability(countryId) {
  try {
    const res = await fetch(`/api/availability?country=${encodeURIComponent(countryId)}`, { credentials: "same-origin" });
    if (!res.ok) throw new Error(String(res.status));
    avail = { ...(await res.json()), offline: false };
  } catch {
    const today = todayISO();
    avail = {
      today,
      offline: true,
      tours: Object.fromEntries(
        toursIn(countryId).map((t) => [
          t.id,
          t.slots.map((s) => ({ id: s.id, seatsLeft: s.seats, closed: bookingClosed(s, today) })),
        ])
      ),
    };
  }
  document.dispatchEvent(new CustomEvent("availability", { detail: avail }));
  return avail;
}

const today = () => avail?.today || todayISO();

export function slotInfo(tour, slot) {
  const live = avail?.tours?.[tour.id]?.find((s) => s.id === slot.id);
  return live || { id: slot.id, seatsLeft: slot.seats, closed: bookingClosed(slot, today()) };
}

/** Seats still bookable on a tour, across all of its open dates. */
export function openSeats(tour) {
  return tour.slots.reduce((sum, s) => {
    const info = slotInfo(tour, s);
    return sum + (info.closed ? 0 : info.seatsLeft);
  }, 0);
}

/* =================== shared dialog helpers =================== */
document.querySelectorAll("dialog.modal").forEach((d) => {
  d.addEventListener("click", (e) => {
    if (e.target.closest("[data-close]")) d.close();
  });
});

// Link each error message to its input for screen readers, and clear it on edit.
document.querySelectorAll("#booking-dialog form").forEach(wireFieldErrors);

/* =================== account popup =================== */
const authDlg = document.getElementById("auth-dialog");
let afterAuth = null; // what to do once the visitor is signed in

function authView(view) {
  authDlg.querySelectorAll("[data-auth-view]").forEach((el) => (el.hidden = el.dataset.authView !== view));
  authDlg.querySelectorAll("[data-art]").forEach((el) => (el.hidden = el.dataset.art !== view));
  authDlg.querySelector("[data-auth-art]").className = `auth-art auth-art--${view}`;
  // keep aria-labelledby pointing at the visible title
  authDlg.querySelectorAll(".auth-title").forEach((h) => h.removeAttribute("id"));
  authDlg.querySelector(`[data-auth-view="${view}"] .auth-title`).id = "auth-dialog-title";
}

function openAuth(tour, then, view = "signup") {
  afterAuth = then;
  authDlg.querySelectorAll("[data-auth-tour]").forEach((el) => (el.textContent = `the ${tour.city} tour`));
  authDlg.querySelectorAll("form").forEach((f) => {
    f.reset();
    f.querySelectorAll(".field-error").forEach((el) => (el.textContent = ""));
    f.querySelectorAll(".has-error").forEach((el) => el.classList.remove("has-error"));
    f.querySelector(".auth-status").textContent = "";
  });
  authView(view);
  authDlg.showModal();
}

authDlg.addEventListener("click", (e) => {
  const sw = e.target.closest("[data-auth-switch]");
  if (!sw) return;
  authView(sw.dataset.authSwitch);
  authDlg.querySelector(`[data-auth-view="${sw.dataset.authSwitch}"] input`)?.focus();
});

wirePasswordToggles(authDlg);
authDlg.querySelectorAll("[data-auth-form]").forEach((form) => {
  wireAuthForm(form, {
    mode: form.dataset.authForm,
    onSuccess(user) {
      setUser(user);
      authDlg.close();
      const next = afterAuth;
      afterAuth = null;
      next?.(user);
    },
  });
});

/* =================== booking popup =================== */
const dlg = document.getElementById("booking-dialog");
const STEPS = ["dates", "traveler", "payment", "done"];
const travelerForm = document.getElementById("bk-traveler-form");
const payForm = document.getElementById("bk-pay-form");
const slotList = document.getElementById("bk-slot-list");
const travOut = document.getElementById("bk-trav");

const S = {
  tour: null,
  country: null,
  slot: null,
  travelers: 1,
  traveler: null,
  option: null,
  method: "card",
  booking: null,
  busy: false,
};

const setText = (name, text) => dlg.querySelectorAll(`[data-bind="${name}"]`).forEach((el) => (el.textContent = text));
const stepError = (step, msg) => (dlg.querySelector(`[data-error="${step}"]`).textContent = msg || "");

/** Entry point for every "Book Now" button. */
export async function startBooking(tourId) {
  const tour = findTour(tourId);
  if (!tour) return;
  const user = await currentUser();
  if (!user) return openAuth(tour, (u) => openBooking(tour, u));
  openBooking(tour, user);
}

function openBooking(tour, user) {
  Object.assign(S, {
    tour,
    country: findCountry(tour.country),
    slot: null,
    travelers: 1,
    traveler: null,
    option: null,
    method: "card",
    booking: null,
    busy: false,
  });

  travelerForm.reset();
  payForm.reset();
  clearPassportPhoto();
  showErrors(travelerForm, {});
  showErrors(payForm, {});
  ["dates", "payment"].forEach((s) => stepError(s, ""));
  travelerForm.elements.fullName.value = `${user.firstName} ${user.lastName}`.trim();
  travelerForm.elements.email.value = user.email || "";

  dlg.querySelectorAll('[data-bind="image"]').forEach((img) => setImage(img, tour.image, S.country.image));
  setText("place", `${tour.city}, ${S.country.name}`);
  setText("length", `${tour.days} Days / ${tour.nights} Nights · ${tour.kind}`);
  setText("price", `${money(tour.price * 100)} / person`);

  renderSlots();
  go("dates");
  dlg.showModal();
  loadAvailability(tour.country).then(renderSlots);
}

function go(step) {
  const i = STEPS.indexOf(step);
  dlg.querySelectorAll(".bk-step").forEach((el) => (el.hidden = el.dataset.step !== step));
  dlg.querySelectorAll("[data-stepper]").forEach((li, j) => {
    const done = j < i;
    li.classList.toggle("is-done", done);
    li.querySelector(".dot").textContent = done ? "✓" : String(j + 1);
    if (j === i) li.setAttribute("aria-current", "step");
    else li.removeAttribute("aria-current");
  });
  dlg.querySelector("[data-back]").hidden = i === 0 || step === "done";

  if (step === "traveler") prepareTraveler();
  if (step === "payment") renderPayment();

  const heading = dlg.querySelector(`[data-step="${step}"] h2`);
  dlg.setAttribute("aria-labelledby", heading.id);
  dlg.scrollTop = 0;
  heading.focus({ preventScroll: true });
}

dlg.querySelector("[data-back]").addEventListener("click", () => {
  const i = STEPS.indexOf(dlg.querySelector(".bk-step:not([hidden])").dataset.step);
  if (i > 0) go(STEPS[i - 1]);
});

// Don't let Esc close the popup while a payment is being sent.
dlg.addEventListener("cancel", (e) => {
  if (S.busy) e.preventDefault();
});

/* ---------- step 1: dates & travelers ---------- */
function renderSlots() {
  const { tour } = S;
  if (!tour) return;
  slotList.replaceChildren();

  for (const slot of tour.slots) {
    const info = slotInfo(tour, slot);
    const unavailable = info.closed || info.seatsLeft < 1;
    if (unavailable && S.slot?.id === slot.id) S.slot = null;

    const label = document.createElement("label");
    label.className = `slot${unavailable ? " is-full" : ""}`;
    label.innerHTML = `
      <input type="radio" name="slot" value="${slot.id}" />
      <span class="slot-date"></span>
      <span class="slot-seats"></span>`;
    const input = label.querySelector("input");
    input.disabled = unavailable;
    input.checked = S.slot?.id === slot.id;
    label.querySelector(".slot-date").textContent = dateRange(slot.start, slot.end);
    label.querySelector(".slot-seats").textContent = info.closed
      ? "Booking closed"
      : unavailable
        ? "Fully booked"
        : `${plural(info.seatsLeft, "slot")} left`;
    slotList.append(label);
  }

  if (!tour.slots.length) {
    slotList.innerHTML = '<p class="bk-note">No dates are scheduled yet. Please contact us for a custom date.</p>';
  }
  updateTripPanel();
}

function seatsLeft() {
  return S.slot ? slotInfo(S.tour, S.slot).seatsLeft : MAX_TRAVELERS;
}

function updateTripPanel() {
  const max = Math.max(1, Math.min(MAX_TRAVELERS, seatsLeft()));
  S.travelers = Math.min(Math.max(1, S.travelers), max);
  travOut.textContent = String(S.travelers);
  dlg.querySelector('[data-count="-1"]').disabled = S.travelers <= 1;
  dlg.querySelector('[data-count="1"]').disabled = S.travelers >= max;

  setText("seats", S.slot ? `${seatsLeft()} left` : "Pick a date");
  let note = "";
  if (S.slot) {
    note = `Total ${money(S.tour.price * 100 * S.travelers)} for ${plural(S.travelers, "traveler")}`;
    if (S.travelers >= seatsLeft()) note += " · that's every slot left on this date";
    else if (S.travelers >= MAX_TRAVELERS) note += ` · for groups over ${MAX_TRAVELERS}, contact us`;
  }
  setText("trav-note", note);
}

slotList.addEventListener("change", (e) => {
  S.slot = findSlot(S.tour, e.target.value);
  stepError("dates", "");
  updateTripPanel();
});

dlg.querySelectorAll("[data-count]").forEach((btn) =>
  btn.addEventListener("click", () => {
    S.travelers += Number(btn.dataset.count);
    updateTripPanel();
  })
);

dlg.querySelector('[data-next="traveler"]').addEventListener("click", () => {
  if (!S.slot) {
    stepError("dates", "Please choose a travel date.");
    slotList.querySelector("input:not(:disabled)")?.focus();
    return;
  }
  go("traveler");
});

/* ---------- step 2: lead traveler ---------- */
// Date of birth is a typed day plus month / year dropdowns, combined into the hidden "birthDate" field.
const dob = Object.fromEntries(
  [...travelerForm.querySelectorAll("[data-dob]")].map((el) => [el.dataset.dob, el])
);
const pad2 = (n) => String(n).padStart(2, "0");

function fillYears() {
  const latest = Number(today().slice(0, 4));
  const picked = dob.year.value;
  dob.year.length = 1; // keep the "Year" placeholder
  for (let y = latest; y >= 1900; y--) dob.year.add(new Option(String(y), String(y)));
  dob.year.value = picked;
}

/** Days in the chosen month (29 for February until a non-leap year is picked). */
function daysInMonth() {
  if (!dob.month.value) return 31;
  const year = Number(dob.year.value) || 2000; // 2000 is a leap year
  return new Date(Date.UTC(year, Number(dob.month.value), 0)).getUTCDate();
}

/** A message when the typed day can't exist, else "". */
function dayError() {
  const day = Number(dob.day.value);
  if (!dob.day.value || (day >= 1 && day <= daysInMonth())) return "";
  return `Enter a day from 1 to ${daysInMonth()}.`;
}

function birthDateValue() {
  const { day, month, year } = dob;
  if (!day.value || !month.value || !year.value) return "";
  return `${year.value}-${month.value}-${pad2(Number(day.value))}`;
}

fillYears();
Object.values(dob).forEach((el) => {
  el.setAttribute("aria-describedby", "t-birthDate-error");
  el.addEventListener(el === dob.day ? "input" : "change", () => fieldError(travelerForm, "birthDate", ""));
});
// Day: whole numbers only, at most 2 digits.
dob.day.addEventListener("input", () => {
  const digits = dob.day.value.replace(/\D/g, "").slice(0, 2);
  if (digits !== dob.day.value) dob.day.value = digits;
});

/** The hidden birthDate field can't take focus, so send it to the first empty (or wrong) part instead. */
function focusBirthDateIfFirst() {
  if (travelerForm.querySelector("[aria-invalid='true']") !== travelerForm.elements.birthDate) return;
  (dayError() ? dob.day : Object.values(dob).find((el) => !el.value) || dob.day).focus();
}

function prepareTraveler() {
  const f = travelerForm.elements;
  fillYears();
  f.passportExpiry.min = addMonths(S.slot.end, PASSPORT_VALID_MONTHS);
  setText(
    "companions",
    S.travelers > 1
      ? `Booking for ${plural(S.travelers, "traveler")}. Our team will contact you for your companions' passport details.`
      : "We use these details for your flights, hotel and entry requirements."
  );
}

/* ---------- passport photo ---------- */
// Resized in the browser (long side at most 2000 px, JPEG) so it uploads quickly but stays readable.
const passportBox = travelerForm.querySelector("[data-passport-photo]");
const passportInput = travelerForm.elements.passportPhoto;
let passportPhoto = null; // data URL, or null until one is chosen

function showPassportPhoto(src) {
  const img = passportBox.querySelector("img");
  img.hidden = !src;
  if (src) img.src = src;
  else img.removeAttribute("src");
  passportBox.classList.toggle("has-photo", Boolean(src));
  passportBox.querySelector("[data-photo-title]").textContent = src ? "Passport photo added" : "Upload a photo of your passport";
  passportBox.querySelector("[data-photo-choose]").textContent = src ? "Change photo" : "Choose photo";
}

function clearPassportPhoto() {
  passportPhoto = null;
  passportInput.value = "";
  showPassportPhoto(null);
}

async function shrinkPhoto(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error("Please choose a JPEG, PNG or WebP photo.");
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("We couldn't read that photo. Please try another one.");
  }
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.88);
}

passportInput.addEventListener("change", async () => {
  const file = passportInput.files[0];
  passportInput.value = "";
  if (!file) return;
  passportBox.classList.add("is-busy");
  try {
    passportPhoto = await shrinkPhoto(file);
    showPassportPhoto(passportPhoto);
    fieldError(travelerForm, "passportPhoto", "");
  } catch (err) {
    fieldError(travelerForm, "passportPhoto", err.message);
  } finally {
    passportBox.classList.remove("is-busy");
  }
});

travelerForm.addEventListener("submit", (e) => {
  e.preventDefault();
  travelerForm.elements.birthDate.value = birthDateValue();
  // Text fields only: the photo is added below, already resized.
  const data = Object.fromEntries([...new FormData(travelerForm)].filter(([, v]) => typeof v === "string"));
  for (const k of Object.keys(data)) data[k] = data[k].trim();
  data.passportPhoto = passportPhoto ?? "";
  data.passportNo = data.passportNo.toUpperCase();
  travelerForm.elements.passportNo.value = data.passportNo;

  const errors = validateTraveler(data, S.slot, today());
  if (dayError()) errors.birthDate = dayError();
  if (!showErrors(travelerForm, errors)) {
    focusBirthDateIfFirst();
    return;
  }
  S.traveler = data;
  go("payment");
});

/* ---------- step 3: payment ---------- */
function renderPayment() {
  const { tour, slot, travelers } = S;
  const downOk = canPayDown(slot, today());
  if (!downOk || !S.option) S.option = downOk ? "down" : "full";

  const f = payForm.elements;
  f.option.forEach((r) => {
    r.checked = r.value === S.option;
    r.disabled = r.value === "down" && !downOk;
  });
  showMethodFields();

  const hint = dlg.querySelector('[data-bind="down-hint"]');
  hint.hidden = downOk;
  hint.textContent = downOk ? "" : `Your trip leaves within ${BALANCE_DUE_DAYS} days, so it needs to be paid in full.`;

  const q = quote(tour, slot, travelers, S.option);
  setText("down-amount", `Pay ${moneyExact(quote(tour, slot, travelers, "down").dueNowCents)} now`);
  setText("full-amount", `Pay ${moneyExact(q.totalCents)} now`);

  setText("trip-line", `${dateRange(slot.start, slot.end)} · ${plural(travelers, "traveler")}`);
  setText("price-label", travelers > 1 ? `Package Price (${travelers} × ${money(tour.price * 100)})` : "Package Price");
  setText("total", moneyExact(q.totalCents));
  setText("due-label", S.option === "down" ? "50% Downpayment" : "Full Payment");
  setText("due-now", moneyExact(q.dueNowCents));
  setText("remaining", moneyExact(q.remainingCents));
  setText(
    "balance-note",
    q.remainingCents
      ? `Pay the remaining ${moneyExact(q.remainingCents)} by ${longDate(q.balanceDue)}, ${BALANCE_DUE_DAYS} days before departure.`
      : "You're paying in full, so there will be nothing left to pay."
  );
  setText("pay-btn", `Confirm & Pay ${moneyExact(q.dueNowCents)}`);
}

// Show the card fields or the Alipay/PayPal account field for the chosen method.
function showMethodFields() {
  payForm.elements.method.forEach((r) => (r.checked = r.value === S.method));
  const wallet = S.method !== "card";
  payForm.querySelector('[data-method-fields="card"]').hidden = wallet;
  payForm.querySelector('[data-method-fields="wallet"]').hidden = !wallet;
  setText("wallet-label", S.method === "paypal" ? "PayPal email" : "Alipay account (email or mobile number)");
}

payForm.addEventListener("change", (e) => {
  if (e.target.name === "option") {
    S.option = e.target.value;
    renderPayment();
  } else if (e.target.name === "method") {
    S.method = e.target.value;
    showErrors(payForm, {});
    showMethodFields();
  }
});

formatCardInputs(payForm);

payForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (S.busy) return;
  stepError("payment", "");
  if (!showErrors(payForm, paymentErrors(payForm, S.method, today()))) return;

  const btn = payForm.querySelector('[data-bind="pay-btn"]');
  const label = btn.textContent;
  S.busy = true;
  btn.disabled = true;
  btn.textContent = "Processing…";

  let res;
  let body = {};
  try {
    res = await fetch("/api/bookings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        tourId: S.tour.id,
        slotId: S.slot.id,
        travelers: S.travelers,
        traveler: S.traveler,
        payment: {
          option: S.option,
          method: S.method,
          last4: S.method === "card" ? cardLast4(payForm) : undefined,
        },
      }),
    });
    body = await res.json().catch(() => ({}));
  } catch {
    res = null;
  }

  S.busy = false;
  btn.disabled = false;
  btn.textContent = label;

  if (!res) return stepError("payment", "Can't reach the server. Check your connection and try again.");

  if (res.ok) {
    S.booking = body.booking;
    // Card details stay in the browser only as long as needed.
    clearPaymentFields(payForm);
    renderDone();
    go("done");
    loadAvailability(S.tour.country);
    return;
  }

  if (res.status === 401) {
    // Session ran out mid-booking: log in again, then come straight back to payment.
    dlg.close();
    return openAuth(
      S.tour,
      () => {
        dlg.showModal();
        go("payment");
      },
      "login"
    );
  }

  const message = body.error || "Something went wrong. Please try again.";
  if (body.step === "dates") {
    await loadAvailability(S.tour.country);
    renderSlots();
    go("dates");
    stepError("dates", message);
  } else if (body.step === "traveler") {
    go("traveler");
    if (!showErrors(travelerForm, body.errors || {})) focusBirthDateIfFirst();
  } else {
    stepError("payment", message);
  }
});

/* ---------- step 4: done ---------- */
function renderDone() {
  const b = S.booking;
  const paidFull = b.remainingCents === 0;
  const via = b.method === "card" ? `card ending ${b.last4}` : b.method === "paypal" ? "PayPal" : "Alipay";

  dlg.querySelector('[data-step="done"]').classList.toggle("is-paid-full", paidFull);
  // The payment is pending until the agency confirms it in the admin app.
  setText("done-title", paidFull ? "Payment Received!" : "You're all set!");
  setText(
    "done-text",
    paidFull
      ? `You've paid ${moneyExact(b.paidCents)} for your ${S.tour.city} trip in full, so there's nothing left to pay. Our team will confirm your payment shortly, and you'll get a notification once it's done. Your booking reference is ${b.reference}.`
      : "We've received your payment. Our team will confirm it shortly, and you'll get a notification once it's applied to your booking. Thank you for booking with GlobeTrek!"
  );
  setText("reference", b.reference);
  setText("paid", `${moneyExact(b.paidCents)} via ${via} (being confirmed)`);
  setText(
    "next",
    `Pay the remaining ${moneyExact(b.remainingCents)} by ${longDate(b.balanceDue)}. You can pay it online any time from the notification bell at the top of any page.`
  );
}
