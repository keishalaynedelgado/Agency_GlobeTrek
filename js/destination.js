// Country page (destination.html?country=china): city tour cards, filters and itinerary.
import { findCountry, findTour, toursIn } from "./booking-data.js";
import { dateRange, loadAvailability, money, monthLabel, openSeats, slotInfo, startBooking } from "./booking.js";

const params = new URLSearchParams(location.search);
const country = findCountry(params.get("country"));
if (!country) location.replace("/packages.html");

const tours = country ? toursIn(country.id) : [];
const grid = document.getElementById("tour-grid");
const empty = document.getElementById("tour-empty");
const query = document.getElementById("tour-query");
const monthSelect = document.getElementById("tour-month");
const filterNote = document.getElementById("dest-filter-note");

const ICON_CAL =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>';
const ICON_GROUP =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="8" r="3" /><circle cx="17" cy="9" r="2.5" /><path d="M3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M15.5 14c2.9.3 5.5 2 5.5 5" /></svg>';

/* ---------- page header ---------- */
if (country) {
  document.title = `${country.name} Tours — GlobeTrek`;
  document.getElementById("dest-title").textContent = country.name;
  document.getElementById("dest-hero-img").src = country.image;
  document.querySelector('meta[name="description"]').content =
    `${country.name} city tours by GlobeTrek: ${tours.map((t) => t.city).join(", ")}. Pick a date and book online.`;
}

/* ---------- cards ---------- */
function cardHTML(tour) {
  const seats = openSeats(tour);
  return `
    <li class="package-card tour-card" id="${tour.id}" data-tour="${tour.id}">
      <div class="package-photo">
        <img src="${tour.image}" data-fallback="${country.image}" alt="${tour.city}" loading="lazy" />
        <span class="tag tag--hot">${country.region}</span>
        <span class="tag ${seats ? "tag--open" : "tag--full"}">${seats ? "Available" : "Full"}</span>
        <img class="package-flag${country.flagLeft ? " package-flag--left" : ""}" src="${country.flag}" alt="" />
      </div>
      <div class="package-body">
        <h2>${tour.city}</h2>
        <p>${tour.blurb}</p>
      </div>
      <ul class="tour-chips">
        <li>${ICON_CAL}${tour.days} Days / ${tour.nights} Nights</li>
        <li>${ICON_GROUP}${tour.kind}</li>
      </ul>
      <div class="tour-slots">
        <span>Available slots: <b>${seats}</b></span>
        <button type="button" class="tour-book" data-book="${tour.id}" ${seats ? "" : "disabled"}
          aria-label="${seats ? `Book the ${tour.city} tour` : `${tour.city} tour is fully booked`}">${seats ? "Book Now" : "Sold Out"}</button>
      </div>
      <div class="tour-foot">
        <span class="tour-price">${money(tour.price * 100)} / person</span>
        <button type="button" class="tour-itin" data-itinerary="${tour.id}" aria-label="View the ${tour.city} itinerary">
          View Itinerary <span aria-hidden="true">→</span>
        </button>
      </div>
    </li>`;
}

function render() {
  grid.innerHTML = tours.map(cardHTML).join("");
  filter();
}

// Photos for each tour go in /assets/images/tours/<id>.jpg; until then show the country photo.
grid.addEventListener(
  "error",
  (e) => {
    const img = e.target;
    if (img.dataset?.fallback && img.src !== new URL(img.dataset.fallback, location.href).href) {
      img.src = img.dataset.fallback;
    }
  },
  true
);

/* ---------- filters: text search + travel month ---------- */
function bookable(tour, slot) {
  const info = slotInfo(tour, slot);
  return !info.closed && info.seatsLeft > 0;
}

function fillMonths() {
  const months = new Set();
  for (const t of tours) for (const s of t.slots) if (bookable(t, s)) months.add(s.start.slice(0, 7));
  const current = monthSelect.value;
  monthSelect.length = 1;
  for (const ym of [...months].sort()) monthSelect.add(new Option(monthLabel(ym), ym));
  monthSelect.value = months.has(current) ? current : "";
}

function departsIn(tour, ym) {
  return tour.slots.some((s) => s.start.startsWith(ym) && bookable(tour, s));
}

function filter() {
  const term = query.value.trim().toLowerCase();
  const ym = monthSelect.value;
  let shown = 0;
  for (const card of grid.children) {
    const tour = findTour(card.dataset.tour);
    const text = `${tour.city} ${tour.blurb} ${tour.itinerary.join(" ")}`.toLowerCase();
    const match = (!term || text.includes(term)) && (!ym || departsIn(tour, ym));
    card.hidden = !match;
    if (match) shown++;
  }

  monthSelect.closest(".month-filter").classList.toggle("is-active", Boolean(ym));
  filterNote.hidden = !ym;
  if (ym) filterNote.innerHTML = `Showing tours departing in <b>${monthLabel(ym)}</b> · <button type="button" class="link-btn" data-clear-month>Any month</button>`;

  empty.hidden = shown > 0;
  if (!shown) {
    const what = [term && `“${query.value.trim()}”`, ym && `departing in ${monthLabel(ym)}`].filter(Boolean).join(" ");
    empty.textContent = `No ${country.name} tours match ${what}. Try another search or month.`;
  }
}

query.addEventListener("input", filter);
monthSelect.addEventListener("change", filter);
filterNote.addEventListener("click", (e) => {
  if (!e.target.closest("[data-clear-month]")) return;
  monthSelect.value = "";
  filter();
  monthSelect.focus();
});

/* ---------- itinerary popup ---------- */
const itin = document.getElementById("itinerary-dialog");
const part = (name) => itin.querySelector(`[data-itin="${name}"]`);

function openItinerary(tour) {
  const img = part("image");
  img.onerror = () => {
    img.onerror = null;
    img.src = country.image;
  };
  img.src = tour.image;
  part("title").textContent = `${tour.city}, ${country.name}`;
  part("length").textContent = `${tour.days} Days / ${tour.nights} Nights · ${tour.kind}`;
  part("price").textContent = `${money(tour.price * 100)} / person`;

  const days = part("days");
  days.replaceChildren(
    ...tour.itinerary.map((text, i) => {
      const li = document.createElement("li");
      li.innerHTML = `<b>Day ${i + 1}</b><span></span>`;
      li.querySelector("span").textContent = text;
      return li;
    })
  );

  const upcoming = tour.slots.filter((s) => bookable(tour, s));
  const dates = document.createElement("li");
  dates.className = "itin-dates";
  dates.innerHTML = "<b>Dates</b><span></span>";
  dates.querySelector("span").textContent = upcoming.length
    ? upcoming.map((s) => dateRange(s.start, s.end)).join(" · ")
    : "Fully booked for now. Contact us to join the waiting list.";
  days.append(dates);

  const book = part("book");
  book.dataset.book = tour.id;
  book.disabled = !upcoming.length;
  book.textContent = upcoming.length ? "Book Now" : "Sold Out";
  itin.showModal();
}

/* ---------- clicks ---------- */
document.addEventListener("click", (e) => {
  const bookBtn = e.target.closest("[data-book]");
  if (bookBtn && !bookBtn.disabled) {
    if (itin.open) itin.close();
    return startBooking(bookBtn.dataset.book);
  }
  const itinBtn = e.target.closest("[data-itinerary]");
  if (itinBtn) openItinerary(findTour(itinBtn.dataset.itinerary));
});

/* ---------- start ---------- */
if (country) {
  render();
  fillMonths();
  document.addEventListener("availability", () => {
    render();
    fillMonths();
    filter();
  });
  await loadAvailability(country.id);

  // Links like destination.html?country=china&tour=shanghai scroll to (and highlight) that tour.
  const target = findTour(params.get("tour"));
  if (target?.country === country.id) {
    const card = document.getElementById(target.id);
    card?.scrollIntoView({ behavior: "smooth", block: "center" });
    card?.classList.add("is-highlighted");
  }
}
