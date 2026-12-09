// Header: when a user is logged in, turn "Log In / Sign Up" into "Hi, Name / Log Out".
// Also exports the current user for other scripts (e.g. the booking flow).
const loginLink = document.querySelector('a[href="/login.html"]');
const signupLink = document.querySelector('a[href="/signup.html"]');

let userPromise = null;
let shown = false;

/** Resolves to the logged-in user, or null. Fetched once per page load. */
export function currentUser() {
  userPromise ??= fetch("/api/me", { credentials: "same-origin" })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => data?.user || null)
    .catch(() => null);
  return userPromise;
}

/** Call after logging in or signing up without a page reload. */
export function setUser(user) {
  userPromise = Promise.resolve(user);
  showUser(user);
}

function showUser(user) {
  if (!user || !loginLink || !signupLink) return;

  loginLink.textContent = `Hi, ${user.firstName}`;
  loginLink.removeAttribute("href");
  loginLink.setAttribute("aria-label", `Logged in as ${user.firstName} ${user.lastName}`);
  loginLink.style.cursor = "default";

  signupLink.textContent = "Log Out";
  signupLink.setAttribute("href", "#");
  if (shown) return;
  shown = true;
  signupLink.addEventListener("click", async (e) => {
    e.preventDefault();
    await fetch("/api/logout", { method: "POST", credentials: "same-origin" });
    location.reload();
  });
}

currentUser().then(showUser);
