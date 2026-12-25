// Footer "FAQ" column: one link per FAQ topic the admin app has published (FAQ page), so a
// topic the admin renames or deletes changes here too. The links written in the page stay
// if the topics can't be loaded.
const box = document.querySelector(".site-footer .faq-links");

if (box) {
  try {
    const res = await fetch("/api/faq");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { topics } = await res.json();

    const link = (href, text) => {
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.href = href;
      a.textContent = text;
      li.append(a);
      return li;
    };
    const items = [
      ...topics.map((t) => link(`/faq.html#${encodeURIComponent(t.id)}`, t.name)),
      link("/contacts.html", "Customer Support"),
      link("/packages.html", "Destinations"),
    ];
    const half = Math.ceil(items.length / 2);
    const [first, second] = [document.createElement("ul"), document.createElement("ul")];
    first.append(...items.slice(0, half));
    second.append(...items.slice(half));
    box.replaceChildren(first, second);
  } catch {
    // keep the links in the page
  }
}
