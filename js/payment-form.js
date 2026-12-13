// Payment form helpers shared by the booking popup (js/booking.js) and the balance page (js/pay.js):
// field errors, card input formatting and card / Alipay / PayPal checks.
import { EMAIL_RE } from "./booking-data.js";

export function fieldError(form, name, message) {
  const slot = form.querySelector(`[data-error-for="${name}"]`);
  if (slot) slot.textContent = message || "";
  const input = form.elements[name];
  if (!(input instanceof Element)) return; // missing, or a radio group
  input.closest(".bk-field")?.classList.toggle("has-error", Boolean(message));
  input.setAttribute("aria-invalid", message ? "true" : "false");
}

/** Shows `errors` ({ field: message }) on the form. Returns true when there are none. */
export function showErrors(form, errors) {
  form.querySelectorAll("[data-error-for]").forEach((el) => fieldError(form, el.dataset.errorFor, ""));
  for (const [name, msg] of Object.entries(errors)) fieldError(form, name, msg);
  const first = form.querySelector("[aria-invalid='true']");
  first?.focus();
  return !first;
}

/** Links each error message to its input for screen readers, and clears it on edit. */
export function wireFieldErrors(form) {
  form.querySelectorAll("[data-error-for]").forEach((el) => {
    const input = form.elements[el.dataset.errorFor];
    if (!input?.id) return;
    el.id = `${input.id}-error`;
    input.setAttribute("aria-describedby", el.id);
  });
  form.addEventListener("input", (e) => {
    if (e.target.name) fieldError(form, e.target.name, "");
  });
}

/** Light input formatting: "1234 5678 …", "MM/YY", digits-only CVV. */
export function formatCardInputs(form) {
  const f = form.elements;
  f.cardNumber.addEventListener("input", (e) => {
    const digits = e.target.value.replace(/\D/g, "").slice(0, 19);
    e.target.value = digits.replace(/(\d{4})(?=\d)/g, "$1 ");
  });
  f.cardExpiry.addEventListener("input", (e) => {
    const digits = e.target.value.replace(/\D/g, "").slice(0, 4);
    e.target.value = digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
  });
  f.cardCvv.addEventListener("input", (e) => {
    e.target.value = e.target.value.replace(/\D/g, "").slice(0, 4);
  });
}

function luhn(num) {
  let sum = 0;
  let double = false;
  for (let i = num.length - 1; i >= 0; i--) {
    let d = Number(num[i]);
    if (double && (d *= 2) > 9) d -= 9;
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

/** Checks the card or wallet fields for `method`. Returns { field: message } (empty when valid). */
export function paymentErrors(form, method, today) {
  const f = form.elements;
  const errors = {};
  if (method === "card") {
    const num = f.cardNumber.value.replace(/\D/g, "");
    if (num.length < 13 || !luhn(num)) errors.cardNumber = "Enter a valid card number.";
    if (f.cardName.value.trim().length < 2) errors.cardName = "Enter the name on the card.";
    const m = /^(\d{2})\/(\d{2})$/.exec(f.cardExpiry.value);
    if (!m || +m[1] < 1 || +m[1] > 12) errors.cardExpiry = "Use MM/YY.";
    else if (`20${m[2]}-${m[1]}` < today.slice(0, 7)) errors.cardExpiry = "This card has expired.";
    if (!/^\d{3,4}$/.test(f.cardCvv.value)) errors.cardCvv = "3 or 4 digits.";
  } else {
    const v = f.wallet.value.trim();
    if (!EMAIL_RE.test(v) && !/^\+?\d{7,15}$/.test(v.replace(/[\s()-]/g, ""))) {
      errors.wallet = "Enter your account email or mobile number.";
    }
  }
  return errors;
}

/** Last 4 digits of the card number (the only card detail sent to the server). */
export const cardLast4 = (form) => form.elements.cardNumber.value.replace(/\D/g, "").slice(-4);

/** Empties the card and wallet fields once they're no longer needed. */
export const clearPaymentFields = (form) =>
  ["cardNumber", "cardName", "cardExpiry", "cardCvv", "wallet"].forEach((n) => (form.elements[n].value = ""));
