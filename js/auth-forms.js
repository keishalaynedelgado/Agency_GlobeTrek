// Sign Up / Log In form logic, shared by the auth pages (js/auth.js)
// and the "Create an account" popup on the destination pages (js/booking.js).

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Show / hide password buttons inside `root`. */
export function wirePasswordToggles(root = document) {
  root.querySelectorAll(".pw-toggle").forEach((btn) => {
    btn.addEventListener("click", () => {
      const input = btn.parentElement.querySelector("input");
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      btn.setAttribute("aria-pressed", String(show));
      btn.setAttribute("aria-label", show ? "Hide password" : "Show password");
    });
  });
}

function setError(form, name, message) {
  const slot = form.querySelector(`[data-error-for="${name}"]`);
  if (slot) slot.textContent = message || "";
  const input = form.elements[name];
  const field = input?.closest?.(".field");
  if (field) field.classList.toggle("has-error", Boolean(message));
  if (input && input.setAttribute) input.setAttribute("aria-invalid", message ? "true" : "false");
}

function clearErrors(form) {
  form.querySelectorAll("[data-error-for]").forEach((el) => setError(form, el.dataset.errorFor, ""));
}

export function setStatus(form, message, isError = false) {
  const el = form.querySelector(".auth-status");
  el.textContent = message;
  el.classList.toggle("is-error", isError);
}

function focusFirstError(form) {
  const first = form.querySelector(".has-error input, [aria-invalid='true']");
  first?.focus();
}

async function post(url, data) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(data),
  });
  let body = {};
  try {
    body = await res.json();
  } catch {}
  return { ok: res.ok, status: res.status, body };
}

const checks = {
  signup(f) {
    const data = {
      firstName: f.firstName.value.trim(),
      lastName: f.lastName.value.trim(),
      email: f.email.value.trim(),
      password: f.password.value,
      terms: f.terms.checked,
    };
    const errors = {};
    if (!data.firstName) errors.firstName = "Enter your first name.";
    if (!data.lastName) errors.lastName = "Enter your last name.";
    if (!EMAIL_RE.test(data.email)) errors.email = "Enter a valid email address.";
    if (data.password.length < 8) errors.password = "Use at least 8 characters.";
    if (f.confirmPassword.value !== data.password) errors.confirmPassword = "Passwords don't match.";
    if (!data.terms) errors.terms = "Please accept the terms & conditions.";
    return { data, errors, url: "/api/signup" };
  },
  login(f) {
    const data = {
      email: f.email.value.trim(),
      password: f.password.value,
      remember: Boolean(f.remember?.checked),
    };
    const errors = {};
    if (!EMAIL_RE.test(data.email)) errors.email = "Enter a valid email address.";
    if (!data.password) errors.password = "Enter your password.";
    return { data, errors, url: "/api/login" };
  },
};

/**
 * Validates and submits a sign-up or log-in form.
 * mode: "signup" | "login". onSuccess(user, form) runs after the server accepts it.
 */
export function wireAuthForm(form, { mode, onSuccess }) {
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearErrors(form);

    const { data, errors, url } = checks[mode](form.elements);
    if (Object.keys(errors).length) {
      for (const [name, msg] of Object.entries(errors)) setError(form, name, msg);
      setStatus(form, "");
      return focusFirstError(form);
    }

    const button = form.querySelector(".auth-submit");
    const label = button.textContent;
    button.disabled = true;
    button.textContent = "Please wait…";
    setStatus(form, "");

    try {
      const { ok, body } = await post(url, data);
      if (ok) {
        button.disabled = false;
        button.textContent = label;
        return onSuccess(body.user, form);
      }
      for (const [name, msg] of Object.entries(body.errors || {})) setError(form, name, msg);
      setStatus(form, body.error || "Something went wrong. Please try again.", true);
      focusFirstError(form);
    } catch {
      setStatus(form, "Can't reach the server. Is it running?", true);
    }
    button.disabled = false;
    button.textContent = label;
  });

  /* Clear a field's error as soon as the user edits it */
  form.addEventListener("input", (e) => {
    if (e.target.name) setError(form, e.target.name, "");
  });
}
