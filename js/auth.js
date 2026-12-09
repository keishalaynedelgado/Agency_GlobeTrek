// Sign Up / Log In pages: wire up the form, then go home after success.
import { setStatus, wireAuthForm, wirePasswordToggles } from "./auth-forms.js";

wirePasswordToggles();

const goHome = (text) => (user, form) => {
  setStatus(form, text.replace("{name}", user?.firstName || ""));
  setTimeout(() => location.assign("/"), 900);
};

const signupForm = document.getElementById("signup-form");
if (signupForm) {
  wireAuthForm(signupForm, { mode: "signup", onSuccess: goHome("Welcome aboard, {name}! Taking you home…") });
}

const loginForm = document.getElementById("login-form");
if (loginForm) {
  wireAuthForm(loginForm, { mode: "login", onSuccess: goHome("Welcome back, {name}! Taking you home…") });
}
