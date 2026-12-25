// Tour Packages: a card for each country added in the admin app (Destinations) that has at
// least one city tour, with its price range, plus live search over the cards.
import "./catalog.js";
import { bookingClosed, isOnSale, listedCountries, priceRange, todayISO, toursIn } from "./booking-data.js";

const today = todayISO();
const grid = document.getElementById("package-grid");
const none = document.getElementById("package-none");
const usd = (n) => `$${n.toLocaleString("en-US")}`;

const countries = listedCountries().filter((c) => isOnSale(c) && toursIn(c.id).length);
grid.replaceChildren(...countries.map((c) => card(c, toursIn(c.id))));
none.hidden = countries.length > 0;

function card(c, tours) {
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };
  const li = el("li", "package-card");
  li.id = c.id;
  li.dataset.search = [c.name, c.region, ...tours.map((t) => t.city)].join(" ").toLowerCase();

  const photo = el("div", "package-photo");
  const img = el("img");
  img.src = c.image;
  img.alt = c.name;
  img.loading = "lazy";
  img.addEventListener("error", () => img.remove()); // the photo box keeps its colour
  photo.append(img);
  if (c.tag) photo.append(el("span", "tag tag--hot", c.tag));
  const open = tours.some((t) => t.slots.some((s) => s.seats > 0 && !bookingClosed(s, today)));
  photo.append(open ? el("span", "tag tag--open", "Available") : el("span", "tag tag--closed", "No open dates"));

  const body = el("div", "package-body");
  if (c.region) body.append(el("span", "package-region", c.region));
  body.append(el("h2", null, c.name));
  if (c.blurb) body.append(el("p", "package-blurb", c.blurb));

  const cities = tours.map((t) => t.city);
  const nights = tours.map((t) => t.nights);
  const [n1, n2] = [Math.min(...nights), Math.max(...nights)];
  const meta = el("ul", "package-meta");
  meta.append(
    el("li", null, cities.length === 1 ? cities[0] : `${cities.length} cities`),
    el("li", null, `${n1 === n2 ? n1 : `${n1}–${n2}`} ${n2 === 1 ? "night" : "nights"}`)
  );
  meta.firstChild.title = cities.join(", ");
  body.append(meta);

  const [lo, hi] = priceRange(c.id);
  const foot = el("div", "package-foot");
  const price = el("p", "package-price");
  price.append(el("small", null, lo === hi ? "Price" : "From"), el("strong", null, usd(lo)), el("small", null, "per person"));
  const link = el("a", "package-link", "Explore ");
  link.href = `/destination.html?country=${encodeURIComponent(c.id)}`;
  link.setAttribute("aria-label", `Explore the ${c.name} tours`);
  const arrow = el("span", null, "→");
  arrow.setAttribute("aria-hidden", "true");
  link.append(arrow);
  foot.append(price, link);

  li.append(photo, body, foot);
  return li;
}

/* ---------- search ---------- */
const input = document.getElementById("package-query");
const cards = [...grid.querySelectorAll(".package-card")];
const empty = document.getElementById("package-empty");
const emptyTerm = document.getElementById("package-empty-term");

function filter() {
  const term = input.value.trim().toLowerCase();
  let shown = 0;
  for (const c of cards) {
    const haystack = `${c.querySelector("h2").textContent} ${c.dataset.search || ""}`.toLowerCase();
    const match = !term || haystack.includes(term);
    c.hidden = !match;
    if (match) shown++;
  }
  empty.hidden = shown > 0 || !cards.length;
  emptyTerm.textContent = input.value.trim();
}

input.addEventListener("input", filter);

// Support links like /packages.html?q=japan
const q = new URLSearchParams(location.search).get("q");
if (q) {
  input.value = q;
  filter();
}

// Support links like /packages.html#japan (the cards arrive after the page)
if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
