// Sign Up / Log In forms: client-side checks, then POST to the /api routes.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/* Show / hide password buttons */
document.querySelectorAll(".pw-toggle").forEach((btn) => {
  btn.addEventListener("click", () => {
    const input = btn.parentElement.querySelector("input");
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    btn.setAttribute("aria-pressed", String(show));
    btn.setAttribute("aria-label", show ? "Hide password" : "Show password");
  });
});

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

function setStatus(form, message, isError = false) {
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

async function submit(form, url, data, successText) {
  const button = form.querySelector(".auth-submit");
  const label = button.textContent;
  button.disabled = true;
  button.textContent = "Please wait…";
  setStatus(form, "");

  try {
    const { ok, body } = await post(url, data);
    if (ok) {
      setStatus(form, successText.replace("{name}", body.user?.firstName || ""));
      setTimeout(() => location.assign("/"), 900);
      return;
    }
    for (const [name, msg] of Object.entries(body.errors || {})) setError(form, name, msg);
    setStatus(form, body.error || "Something went wrong. Please try again.", true);
    focusFirstError(form);
  } catch {
    setStatus(form, "Can't reach the server. Is it running?", true);
  }
  button.disabled = false;
  button.textContent = label;
}

/* ---------- Sign Up ---------- */
const signupForm = document.getElementById("signup-form");
if (signupForm) {
  signupForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const f = signupForm.elements;
    clearErrors(signupForm);

    const data = {
      firstName: f.firstName.value.trim(),
      lastName: f.lastName.value.trim(),
      email: f.email.value.trim(),
      password: f.password.value,
      terms: f.terms.checked,
    };

    let valid = true;
    const fail = (name, msg) => {
      setError(signupForm, name, msg);
      valid = false;
    };
    if (!data.firstName) fail("firstName", "Enter your first name.");
    if (!data.lastName) fail("lastName", "Enter your last name.");
    if (!EMAIL_RE.test(data.email)) fail("email", "Enter a valid email address.");
    if (data.password.length < 8) fail("password", "Use at least 8 characters.");
    if (f.confirmPassword.value !== data.password) fail("confirmPassword", "Passwords don't match.");
    if (!data.terms) fail("terms", "Please accept the terms & conditions.");

    if (!valid) {
      setStatus(signupForm, "");
      return focusFirstError(signupForm);
    }
    submit(signupForm, "/api/signup", data, "Welcome aboard, {name}! Taking you home…");
  });
}

/* ---------- Log In ---------- */
const loginForm = document.getElementById("login-form");
if (loginForm) {
  loginForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const f = loginForm.elements;
    clearErrors(loginForm);

    const data = {
      email: f.email.value.trim(),
      password: f.password.value,
      remember: f.remember.checked,
    };

    let valid = true;
    if (!EMAIL_RE.test(data.email)) {
      setError(loginForm, "email", "Enter a valid email address.");
      valid = false;
    }
    if (!data.password) {
      setError(loginForm, "password", "Enter your password.");
      valid = false;
    }
    if (!valid) {
      setStatus(loginForm, "");
      return focusFirstError(loginForm);
    }
    submit(loginForm, "/api/login", data, "Welcome back, {name}! Taking you home…");
  });
}

/* Clear a field's error as soon as the user edits it */
document.querySelectorAll(".auth-form").forEach((form) => {
  form.addEventListener("input", (e) => {
    if (e.target.name) setError(form, e.target.name, "");
  });
});
