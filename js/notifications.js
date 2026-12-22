// Notification bell, on every page that loads this script.
// Shows the logged-in customer:
//   • balance reminders: how much is still owed on each booking and when it's due, payments
//     being confirmed, and payments the agency rejected (with its reason and a Pay again link)
//   • messages from the agency: emails sent, chat replies and booking notices
// The red bubble counts unpaid balances + unread messages. Opening the panel marks messages read.
//
// The home page has the bell in its HTML (floating top right). On other pages it's added
// to the header bar, just before the Log In / Sign Up buttons.
import { currentUser } from "./session.js";

const BELL_HTML = `
  <button class="notify-btn" type="button" aria-label="Notifications" title="Notifications" aria-expanded="false" aria-controls="notify-panel" popovertarget="notify-panel">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
    <span class="notify-count" hidden></span>
  </button>
  <div class="notify-panel" id="notify-panel" role="region" aria-label="Notifications" popover>
    <div class="notify-head"><h2>Notifications</h2></div>
    <div class="notify-body" aria-live="polite"></div>
  </div>`;

function findOrAddBell() {
  let bell = document.querySelector(".notify"); // home page placeholder
  if (!bell) {
    const actions = document.querySelector(".site-header .nav-actions");
    if (!actions) return null;
    bell = document.createElement("div");
    bell.className = "notify";
    actions.prepend(bell);
  }
  bell.innerHTML = BELL_HTML; // static markup from this file only
  return bell;
}

const root = findOrAddBell();
const button = root?.querySelector(".notify-btn");
const panel = root?.querySelector(".notify-panel");
const body = root?.querySelector(".notify-body");
const countEl = root?.querySelector(".notify-count");

const REFRESH_MS = 60_000;

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const money = (cents) => usd.format(cents / 100);
const date = (iso) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

function timeAgo(iso) {
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hr${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

const ICONS = {
  balance:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  email:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="1.5"/><path d="m3 6 9 7 9-7"/></svg>',
  chat:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z"/></svg>',
  system:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg>',
};

/** Builds an element; `text` is always set with textContent, so server data is never parsed as HTML. */
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function item(kind, iconKey, title, unread) {
  const li = el("li", `notify-item notify-item--${kind}${unread ? " is-unread" : ""}`);
  const icon = el("span", "notify-icon");
  icon.innerHTML = ICONS[iconKey]; // static markup from this file only
  icon.setAttribute("aria-hidden", "true");
  const content = el("div");
  content.append(el("h3", null, title));
  li.append(icon, content);
  return { li, content };
}

// A payment the customer made that the agency hasn't confirmed yet: nothing to do, so no Pay button.
function pendingItem(r) {
  const { li, content } = item("balance", "balance", `Payment being confirmed: ${money(r.pendingCents)}`);
  const p = el("p");
  const after = r.remainingCents - r.pendingCents;
  p.append(
    `${r.tour} · ${r.travelers} traveler${r.travelers === 1 ? "" : "s"}. We received your payment and will take it off your balance once our team confirms it.`
  );
  if (after > 0) {
    p.append(" ");
    p.append(el("span", "notify-due", `${money(after)} will then be left, due ${date(r.balanceDue)}.`));
  }
  content.append(p);
  content.append(el("span", "notify-meta", `Ref ${r.reference} · departs ${date(r.departure)}`));
  return li;
}

// The agency couldn't confirm the customer's last payment: show why, and let them pay again.
function rejectedItem(r) {
  const { li, content } = item("overdue", "balance", `Payment not confirmed: ${money(r.rejection.amountCents)}`);
  li.classList.add("notify-item--balance");
  const p = el("p");
  p.append(`${r.tour} · ${r.travelers} traveler${r.travelers === 1 ? "" : "s"}. We couldn't confirm your payment. `);
  if (r.rejection.note) p.append(el("span", "notify-due", `“${r.rejection.note}”`), " ");
  p.append(r.status === "payment_pending" ? "Your booking is still held: please pay again to keep it." : "Please pay again.");
  content.append(p);
  content.append(el("span", "notify-meta", `Ref ${r.reference} · departs ${date(r.departure)}`));
  const pay = el("a", "notify-pay", `Pay ${money(r.next.amountCents)} again`);
  pay.href = `/pay.html?ref=${encodeURIComponent(r.reference)}`;
  content.append(pay);
  return li;
}

function reminderItem(r) {
  if (r.pendingCents > 0) return pendingItem(r);
  if (r.rejection) return rejectedItem(r);
  const { li, content } = item(r.overdue ? "overdue" : "balance", "balance", `Balance left: ${money(r.remainingCents)}`);
  if (r.overdue) li.classList.add("notify-item--balance");

  const p = el("p");
  p.append(`${r.tour} · ${r.travelers} traveler${r.travelers === 1 ? "" : "s"}. Paid ${money(r.paidCents)} of `);
  p.append(el("span", "notify-amount", money(r.totalCents)), ". ");
  const due =
    r.daysLeft < 0
      ? `Overdue since ${date(r.balanceDue)}.`
      : r.daysLeft === 0
        ? "Due today."
        : `Due ${date(r.balanceDue)} (${r.daysLeft} day${r.daysLeft === 1 ? "" : "s"} left).`;
  p.append(el("span", "notify-due", due));
  content.append(p);

  content.append(el("span", "notify-meta", `Ref ${r.reference} · departs ${date(r.departure)}`));

  const pay = el("a", "notify-pay", `Pay ${money(r.next.amountCents)} now`);
  pay.href = `/pay.html?ref=${encodeURIComponent(r.reference)}`;
  content.append(pay);
  return li;
}

function messageItem(m) {
  const { li, content } = item("message", ICONS[m.channel] ? m.channel : "email", m.subject, !m.read);
  content.append(el("p", null, m.body));
  const via = m.channel === "chat" ? "Chat" : m.channel === "email" ? "Email" : "Notice";
  content.append(el("span", "notify-meta", `${via} from ${m.sender} · ${timeAgo(m.sentAt)}`));
  return li;
}

function section(title, items) {
  const frag = document.createDocumentFragment();
  frag.append(el("h3", "notify-section", title));
  const ul = el("ul", "notify-list");
  ul.append(...items);
  frag.append(ul);
  return frag;
}

function setCount(n) {
  if (!countEl) return;
  countEl.hidden = n === 0;
  countEl.textContent = n > 9 ? "9+" : String(n);
  button.setAttribute("aria-label", n ? `Notifications, ${n} new` : "Notifications");
  button.classList.toggle("has-new", n > 0);
}

let data = null; // last /api/notifications response, or null when logged out
let loggedIn = false;

function render() {
  body.replaceChildren();
  if (!loggedIn) {
    const p = el("p", "notify-empty", "");
    const a = el("a", null, "Log in");
    a.href = "/login.html";
    p.append(a, " to see your balance reminders and messages from GlobeTrek.");
    body.append(p);
    return;
  }
  if (!data) {
    body.append(el("p", "notify-empty", "Loading…"));
    return;
  }
  if (!data.reminders.length && !data.messages.length) {
    body.append(el("p", "notify-empty", "You're all caught up. Balance reminders and messages from our agents will show up here."));
    return;
  }
  if (data.reminders.length) body.append(section("Payment reminders", data.reminders.map(reminderItem)));
  if (data.messages.length) body.append(section("Messages", data.messages.map(messageItem)));
}

async function load() {
  try {
    const r = await fetch("/api/notifications", { credentials: "same-origin" });
    if (r.status === 401) {
      loggedIn = false;
      data = null;
    } else if (r.ok) {
      data = await r.json();
    } else return;
  } catch {
    return; // offline: keep what we have
  }
  setCount(data ? data.unread : 0);
  if (isOpen()) {
    render();
    place();
  }
}

async function markRead() {
  if (!data || !data.messages.some((m) => !m.read)) return;
  await fetch("/api/notifications/read", { method: "POST", credentials: "same-origin" }).catch(() => {});
  // Keep the highlight while the panel stays open; just drop them from the count.
  const unreadMessages = data.messages.filter((m) => !m.read).length;
  data.messages.forEach((m) => (m.read = true));
  data.unread -= unreadMessages;
  setCount(data.unread);
}

// The panel is a popover: the browser opens/closes it from the bell (popovertarget),
// and closes it on Esc or a click elsewhere. It sits in the top layer, so no page section clips it.
const isOpen = () => panel.matches(":popover-open");

// Right edge lined up with the bell, just below it, kept inside the window.
function place() {
  const r = button.getBoundingClientRect();
  const w = panel.offsetWidth;
  panel.style.left = `${Math.max(12, Math.min(r.right - w, window.innerWidth - w - 12))}px`;
  panel.style.top = `${r.bottom + 14}px`;
}

if (root && button && panel && body) {
  panel.addEventListener("beforetoggle", (e) => {
    if (e.newState === "open") render();
  });
  panel.addEventListener("toggle", (e) => {
    const open = e.newState === "open";
    button.setAttribute("aria-expanded", String(open));
    if (!open) return;
    place();
    markRead();
  });
  window.addEventListener("resize", () => isOpen() && place());
  window.addEventListener("scroll", () => isOpen() && place(), { passive: true });

  currentUser().then((user) => {
    loggedIn = Boolean(user);
    if (!loggedIn) return setCount(0);
    load();
    setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, REFRESH_MS);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") load();
    });
  });
}
