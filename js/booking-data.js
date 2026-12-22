// Countries, city tours, travel dates and booking rules.
// Shared by the browser (js/destination.js, js/booking.js) and the server (server/api.js),
// so prices, seats and deadlines are worked out the same way in both places.
//
// Countries and tours added in the admin app (Destinations) are stored in the database and
// added to COUNTRIES and TOURS at run time by applyCatalog(): the browser loads them from
// /api/catalog (js/catalog.js), the servers read them from the database (server/catalog.js).
//
// To change a built-in tour, edit TOUR_LIST below:
//   price    – per person, in USD
//   dates    – "YYYY-MM-DD:seats" for each departure (seats offered online; 0 = sold out)
//   photo    – optional city photo: put it in public/images/tours/ and set e.g. photo: "/images/tours/shanghai.jpg"
//              (without one, the card uses the country photo)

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

// Images are written as new URL("path", import.meta.url) so Vite bundles them into the build.
const BUILTIN_COUNTRIES = {
  china: {
    id: "china", name: "China", region: "Asia", flagLeft: true,
    image: new URL("../assets/images/china.jpg", import.meta.url).href,
    flag: new URL("../assets/flags/china.svg", import.meta.url).href,
  },
  malaysia: {
    id: "malaysia", name: "Malaysia", region: "Asia", flagLeft: true,
    image: new URL("../assets/images/malaysia.jpg", import.meta.url).href,
    flag: new URL("../assets/flags/malaysia.svg", import.meta.url).href,
  },
  korea: {
    id: "korea", name: "Korea", region: "Asia",
    image: new URL("../assets/images/korea.jpg", import.meta.url).href,
    flag: new URL("../assets/flags/korea.svg", import.meta.url).href,
  },
  japan: {
    id: "japan", name: "Japan", region: "Asia",
    image: new URL("../assets/images/japan.jpg", import.meta.url).href,
    flag: new URL("../assets/flags/japan.svg", import.meta.url).href,
  },
  singapore: {
    id: "singapore", name: "Singapore", region: "Asia", flagLeft: true,
    image: new URL("../assets/images/singapore.jpg", import.meta.url).href,
    flag: new URL("../assets/flags/singapore.svg", import.meta.url).href,
  },
  vietnam: {
    id: "vietnam", name: "Vietnam", region: "Asia",
    image: new URL("../assets/images/vietnam.jpg", import.meta.url).href,
    flag: new URL("../assets/flags/vietnam.svg", import.meta.url).href,
  },
};

export const COUNTRIES = Object.fromEntries(
  Object.entries(BUILTIN_COUNTRIES).map(([id, c]) => [id, { ...c, builtIn: true }])
);

/* ---------- city tours ---------- */
const TOUR_LIST = [
  // China
  {
    id: "shanghai", country: "china", city: "Shanghai", price: 1000, nights: 4,
    blurb: "A striking contrast between a futuristic high-rise skyline and historic colonial architecture.",
    dates: "2026-12-28:4 2027-01-14:12 2027-02-04:0 2027-03-04:9 2027-04-08:14",
    itinerary: [
      "Arrive in Shanghai, hotel check-in and an evening walk along the Bund.",
      "Yu Garden, the Old City bazaar and the French Concession.",
      "Lujiazui towers and the Shanghai Tower observation deck, then a Huangpu River night cruise.",
      "Day trip to the water town of Zhujiajiao.",
      "Free morning for shopping on Nanjing Road, then airport transfer.",
    ],
  },
  {
    id: "beijing", country: "china", city: "Beijing", price: 1350, nights: 4,
    blurb: "The capital of China: imperial palaces, ancient hutongs and the Great Wall.",
    dates: "2027-01-21:0 2027-03-11:0 2027-04-15:0",
    itinerary: [
      "Arrive in Beijing and settle in, with a welcome dinner of Peking duck.",
      "Tiananmen Square and the Forbidden City.",
      "Full day at the Mutianyu section of the Great Wall.",
      "Temple of Heaven, then a rickshaw ride through the hutongs.",
      "Summer Palace in the morning, then airport transfer.",
    ],
  },
  {
    id: "chongqing", country: "china", city: "Chongqing", price: 1100, nights: 4,
    blurb: "Dizzying multi-level architecture, light rail trains rushing through buildings, fiery hotpot and neon-lit nights along the Yangtze.",
    dates: "2027-01-07:10 2027-02-18:6 2027-03-18:2 2027-04-22:14",
    itinerary: [
      "Arrive in Chongqing and see the lights of Hongyadong at night.",
      "Liziba station, where the monorail runs through a building, and the Yangtze River cable car.",
      "Day trip to the Wulong Karst and its natural stone bridges.",
      "Ciqikou ancient town and a Chongqing hotpot dinner.",
      "Free morning, then airport transfer.",
    ],
  },

  // Malaysia
  {
    id: "kuala-lumpur", country: "malaysia", city: "Kuala Lumpur", price: 1500, nights: 3,
    blurb: "The Petronas Twin Towers, the colourful Batu Caves and street food in every corner.",
    dates: "2026-12-26:3 2027-01-21:12 2027-02-18:0 2027-03-11:8 2027-04-22:14",
    itinerary: [
      "Arrive in Kuala Lumpur and visit the Petronas Twin Towers skybridge.",
      "The Batu Caves, then Merdeka Square and Central Market.",
      "Day trip to the historic city of Malacca.",
      "Free morning at Bukit Bintang, then airport transfer.",
    ],
  },
  {
    id: "langkawi", country: "malaysia", city: "Langkawi", price: 1650, nights: 3,
    blurb: "Island beaches, the Sky Bridge above the rainforest and mangrove boat tours.",
    dates: "2027-01-28:10 2027-03-04:6 2027-04-01:10",
    itinerary: [
      "Fly to Langkawi and relax on Cenang Beach at sunset.",
      "Langkawi Cable Car and the Sky Bridge.",
      "Mangrove boat tour and island hopping.",
      "Free morning, then airport transfer.",
    ],
  },
  {
    id: "penang", country: "malaysia", city: "Penang", price: 1550, nights: 3,
    blurb: "George Town's street art, heritage shophouses and the best hawker food in Malaysia.",
    dates: "2027-02-04:12 2027-03-18:4 2027-05-06:12",
    itinerary: [
      "Arrive in Penang and walk George Town's street art trail.",
      "Kek Lok Si Temple and the funicular up Penang Hill.",
      "Clan jetties, Peranakan Mansion and a hawker food tour.",
      "Free morning, then airport transfer.",
    ],
  },

  // Korea
  {
    id: "seoul", country: "korea", city: "Seoul", price: 1200, nights: 4,
    blurb: "Royal palaces, cherry blossom season and the buzzing streets of Myeongdong.",
    dates: "2027-01-07:12 2027-02-11:6 2027-03-25:0 2027-04-01:3 2027-05-06:14",
    itinerary: [
      "Arrive in Seoul and explore Myeongdong's street food.",
      "Gyeongbokgung Palace in hanbok, then Bukchon Hanok Village.",
      "Day trip to Nami Island.",
      "N Seoul Tower, Insadong and a K-pop dance class.",
      "Free morning, then airport transfer.",
    ],
  },
  {
    id: "busan", country: "korea", city: "Busan", price: 1100, nights: 4,
    blurb: "Beaches, seaside temples and the rainbow houses of Gamcheon Culture Village.",
    dates: "2027-01-14:10 2027-03-11:8 2027-04-15:10",
    itinerary: [
      "Arrive in Busan and stroll Haeundae Beach.",
      "Haedong Yonggungsa, the temple by the sea.",
      "Gamcheon Culture Village and Jagalchi Fish Market.",
      "Sky Capsule ride along the coast and Gwangalli Bridge at night.",
      "Free morning, then airport transfer.",
    ],
  },
  {
    id: "jeju", country: "korea", city: "Jeju Island", price: 1300, nights: 3,
    blurb: "Volcanic peaks, waterfalls and tangerine farms on Korea's island escape.",
    dates: "2027-02-25:8 2027-04-08:4 2027-05-20:12",
    itinerary: [
      "Fly to Jeju and watch the sunset at Hyeopjae Beach.",
      "Sunrise hike up Seongsan Ilchulbong and a visit to the haenyeo divers.",
      "Cheonjiyeon Waterfall and tangerine picking.",
      "Free morning, then airport transfer.",
    ],
  },

  // Japan
  {
    id: "tokyo", country: "japan", city: "Tokyo", price: 1800, nights: 5,
    blurb: "Neon nights in Shinjuku, Shibuya Crossing and a day trip to see Mt. Fuji.",
    dates: "2027-01-10:10 2027-02-14:8 2027-03-28:0 2027-04-11:4 2027-05-09:12",
    itinerary: [
      "Arrive in Tokyo and see Shinjuku at night.",
      "Senso-ji Temple in Asakusa and Tokyo Skytree.",
      "Day trip to Mt. Fuji and Lake Kawaguchi.",
      "Meiji Shrine, Harajuku and Shibuya Crossing.",
      "teamLab Planets and Odaiba.",
      "Free morning, then airport transfer.",
    ],
  },
  {
    id: "kyoto-osaka", country: "japan", city: "Kyoto & Osaka", price: 1700, nights: 5,
    blurb: "Thousands of torii gates, bamboo forests and Osaka's street food.",
    dates: "2027-01-24:12 2027-03-21:6 2027-04-04:2 2027-05-23:12",
    itinerary: [
      "Arrive in Osaka and eat your way through Dotonbori.",
      "Osaka Castle, then the train to Kyoto.",
      "Fushimi Inari's torii gates and Kiyomizu-dera.",
      "Arashiyama Bamboo Grove and the Golden Pavilion.",
      "Day trip to Nara's deer park and Todai-ji.",
      "Free morning, then airport transfer.",
    ],
  },
  {
    id: "hokkaido", country: "japan", city: "Hokkaido", price: 2000, nights: 5,
    blurb: "Snow festivals, hot springs and fresh seafood in Japan's far north.",
    dates: "2027-01-31:8 2027-02-07:0 2027-06-20:12",
    itinerary: [
      "Arrive in Sapporo and visit Odori Park.",
      "Otaru Canal and its glassworks.",
      "Noboribetsu Hell Valley and an onsen stay.",
      "Lake Toya and Mt. Usu.",
      "Sapporo Beer Museum and Nijo Market.",
      "Free morning, then airport transfer.",
    ],
  },

  // Singapore
  {
    id: "marina-bay", country: "singapore", city: "Marina Bay", price: 1200, nights: 3,
    blurb: "The Merlion, Marina Bay Sands and the Supertrees of Gardens by the Bay.",
    dates: "2026-12-30:2 2027-01-16:12 2027-02-20:9 2027-04-17:11",
    itinerary: [
      "Arrive in Singapore and see the Spectra light show at Marina Bay.",
      "Gardens by the Bay, Cloud Forest and the Supertree Grove.",
      "Merlion Park, a river cruise and Clarke Quay at night.",
      "Free morning, then airport transfer.",
    ],
  },
  {
    id: "sentosa", country: "singapore", city: "Sentosa Island", price: 1400, nights: 3,
    blurb: "Family fun on Sentosa: theme parks, an aquarium and island beaches.",
    dates: "2027-01-23:10 2027-03-20:0 2027-05-15:14",
    itinerary: [
      "Arrive and take the cable car to Sentosa.",
      "Full day at Universal Studios Singapore.",
      "S.E.A. Aquarium and Siloso Beach.",
      "Free morning, then airport transfer.",
    ],
  },
  {
    id: "heritage-singapore", country: "singapore", city: "Chinatown & Little India", price: 1300, nights: 3,
    blurb: "Temples, hawker centres and heritage streets in Singapore's oldest districts.",
    dates: "2027-02-13:8 2027-04-03:10",
    itinerary: [
      "Arrive and dine at Lau Pa Sat hawker centre.",
      "Chinatown Heritage Centre and the Buddha Tooth Relic Temple.",
      "Little India, Kampong Glam and the Sultan Mosque.",
      "Free morning, then airport transfer.",
    ],
  },

  // Vietnam
  {
    id: "hanoi-halong", country: "vietnam", city: "Hanoi & Ha Long Bay", price: 950, nights: 4,
    blurb: "Hanoi's Old Quarter and an overnight cruise among Ha Long Bay's limestone islands.",
    dates: "2027-01-09:14 2027-02-06:0 2027-03-06:10 2027-04-24:12",
    itinerary: [
      "Arrive in Hanoi and walk the Old Quarter.",
      "Hoan Kiem Lake, the Temple of Literature and a water puppet show.",
      "Board an overnight cruise in Ha Long Bay.",
      "Kayaking and caves in the bay, then back to Hanoi.",
      "Free morning, then airport transfer.",
    ],
  },
  {
    id: "danang-hoian", country: "vietnam", city: "Da Nang & Hoi An", price: 900, nights: 4,
    blurb: "Cross the Golden Bridge held up by giant hands and stroll lantern-lit Hoi An.",
    dates: "2027-01-23:12 2027-03-27:6 2027-05-22:14",
    itinerary: [
      "Arrive in Da Nang and relax on My Khe Beach.",
      "Ba Na Hills and the Golden Bridge.",
      "Marble Mountains, then Hoi An Ancient Town by lantern light.",
      "Cooking class and a basket boat ride in Hoi An.",
      "Free morning, then airport transfer.",
    ],
  },
  {
    id: "ho-chi-minh", country: "vietnam", city: "Ho Chi Minh City", price: 800, nights: 3,
    blurb: "Saigon's buzzing streets, the Cu Chi Tunnels and the Mekong Delta.",
    dates: "2027-02-20:10 2027-04-10:8",
    itinerary: [
      "Arrive in Ho Chi Minh City and visit Ben Thanh Market.",
      "Cu Chi Tunnels and the War Remnants Museum.",
      "Day trip to the Mekong Delta by boat.",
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
  TOUR_LIST.map((t) => [
    t.id,
    {
      ...buildTour(
        t,
        t.dates.split(/\s+/).map((entry) => {
          const [start, seats] = entry.split(":");
          return { start, seats };
        })
      ),
      builtIn: true,
    },
  ])
);

/**
 * Adds the countries and tours added in the admin app (from /api/catalog or server/catalog.js)
 * to COUNTRIES and TOURS, replacing any added before. Built-in ones are never changed.
 *   catalog: { countries: [{ id, name, region, blurb, tag, image, visible }],
 *              tours: [{ id, country, city, price, nights, blurb, itinerary: [..], image, slots: [{ start, seats }] }] }
 */
export function applyCatalog(catalog) {
  for (const id of Object.keys(COUNTRIES)) if (!COUNTRIES[id].builtIn) delete COUNTRIES[id];
  for (const id of Object.keys(TOURS)) if (!TOURS[id].builtIn) delete TOURS[id];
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

/** False for a country hidden in the admin app (still known, so its existing bookings work). */
export const isOnSale = (country) => Boolean(country) && country.visible !== false;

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

  return errors;
}
