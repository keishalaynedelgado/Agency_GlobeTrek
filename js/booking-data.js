// Countries, city tours, travel dates and booking rules.
// Shared by the browser (js/destination.js, js/booking.js) and the server (server/api.js),
// so prices, seats and deadlines are worked out the same way in both places.
//
// Countries and tours added in the admin app (Destinations) are stored in the database and
// added to COUNTRIES and TOURS at run time by applyCatalog(): the browser loads them from
// /api/catalog (js/catalog.js), the servers read them from the database (server/catalog.js).
//
// Every package on sale is added there. The only ones written here are retired tours that
// existing bookings still refer to (see RETIRED_COUNTRIES below).

export const DOWNPAYMENT_RATE = 0.5; // 50% downpayment
export const BALANCE_DUE_DAYS = 30; // remaining balance is due this many days before departure
export const BOOKING_CUTOFF_DAYS = 7; // online booking closes this many days before departure
export const PASSPORT_VALID_MONTHS = 6; // passport must be valid this long after the trip ends
export const MAX_TRAVELERS = 10;

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/* ---------- dates (ISO "YYYY-MM-DD" strings, handled in UTC) ---------- */
export const todayISO = () => new Date().toISOString().slice(0, 10);

export function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function addMonths(iso, months) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

export function isISODate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/* ---------- countries ---------- */
const FALLBACK_IMAGE = new URL("../assets/images/about-hero.jpg", import.meta.url).href;

// Every country and tour on sale is added in the admin app (Destinations), so COUNTRIES and
// TOURS start with only the retired ones below and applyCatalog() fills in the rest.
//
// Retired: tours that were once written into this file and taken off sale, kept only because
// bookings were made on them (they still show their trip, dates and balance). They're never
// listed or bookable, and their ids stay reserved. Only the departure dates that were booked
// are kept. Images are written as new URL("path", import.meta.url) so Vite bundles them.
const RETIRED_COUNTRIES = {
  china: { id: "china", name: "China", region: "Asia", image: new URL("../assets/images/china.jpg", import.meta.url).href },
  vietnam: { id: "vietnam", name: "Vietnam", region: "Asia", image: new URL("../assets/images/vietnam.jpg", import.meta.url).href },
};

export const COUNTRIES = Object.fromEntries(
  Object.entries(RETIRED_COUNTRIES).map(([id, c]) => [id, { ...c, blurb: "", tag: "", flag: null, visible: false, retired: true }])
);

/* ---------- city tours ---------- */
const RETIRED_TOURS = [
  {
    id: "shanghai", country: "china", city: "Shanghai", price: 1000, nights: 4,
    blurb: "A striking contrast between a futuristic high-rise skyline and historic colonial architecture.",
    slots: [{ start: "2027-04-08", seats: 0 }], // booking GT-HEJYK9
    itinerary: [
      "Arrive in Shanghai, hotel check-in and an evening walk along the Bund.",
      "Yu Garden, the Old City bazaar and the French Concession.",
      "Lujiazui towers and the Shanghai Tower observation deck, then a Huangpu River night cruise.",
      "Day trip to the water town of Zhujiajiao.",
      "Free morning for shopping on Nanjing Road, then airport transfer.",
    ],
  },
  {
    id: "danang-hoian", country: "vietnam", city: "Da Nang & Hoi An", price: 900, nights: 4,
    blurb: "Cross the Golden Bridge held up by giant hands and stroll lantern-lit Hoi An.",
    slots: [{ start: "2027-01-23", seats: 0 }], // booking GT-3364WL
    itinerary: [
      "Arrive in Da Nang and relax on My Khe Beach.",
      "Ba Na Hills and the Golden Bridge.",
      "Marble Mountains, then Hoi An Ancient Town by lantern light.",
      "Cooking class and a basket boat ride in Hoi An.",
      "Free morning, then airport transfer.",
    ],
  },
];

/** A tour as the pages use it. slotList: [{ start, seats }]. */
function buildTour(t, slotList) {
  return {
    ...t,
    days: t.nights + 1,
    kind: "Group Tour",
    image: t.photo || COUNTRIES[t.country]?.image || "",
    slots: [...slotList]
      .sort((a, b) => a.start.localeCompare(b.start))
      .map(({ start, seats }) => ({ id: start, start, end: addDays(start, t.nights), seats: Number(seats) })),
  };
}

export const TOURS = Object.fromEntries(
  RETIRED_TOURS.map(({ slots, ...t }) => [t.id, { ...buildTour(t, slots), retired: true }])
);

/**
 * Adds the countries and tours added in the admin app (from /api/catalog or server/catalog.js)
 * to COUNTRIES and TOURS, replacing any added before. Retired ones are never changed.
 *   catalog: { countries: [{ id, name, region, blurb, tag, image, visible }],
 *              tours: [{ id, country, city, price, nights, blurb, itinerary: [..], image, slots: [{ start, seats }] }] }
 */
export function applyCatalog(catalog) {
  for (const id of Object.keys(COUNTRIES)) if (!COUNTRIES[id].retired) delete COUNTRIES[id];
  for (const id of Object.keys(TOURS)) if (!TOURS[id].retired) delete TOURS[id];
  for (const c of catalog?.countries ?? []) {
    if (COUNTRIES[c.id]) continue;
    COUNTRIES[c.id] = {
      id: c.id, name: c.name, region: c.region || "Asia", blurb: c.blurb || "", tag: c.tag || "",
      image: c.image || FALLBACK_IMAGE, flag: null, visible: c.visible !== false,
    };
  }
  for (const t of catalog?.tours ?? []) {
    if (TOURS[t.id] || !COUNTRIES[t.country]) continue;
    const { slots, image, ...rest } = t;
    TOURS[t.id] = buildTour({ ...rest, photo: image || null }, slots ?? []);
  }
}

/** False for a country hidden in the admin app, or retired (still known, so its existing bookings work). */
export const isOnSale = (country) => Boolean(country) && country.visible !== false && !country.retired;

/** Countries that can be listed: everything except the retired ones (hidden ones included). */
export const listedCountries = () => Object.values(COUNTRIES).filter((c) => !c.retired);

export const toursIn = (countryId) => Object.values(TOURS).filter((t) => t.country === countryId);

export const findTour = (id) => (Object.hasOwn(TOURS, id) ? TOURS[id] : null);
export const findCountry = (id) => (Object.hasOwn(COUNTRIES, id) ? COUNTRIES[id] : null);
export const findSlot = (tour, slotId) => tour?.slots.find((s) => s.id === slotId) || null;

/** Lowest and highest price per person in a country ([0, 0] when it has no tours yet). */
export function priceRange(countryId) {
  const prices = toursIn(countryId).map((t) => t.price);
  return prices.length ? [Math.min(...prices), Math.max(...prices)] : [0, 0];
}

/* ---------- rules ---------- */
export const bookingClosed = (slot, today) => slot.start <= addDays(today, BOOKING_CUTOFF_DAYS);

export const balanceDueDate = (slot) => addDays(slot.start, -BALANCE_DUE_DAYS);

// A downpayment only makes sense while the balance due date is still ahead.
export const canPayDown = (slot, today) => balanceDueDate(slot) > today;

/** Amounts in cents for `travelers` people on `tour`, paying "down" (50%) or "full". */
export function quote(tour, slot, travelers, option) {
  const totalCents = tour.price * 100 * travelers;
  const dueNowCents = option === "down" ? Math.round(totalCents * DOWNPAYMENT_RATE) : totalCents;
  return { totalCents, dueNowCents, remainingCents: totalCents - dueNowCents, balanceDue: balanceDueDate(slot) };
}

export const GENDERS = { female: "Female", male: "Male", unspecified: "X / Unspecified" };

/** Checks the lead traveler's details. Returns { field: message } (empty when valid). */
export function validateTraveler(t, slot, today) {
  const errors = {};
  const s = (v) => (typeof v === "string" ? v.trim() : "");

  const fullName = s(t.fullName);
  if (fullName.length < 2) errors.fullName = "Enter your full name as shown on your passport.";
  else if (fullName.length > 100) errors.fullName = "Name is too long.";

  const email = s(t.email);
  if (!EMAIL_RE.test(email) || email.length > 254) errors.email = "Enter a valid email address.";

  const phoneDigits = s(t.phone).replace(/[\s()+.-]/g, "");
  if (!/^\d{7,15}$/.test(phoneDigits)) errors.phone = "Enter a valid contact number.";

  const birthDate = s(t.birthDate);
  if (!isISODate(birthDate) || birthDate < "1900-01-01" || birthDate >= today) {
    errors.birthDate = "Enter your date of birth.";
  } else if (slot && addMonths(birthDate, 18 * 12) > slot.start) {
    errors.birthDate = "The lead traveler must be 18 or older on the departure date.";
  }

  const nationality = s(t.nationality);
  if (!nationality) errors.nationality = "Enter your nationality.";
  else if (nationality.length > 60) errors.nationality = "Nationality is too long.";

  if (!Object.hasOwn(GENDERS, s(t.gender))) errors.gender = "Select an option.";

  const passportNo = s(t.passportNo).toUpperCase();
  if (!/^[A-Z0-9]{6,12}$/.test(passportNo)) errors.passportNo = "Enter a valid passport number (6–12 letters or digits).";

  const passportExpiry = s(t.passportExpiry);
  if (!isISODate(passportExpiry)) {
    errors.passportExpiry = "Enter your passport's expiry date.";
  } else if (slot) {
    const needed = addMonths(slot.end, PASSPORT_VALID_MONTHS);
    if (passportExpiry < needed) {
      errors.passportExpiry = `Your passport must be valid for at least ${PASSPORT_VALID_MONTHS} months after your trip ends.`;
    }
  }

  // A photo of the passport's photo page, as a data URL (resized in the browser; the server checks the file).
  if (typeof t.passportPhoto !== "string" || !/^data:image\/(jpeg|png|webp);base64,/.test(t.passportPhoto)) {
    errors.passportPhoto = "Upload a photo of your passport's photo page.";
  }

  return errors;
}
