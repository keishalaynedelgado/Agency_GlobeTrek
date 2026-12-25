// Home page: "Upcoming Trips" shows up to three countries added in the admin app
// (Destinations): the ones with the soonest departures that can still be booked online,
// or a "No packages yet" card when there are none.
import "./catalog.js";
import { bookingClosed, isOnSale, listedCountries, todayISO, toursIn } from "./booking-data.js";

const MAX_CARDS = 3;
const today = todayISO();

/** The first departure date in a country that's still open for booking, or null. */
function nextDeparture(countryId) {
  const starts = toursIn(countryId).flatMap((t) =>
    t.slots.filter((s) => s.seats > 0 && !bookingClosed(s, today)).map((s) => s.start)
  );
  return starts.length ? starts.sort()[0] : null;
}

const upcoming = listedCountries()
  .filter(isOnSale)
  .map((c) => ({ c, next: nextDeparture(c.id) }))
  .filter((x) => x.next)
  .sort((a, b) => a.next.localeCompare(b.next))
  .slice(0, MAX_CARDS);

const list = document.getElementById("trip-list");

if (!upcoming.length) {
  const empty = document.createElement("div");
  empty.className = "trip-card trip-card--empty";
  empty.innerHTML = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5z" /></svg>
    <strong>No packages yet</strong>
    <span>New trips are coming soon.</span>`;
  list.append(empty);
} else {
  for (const { c } of upcoming) {
    const a = document.createElement("a");
    a.className = "trip-card";
    a.href = `/destination.html?country=${encodeURIComponent(c.id)}`;
    const img = document.createElement("img");
    img.src = c.image;
    img.alt = "";
    img.addEventListener("error", () => img.remove());
    const name = document.createElement("span");
    name.textContent = c.name;
    a.append(img, name);
    list.append(a);
  }
}
