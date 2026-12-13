// Notification bell (home page, top right).
// Shows the logged-in customer:
//   • balance reminders: how much is still owed on each booking and when it's due
//   • messages from the agency: emails sent, chat replies and booking notices
// The red bubble counts unpaid balances + unread messages. Opening the panel marks messages read.
import { currentUser } from "./session.js";

const root = document.querySelector(".notify");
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

function reminderItem(r) {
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

  const pay = el("a", "notify-pay", `Pay ${money(r.remainingCents)} now`);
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
  if (!panel.hidden) render();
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

function open() {
  panel.hidden = false;
  button.setAttribute("aria-expanded", "true");
  render();
  markRead();
}

function close() {
  if (panel.hidden) return;
  panel.hidden = true;
  button.setAttribute("aria-expanded", "false");
}

if (root && button && panel && body) {
  button.addEventListener("click", () => (panel.hidden ? open() : close()));
  document.addEventListener("click", (e) => {
    if (!root.contains(e.target)) close();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !panel.hidden) {
      close();
      button.focus();
    }
  });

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
