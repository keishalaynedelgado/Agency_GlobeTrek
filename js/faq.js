// FAQ page (faq.html): draws the topics and questions from GET /api/faq.
// They're edited on the admin app's FAQ page (Travel_agency_admin).
const list = document.getElementById("faq-list");

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/** Plain-text answer → paragraphs. A blank line starts a new paragraph; a single line break stays. */
function answerBody(text) {
  const box = el("div", "faq-answer");
  for (const para of text.split(/\n\s*\n/)) {
    if (!para.trim()) continue;
    const p = el("p");
    para.trim().split("\n").forEach((line, i) => {
      if (i) p.append(document.createElement("br"));
      p.append(line);
    });
    box.append(p);
  }
  return box;
}

function question(item) {
  const details = el("details", "faq-item");
  details.name = "faq"; // opening one closes the others
  details.id = `q-${item.id}`;
  const summary = el("summary", null, item.question);
  const chev = el("span", "chev");
  chev.setAttribute("aria-hidden", "true");
  summary.append(chev);
  details.append(summary, answerBody(item.answer));
  return details;
}

function showStatus(text, withContact) {
  const p = el("p", "faq-status", text);
  if (withContact) {
    const a = el("a", null, "contact us");
    a.href = "/contacts.html";
    p.append(" Please try again later, or ", a, ".");
  }
  list.replaceChildren(p);
}

/** The questions arrive after the page, so jump to faq.html#topic (or #q-12) by hand. */
function goToHash() {
  const id = decodeURIComponent(location.hash.slice(1));
  const target = id && document.getElementById(id);
  if (!target) return;
  if (target.matches("details")) target.open = true;
  target.scrollIntoView();
}

async function load() {
  try {
    const res = await fetch("/api/faq");
    if (!res.ok) throw new Error(String(res.status));
    const { topics } = await res.json();
    if (!topics.length) return showStatus("There are no questions here yet.", true);
    list.replaceChildren(
      ...topics.map((t) => {
        const section = el("section", "faq-group");
        section.id = t.id;
        section.append(el("h2", null, t.name), ...t.items.map(question));
        return section;
      })
    );
    goToHash();
  } catch {
    showStatus("We couldn't load the questions.", true);
  } finally {
    list.removeAttribute("aria-busy");
  }
}

window.addEventListener("hashchange", goToHash);
load();
