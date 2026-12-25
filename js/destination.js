// Country page (destination.html?country=china): city tour cards, filters and itinerary.
import "./catalog.js"; // destinations added in the admin app
import { findCountry, findTour, isOnSale, toursIn } from "./booking-data.js";
import { dateRange, loadAvailability, money, monthLabel, openSeats, slotInfo, startBooking } from "./booking.js";

const params = new URLSearchParams(location.search);
// Hidden and retired countries aren't on sale: back to Tour Packages.
const found = findCountry(params.get("country"));
const country = isOnSale(found) ? found : null;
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
// Tours added in the admin app have typed names and text, so escape everything put in HTML.
const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);

function cardHTML(tour) {
  const seats = openSeats(tour);
  return `
    <li class="package-card tour-card" id="${esc(tour.id)}" data-tour="${esc(tour.id)}">
      <div class="package-photo">
        <img src="${esc(tour.image)}" data-fallback="${esc(country.image)}" alt="${esc(tour.city)}" loading="lazy" />
        <span class="tag tag--hot">${esc(country.region)}</span>
        <span class="tag ${seats ? "tag--open" : "tag--full"}">${seats ? "Available" : "Full"}</span>
        ${country.flag ? `<img class="package-flag${country.flagLeft ? " package-flag--left" : ""}" src="${esc(country.flag)}" alt="" />` : ""}
      </div>
      <div class="package-body">
        <h2>${esc(tour.city)}</h2>
        <p>${esc(tour.blurb)}</p>
      </div>
      <ul class="tour-chips">
        <li>${ICON_CAL}${tour.days} Days / ${tour.nights} Nights</li>
        <li>${ICON_GROUP}${tour.kind}</li>
      </ul>
      <div class="tour-slots">
        <span>Available slots: <b>${seats}</b></span>
        <button type="button" class="tour-book" data-book="${esc(tour.id)}" ${seats ? "" : "disabled"}
          aria-label="${seats ? `Book the ${esc(tour.city)} tour` : `${esc(tour.city)} tour is fully booked`}">${seats ? "Book Now" : "Sold Out"}</button>
      </div>
      <div class="tour-foot">
        <span class="tour-price">${money(tour.price * 100)} / person</span>
        <button type="button" class="tour-itin" data-itinerary="${esc(tour.id)}" aria-label="View the ${esc(tour.city)} itinerary">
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
  monthBtn.focus();
});

/* ---------- month picker (popover under the calendar button) ---------- */
const monthBtn = document.getElementById("month-btn");
const monthPop = document.getElementById("month-pop");
const monthBody = monthPop.querySelector(".month-pop-body");
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const toursInMonth = (ym) => tours.filter((t) => departsIn(t, ym)).length;
const plural = (n) => `${n} tour${n === 1 ? "" : "s"}`;

/** "2026-12" → "2027-01" */
function nextMonth(ym) {
  const [y, m] = ym.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

function pickMonth(ym) {
  monthSelect.value = ym;
  monthSelect.dispatchEvent(new Event("change"));
  monthPop.hidePopover();
  monthBtn.focus();
}

function renderPicker() {
  const options = [...monthSelect.options].map((o) => o.value).filter(Boolean); // bookable months, sorted
  const selected = monthSelect.value;
  monthBody.replaceChildren();

  const any = document.createElement("button");
  any.type = "button";
  any.className = `month-any${selected ? "" : " is-selected"}`;
  any.innerHTML = `<span>Any month</span><small>${plural(tours.length)}</small>`;
  any.addEventListener("click", () => pickMonth(""));
  monthBody.append(any);

  if (!options.length) {
    const p = document.createElement("p");
    p.className = "month-empty";
    p.textContent = "No open dates right now. Contact us and we'll help you plan.";
    monthBody.append(p);
    return;
  }

  // Every month from the first to the last bookable one, grouped by year; months without seats are greyed out.
  const open = new Set(options);
  let section, grid;
  for (let ym = options[0]; ym <= options.at(-1); ym = nextMonth(ym)) {
    const [year, month] = ym.split("-");
    if (!section || section.dataset.year !== year) {
      section = document.createElement("section");
      section.className = "month-year";
      section.dataset.year = year;
      section.innerHTML = `<h3>${year}</h3>`;
      grid = document.createElement("div");
      grid.className = "month-grid";
      section.append(grid);
      monthBody.append(section);
    }
    const count = open.has(ym) ? toursInMonth(ym) : 0;
    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = `month-cell${ym === selected ? " is-selected" : ""}`;
    cell.disabled = count === 0;
    cell.setAttribute("aria-label", `${monthLabel(ym)}: ${count ? plural(count) : "no open dates"}`);
    cell.setAttribute("aria-pressed", String(ym === selected));
    cell.innerHTML = `<span>${SHORT_MONTHS[Number(month) - 1]}</span><small>${count ? plural(count) : "Full"}</small>`;
    cell.addEventListener("click", () => pickMonth(ym));
    grid.append(cell);
  }
}

// Place the popover under the button, kept inside the window.
function placePicker() {
  const r = monthBtn.getBoundingClientRect();
  const w = monthPop.offsetWidth;
  const left = Math.min(Math.max(12, r.left + r.width / 2 - 40), window.innerWidth - w - 12);
  const below = r.bottom + 12;
  const top = below + monthPop.offsetHeight > window.innerHeight - 12 ? Math.max(12, r.top - monthPop.offsetHeight - 12) : below;
  monthPop.style.left = `${left}px`;
  monthPop.style.top = `${top}px`;
}

monthPop.addEventListener("beforetoggle", (e) => {
  if (e.newState === "open") renderPicker();
});
monthPop.addEventListener("toggle", (e) => {
  monthBtn.setAttribute("aria-expanded", String(e.newState === "open"));
  if (e.newState !== "open") return;
  placePicker();
  (monthPop.querySelector(".is-selected") || monthPop.querySelector("button:not(:disabled)"))?.focus();
});
window.addEventListener("resize", () => monthPop.matches(":popover-open") && placePicker());
window.addEventListener("scroll", () => monthPop.matches(":popover-open") && placePicker(), { passive: true });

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
    if (monthPop.matches(":popover-open")) renderPicker();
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
