// Header: when a user is logged in, turn "Log In / Sign Up" into "Hi, Name / Log Out".
const loginLink = document.querySelector('a[href="/login.html"]');
const signupLink = document.querySelector('a[href="/signup.html"]');

if (loginLink && signupLink) {
  fetch("/api/me", { credentials: "same-origin" })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      const user = data?.user;
      if (!user) return;

      loginLink.textContent = `Hi, ${user.firstName}`;
      loginLink.removeAttribute("href");
      loginLink.setAttribute("aria-label", `Logged in as ${user.firstName} ${user.lastName}`);
      loginLink.style.cursor = "default";

      signupLink.textContent = "Log Out";
      signupLink.setAttribute("href", "#");
      signupLink.addEventListener("click", async (e) => {
        e.preventDefault();
        await fetch("/api/logout", { method: "POST", credentials: "same-origin" });
        location.reload();
      });
    })
    .catch(() => {});
}
