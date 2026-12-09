// Tour Packages: live search over the package cards.
import { findCountry, priceRange } from "./booking-data.js";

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
