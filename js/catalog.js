// Loads the destinations added in the admin app (GET /api/catalog) into COUNTRIES and TOURS
// (js/booking-data.js), before any page script that imports this file runs.
// If the server can't be reached, the built-in destinations still show.
import { applyCatalog } from "./booking-data.js";

try {
  const res = await fetch("/api/catalog", { credentials: "same-origin" });
  if (res.ok) applyCatalog(await res.json());
} catch {
  // offline: built-in destinations only
}
