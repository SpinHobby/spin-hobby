/* global document, getComputedStyle, SVGElement, Node, innerHeight, innerWidth, scrollY */
// What the phone walk (phone-walk.mjs) measures on a page. `measure` runs inside the browser: it may use nothing from outside itself.

/** @typedef {{ kind: string, what: string, detail: string }} Finding */

/**
 * Faults of the page as it is drawn now, at this width and scroll position.
 * @param {{ characters: [string, string][], main: string, skip: string }} options `characters`: a product's name and its character;
 *   `main`: a selector for the main actions; `skip`: parts left out (another site's own widget)
 * @returns {{ findings: Finding[], numbers: Record<string, number> }}
 */
export function measure({ characters, main, skip }) {
  const findings = [];
  const seen = new Set();
  const width = document.documentElement.clientWidth;
  const label = (el) => {
    const cls = [...el.classList].slice(0, 2).join(".");
    const words = (el.getAttribute("aria-label") || el.textContent || el.getAttribute("name") || "")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 40);
    return `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ""}${words ? ` "${words}"` : ""}`;
  };
  // one line per kind of element, not one per product card
  const add = (kind, el, detail) => {
    const key = `${kind}|${el.tagName}|${[...el.classList].slice(0, 2).join(".") || label(el)}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push({ kind, what: label(el), detail });
  };
  const px = (n) => Math.round(n * 10) / 10;
  const layer = document.querySelector('[role="dialog"][aria-modal="true"]');
  const shown = (el) => {
    if (el.closest("[inert], [aria-hidden='true'], .sh-visually-hidden, [hidden]") || (skip && el.closest(skip))) return false;
    if (layer && !layer.contains(el)) return false;
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1 && r.right > 0 && r.left < width;
  };
  /** The nearest box around `el` that hides or scrolls what sticks out sideways. */
  const clipped = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement)
      if (getComputedStyle(p).overflowX !== "visible") return true;
    return false;
  };
  const all = [...document.querySelectorAll("body *")].filter((el) => !(el instanceof SVGElement) && shown(el));

  // ---- sideways overflow
  const sideways = document.documentElement.scrollWidth - width;
  if (sideways > 0) findings.push({ kind: "overflow", what: "page", detail: `${sideways}px wider than the screen` });
  for (const el of all) {
    const r = el.getBoundingClientRect();
    if (r.right > width + 1 && !clipped(el)) add("overflow", el, `right edge ${px(r.right)} of ${width}`);
  }

  // ---- things to press
  const controls = all.filter((el) => el.matches("a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button]"));
  const area = (el) => {
    const r = el.getBoundingClientRect();
    const words = el.matches("input") && el.labels?.[0]; // a box is pressed by its words too
    if (!words) return r;
    const l = words.getBoundingClientRect();
    return l.width * l.height > r.width * r.height ? l : r;
  };
  for (const el of controls) {
    if (el.matches(":disabled")) continue;
    const r = area(el);
    // a link in a sentence is as tall as its line
    const inText =
      getComputedStyle(el).display === "inline" &&
      [...(el.parentElement?.childNodes ?? [])].some((n) => n !== el && n.nodeType === Node.TEXT_NODE && n.textContent.trim().length > 1);
    // a product's name beside its photo: the photo is the larger place to press for the same page
    const twin =
      el.matches("a[href]") &&
      controls.some(
        (o) => o !== el && o.href === el.href && o.getBoundingClientRect().height >= 24 && o.getBoundingClientRect().width >= 24,
      );
    if (!inText && !twin && (r.width < 24 || r.height < 24)) add("small-target", el, `${px(r.width)} x ${px(r.height)}`);
    if (main && el.matches(main) && Math.round(r.height) < 44) add("low-action", el, `${px(r.height)}px high`);
  }

  // ---- text
  for (const el of all) {
    const own = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
    if (!own) continue;
    const style = getComputedStyle(el);
    const size = parseFloat(style.fontSize);
    if (size < 12) add("small-text", el, `${px(size)}px`);
    const hides = style.overflowX !== "visible" || style.overflowY !== "visible";
    if (!hides || el.matches("input, textarea, select")) continue;
    if (el.scrollWidth > el.clientWidth + 1 || (el.scrollHeight > el.clientHeight + 2 && style.webkitLineClamp === "none"))
      if (!/auto|scroll/.test(style.overflowX + style.overflowY))
        add("cut-text", el, `${el.scrollWidth} x ${el.scrollHeight} in ${el.clientWidth} x ${el.clientHeight}`);
  }

  // ---- a product's name cut before its character's name
  const byName = new Map(characters);
  for (const el of all) {
    const name = el.children.length ? "" : el.textContent.trim();
    const character = name && byName.get(name);
    const at = character ? el.textContent.indexOf(character) : -1;
    if (at < 0) continue;
    const range = document.createRange();
    range.setStart(el.firstChild, at);
    range.setEnd(el.firstChild, at + character.length);
    const words = range.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    if (getComputedStyle(el).overflowY !== "visible" && (words.bottom > box.bottom + 2 || words.right > box.right + 2))
      add("name-cut", el, `"${character}" is not shown`);
  }

  // ---- bars fixed to the screen's bottom that cover each other
  const bars = all.filter((el) => {
    if (getComputedStyle(el).position !== "fixed") return false;
    const r = el.getBoundingClientRect();
    return r.top > innerHeight / 3 && r.bottom > 0 && r.top < innerHeight && r.height < innerHeight * 0.6;
  });
  bars.forEach((a, i) => {
    for (const b of bars.slice(i + 1)) {
      if (a.contains(b) || b.contains(a)) continue;
      const [p, q] = [a.getBoundingClientRect(), b.getBoundingClientRect()];
      const w = Math.min(p.right, q.right) - Math.max(p.left, q.left);
      const h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
      if (w > 1 && h > 1) add("bars-overlap", a, `${px(w)} x ${px(h)} over ${label(b)}`);
    }
  });

  const numbers = {};
  const first = (sel) => [...document.querySelectorAll(sel)].find(shown)?.getBoundingClientRect();
  const banner = first(".sf-hero, .sf-home-banner, .sf-banner");
  if (banner) numbers.bannerShare = px((100 * Math.max(0, Math.min(innerHeight, banner.bottom) - Math.max(0, banner.top))) / innerHeight);
  const card = first(".sf-grid .sf-card");
  if (card) {
    numbers.cardWidth = px(card.width);
    numbers.cardHeight = px(card.height);
    numbers.cardsPerRow = [...document.querySelectorAll(".sf-grid .sf-card")].filter(
      (el) => Math.abs(el.getBoundingClientRect().top - card.top) < 2,
    ).length;
  }
  const buy = first(".sf-pp__buyrow .sf-pp__cta");
  if (buy) numbers.buyButtonTop = px(buy.top + scrollY);
  return { findings, numbers };
}

/** Whether what the keyboard is on is hidden behind a fixed or sticky bar (not a small round button, which scrolling clears): the bar's
 *  name, or null. Runs inside the browser. */
export function coveredFocus() {
  const el = document.activeElement;
  if (!el || el === document.body) return null;
  const r = el.getBoundingClientRect();
  if (!r.width || r.bottom < 0 || r.top > innerHeight) return null;
  const x = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2));
  const y = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2));
  const top = document.elementFromPoint(x, y);
  if (!top || el.contains(top) || top.contains(el) || [...(el.labels ?? [])].some((l) => l.contains(top))) return null;
  for (let p = top; p; p = p.parentElement) {
    const { position } = getComputedStyle(p);
    if ((position === "fixed" || position === "sticky") && !p.contains(el) && p.offsetWidth > innerWidth / 2)
      return `${p.tagName.toLowerCase()}.${p.className}`;
  }
  return null;
}
