// Money and date formatting shared by the booking popup, the country page and the balance page.
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
/** $1,000 (drops .00) */
export const money = (cents) => usd.format(cents / 100).replace(/\.00$/, "");
/** $1,000.00 */
export const moneyExact = (cents) => usd.format(cents / 100);

const utc = (iso) => new Date(`${iso}T00:00:00Z`);
const fmt = (iso, opts) => utc(iso).toLocaleDateString("en-US", { timeZone: "UTC", ...opts });
export const longDate = (iso) => fmt(iso, { month: "long", day: "numeric", year: "numeric" });
export const shortDate = (iso) => fmt(iso, { month: "short", day: "numeric", year: "numeric" });
export const monthLabel = (ym) => fmt(`${ym}-01`, { month: "long", year: "numeric" });

/** "Mar 4 – 8, 2027", "Mar 28 – Apr 2, 2027", "Dec 30, 2026 – Jan 3, 2027" */
export function dateRange(a, b) {
  const A = utc(a);
  const B = utc(b);
  const short = { month: "short", day: "numeric" };
  if (A.getUTCFullYear() !== B.getUTCFullYear()) {
    return `${fmt(a, { ...short, year: "numeric" })} – ${fmt(b, { ...short, year: "numeric" })}`;
  }
  const end = A.getUTCMonth() === B.getUTCMonth() ? B.getUTCDate() : fmt(b, short);
  return `${fmt(a, short)} – ${end}, ${B.getUTCFullYear()}`;
}

/** Whole days from one ISO date to another (negative when `to` is earlier). */
export const daysBetween = (from, to) => Math.round((utc(to) - utc(from)) / 86_400_000);

export const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
