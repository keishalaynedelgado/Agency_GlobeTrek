// Tour Packages: live search over the package cards.
// The built-in countries' cards are in packages.html; countries added in the admin app get
// their cards here, once they have at least one city.
import "./catalog.js";
import { COUNTRIES, findCountry, priceRange, toursIn } from "./booking-data.js";

const grid = document.getElementById("package-grid");
for (const c of Object.values(COUNTRIES)) {
  const tours = toursIn(c.id);
  if (c.builtIn || !tours.length || document.getElementById(c.id)) continue;
  grid.append(addedCard(c, tours));
}

/** A card like the ones in packages.html, for a country added in the admin app. */
function addedCard(c, tours) {
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };
  const li = el("li", "package-card");
  li.id = c.id;
  li.dataset.search = [c.name, ...tours.map((t) => t.city)].join(" ").toLowerCase();

  const photo = el("div", "package-photo");
  const img = el("img");
  img.src = c.image;
  img.alt = c.name;
  img.loading = "lazy";
  photo.append(img);
  if (c.tag) photo.append(el("span", "tag tag--hot", c.tag));
  photo.append(el("span", "tag tag--open", "Available"));

  const body = el("div", "package-body");
  body.append(el("h2", null, c.name), el("p", null, c.blurb || `City tours in ${tours.map((t) => t.city).join(", ")}.`));

  const foot = el("div", "package-foot");
  const link = el("a", "package-link", "Explore Now ");
  link.href = `/destination.html?country=${encodeURIComponent(c.id)}`;
  link.setAttribute("aria-label", `Explore the ${c.name} tours`);
  const arrow = el("span", null, "→");
  arrow.setAttribute("aria-hidden", "true");
  link.append(arrow);
  foot.append(el("span", "package-price"), link);

  li.append(photo, body, foot);
  return li;
}

// Keep each card's price range in step with its city tours (js/booking-data.js).
const usd = (n) => `$${n.toLocaleString("en-US")}`;
for (const card of document.querySelectorAll(".package-card")) {
  if (!findCountry(card.id)) continue;
  const [lo, hi] = priceRange(card.id);
  card.querySelector(".package-price").textContent = lo === hi ? usd(lo) : `${usd(lo)} – ${usd(hi)}`;
}

const input = document.getElementById("package-query");
const cards = [...document.querySelectorAll(".package-card")];
const empty = document.getElementById("package-empty");
const emptyTerm = document.getElementById("package-empty-term");

function filter() {
  const term = input.value.trim().toLowerCase();
  let shown = 0;
  for (const card of cards) {
    const haystack = `${card.querySelector("h2").textContent} ${card.dataset.search || ""}`.toLowerCase();
    const match = !term || haystack.includes(term);
    card.hidden = !match;
    if (match) shown++;
  }
  empty.hidden = shown > 0;
  emptyTerm.textContent = input.value.trim();
}

input.addEventListener("input", filter);

// Support links like /packages.html?q=japan
const q = new URLSearchParams(location.search).get("q");
if (q) {
  input.value = q;
  filter();
}
