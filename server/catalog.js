// Destinations added in the admin app, read from the database (tables in server/db.js).
// Used by this site's API (server/api.js) and by the admin app, which share the database:
// both call refresh(db) before handling a request, so a change made in the admin app shows
// on the next page load without restarting anything.
import { applyCatalog } from "../js/booking-data.js";

/** Where a stored photo is served (GET /api/catalog/image, on this site and in the admin app). */
export const imageUrl = (id) => (id ? `/api/catalog/image?id=${id}` : null);

const hasTables = (db) =>
  db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN ('catalog_countries', 'catalog_tours', 'catalog_slots')").get().n === 3;

/** Every added country and tour, in the shape applyCatalog() takes. */
export function readCatalog(db) {
  if (!hasTables(db)) return { countries: [], tours: [] };
  const slots = new Map();
  for (const s of db.prepare("SELECT tour_id, start, seats FROM catalog_slots ORDER BY start").all()) {
    if (!slots.has(s.tour_id)) slots.set(s.tour_id, []);
    slots.get(s.tour_id).push({ start: s.start, seats: s.seats });
  }
  return {
    countries: db.prepare("SELECT * FROM catalog_countries ORDER BY created_at, id").all().map((c) => ({
      id: c.id,
      name: c.name,
      region: c.region,
      blurb: c.blurb,
      tag: c.tag,
      image: imageUrl(c.image_id),
      visible: Boolean(c.visible),
    })),
    tours: db.prepare("SELECT * FROM catalog_tours ORDER BY created_at, id").all().map((t) => ({
      id: t.id,
      country: t.country_id,
      city: t.city,
      price: t.price,
      nights: t.nights,
      blurb: t.blurb,
      itinerary: t.itinerary ? t.itinerary.split("\n") : [],
      image: imageUrl(t.image_id),
      slots: slots.get(t.id) ?? [],
    })),
  };
}

/** Re-reads the added destinations into COUNTRIES and TOURS (js/booking-data.js). */
export const refresh = (db) => applyCatalog(readCatalog(db));

/** GET /api/catalog/image?id=N: a stored photo. Photos never change (a new one gets a new id). */
export function sendImage(db, req, res) {
  const id = Number(new URL(req.url, "http://localhost").searchParams.get("id"));
  const img = Number.isInteger(id) && hasTables(db) ? db.prepare("SELECT mime, data FROM catalog_images WHERE id = ?").get(id) : null;
  if (!img) {
    res.statusCode = 404;
    return res.end();
  }
  res.setHeader("Content-Type", img.mime);
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(Buffer.from(img.data));
}
