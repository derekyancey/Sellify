import type { Json, Template } from "../../lib/themes";

/* Editing a template: every function returns a new template and leaves the old one alone, so undo is just keeping it. */

export const keysOf = (path: string) => path ? path.split(".") : [];
/** "2.content.children.0" -> the node in template.sections, or undefined. */
export const nodeAt = (t: Template, path: string): Json => keysOf(path).reduce((n: Json, k) => n?.[k], t.sections);
function setIn(n: Json, keys: string[], fn: (v: Json) => Json): Json {
  if (!keys.length) return fn(n);
  const [k, ...rest] = keys;
  if (Array.isArray(n)) return n.map((v, i) => i === Number(k) ? setIn(v, rest, fn) : v);
  return { ...n, [k]: setIn(n?.[k], rest, fn) };
}
export const change = (t: Template, path: string, fn: (v: Json) => Json): Template => ({ ...t, sections: setIn(t.sections, keysOf(path), fn) });

/** A path in a list -> the list and the position. Sections are in the list "". */
export function spotOf(path: string): { list: string; index: number } | null {
  const k = keysOf(path), i = Number(k[k.length - 1]);
  return k.length && Number.isInteger(i) ? { list: k.slice(0, -1).join("."), index: i } : null;
}
export const inList = (list: string, index: number) => list ? `${list}.${index}` : String(index);
export const insertAt = (t: Template, list: string, index: number, node: Json) => change(t, list, (l: Json) => { const a = Array.isArray(l) ? l : l ? [l] : []; return [...a.slice(0, index), node, ...a.slice(index)]; });
export const removeAt = (t: Template, path: string) => { const s = spotOf(path); return s ? change(t, s.list, (l: Json[]) => l.filter((_, i) => i !== s.index)) : t; };

/** Move a node to a gap in a list (the gap is counted before the move). Returns where it ended up. */
export function move(t: Template, from: string, list: string, index: number): { template: Template; path: string } | null {
  const s = spotOf(from); if (!s) return null;
  if (list === from || list.startsWith(from + ".")) return null;            // not into itself
  const node = nodeAt(t, from), out = removeAt(t, from);
  let to = index, into = list;
  if (s.list === list) { if (s.index < index) to--; if (to === s.index) return { template: t, path: from }; }
  else {   // taking it out shifts later siblings, and the target list may be inside one of them
    const k = keysOf(list), depth = keysOf(s.list).length;
    if (k.length > depth && k.slice(0, depth).join(".") === s.list && Number(k[depth]) > s.index) { k[depth] = String(Number(k[depth]) - 1); into = k.join("."); }
  }
  return { template: insertAt(out, into, to, node), path: inList(into, to) };
}
const fresh = (type: string) => `${type.replace(/-/g, "_")}_${Math.random().toString(36).slice(2, 8)}`;
/** A deep copy; a section gets its own id. */
export const copyOf = (node: Json): Json => { const c = structuredClone(node); if (c?.type && c.id) c.id = fresh(c.type); return c; };

/* ---------- names ---------- */
const plain = (html: unknown) => String(html ?? "").replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
export const SECTION_NAMES: Record<string, string> = {
  hero: "Banner", marquee: "Scrolling strip", section: "Section", "product-list": "Featured products", "collection-list": "Collection links", "layered-slideshow": "Stacked slideshow",
  slideshow: "Slideshow", "blog-posts": "Blog posts", "main-product": "Product details", "product-recommendations": "You may also like", "media-with-content": "Media with text", custom: "Custom code",
};
export const BLOCK_NAMES: Record<string, string> = {
  group: "Group", text: "Text", title: "Product title", description: "Product description", price: "Price", buy: "Buy buttons", variants: "Options", button: "Button", image: "Image", video: "Video",
  icon: "Small image", logo: "Logo", accordion: "FAQ", compare: "Before & after", jumbo: "Big headline", html: "Custom code",
};
function firstText(n: Json): string {
  if (!n || typeof n !== "object") return "";
  if (Array.isArray(n)) { for (const x of n) { const t = firstText(x); if (t) return t; } return ""; }
  return (n.t === "text" && plain(n.html)) || (n.t === "button" && n.label) || (n.t === "jumbo" && n.text) || firstText(n.children ?? n.content ?? n.items ?? n.slides);
}
export function nameOf(n: Json): { kind: string; detail: string } {
  if (!n) return { kind: "", detail: "" };
  if (n.type) return { kind: SECTION_NAMES[n.type] ?? n.type, detail: n.name ? String(n.name).replace(/[_-]+/g, " ") : n.heading ?? firstText(n.content ?? n.slides ?? n.header) };
  if (n.t) return { kind: BLOCK_NAMES[n.t] ?? n.t, detail: n.t === "group" ? "" : n.t === "image" ? n.alt ?? "" : n.t === "accordion" ? `${n.items?.length ?? 0} questions` : firstText(n) };
  if (n.content) return { kind: "Slide", detail: firstText(n.content) };
  return { kind: n.children ? "Question" : "Item", detail: n.title ?? "" };
}

/* ---------- the outline ---------- */
export interface Branch { path: string; node: Json; list: string; kind: "section" | "block" | "item" }
/** The rows shown under a node, and where a new block would go. */
export function branches(path: string, n: Json): Branch[] {
  const from = (list: string, a: Json, kind: Branch["kind"]): Branch[] => Array.isArray(a) ? a.map((node, i) => ({ path: inList(list, i), node, list, kind }))
    : a?.t ? [{ path: list, node: a, list: "", kind }] : [];
  if (!n) return [];
  if (n.t === "group") return from(path + ".children", n.children, "block");
  if (n.t === "accordion") return from(path + ".items", n.items, "item");
  if (n.t) return [];
  if (n.type === "marquee") return from(path + ".items", n.items, "block");
  return [
    ...from(path + ".header", n.header, "block"),
    ...(n.content ? from(path + ".content.children", n.content.children, "block") : []),
    ...from(path + ".details", n.details, "block"),
    ...(n.slides ? from(path + ".slides", n.slides, "item") : []),
    ...(!n.type && n.children ? from(path + ".children", n.children, "block") : []),
  ];
}
/** The list that takes a block dropped "on" this node, if it holds blocks. */
export function blockList(path: string, n: Json): string | null {
  if (!n) return null;
  if (n.t === "group") return path + ".children";
  if (n.t) return null;
  if (n.type === "marquee") return path + ".items";
  if (n.content) return path + ".content.children";
  if (n.type === "main-product") return path + ".details";
  return !n.type && n.children ? path + ".children" : null;
}

/* ---------- lengths, as the theme writes them (bigger spaces shrink on phones) ---------- */
export const px = (v: unknown): number => { const s = String(v ?? ""); const m = s.match(/\*\s*(-?[\d.]+)px/) ?? s.match(/(-?[\d.]+)px/); return m ? Number(m[1]) : 0; };
export const space = (n: number) => n > 20 ? `max(20px, calc(var(--spacing-scale) * ${n}px))` : `${n}px`;
export const gapOf = (n: number) => n > 24 ? `max(24px, calc(var(--gap-scale, 1.0) * ${n}px))` : `${n}px`;

/* ---------- things to add ---------- */
const box = { "--padding-block-start": "0px", "--padding-block-end": "0px", "--padding-inline-start": "0px", "--padding-inline-end": "0px" };
const pad = (n: number) => ({ "--padding-block-start": space(n), "--padding-block-end": space(n) });
const flex = (dir: "row" | "column", h = "flex-start", gap = 16) => ({ "--flex-direction": dir, "--flex-wrap": "nowrap", "--flex-wrap-mobile": "wrap", "--gap": gapOf(gap), "--horizontal-alignment": h, "--vertical-alignment": "center", "--vertical-alignment-mobile": "center" });
const sized = (w: string) => ({ "--size-style-width": w, "--size-style-height": "fit", "--size-style-width-mobile": w === "fit-content" ? w : "100%", "--size-style-width-mobile-min": "5rem" });
const centered = { "--width": "100%", "--max-width": "var(--max-width--body-none)", "--text-align": "center" };

export const text = (html: string, cls = "rte", style: Json = {}): Json => ({ t: "text", cls, style: { ...box, "--width": "100%", "--max-width": "var(--max-width--body-normal)", ...style }, html });
const button = (label = "Shop now", href = "/collections/all", variant = "primary"): Json => ({ t: "button", variant, label, href, style: sized("fit-content") });
const image = (ratio = "16 / 9"): Json => ({ t: "image", image: "", alt: "", style: { ...box, ...sized("100%"), "--ratio": ratio } });
const group = (children: Json[], dir: "row" | "column" = "column", h?: string, gap?: number): Json => ({ t: "group", mobileColumn: true, sizes: ["height-fit", "width-fill"], style: { ...box, ...sized("100%"), ...flex(dir, h, gap) }, children });
const faq = (): Json => ({ t: "accordion", plus: true, dividers: true, style: { ...box }, items: [1, 2, 3].map(i => ({ title: `Question ${i}`, open: false, children: [text("<p>Write the answer here.</p>")] })) });
const wrap = (children: Json[], o: { dir?: "row" | "column"; h?: string; gap?: number; pad?: number; scheme?: string } = {}): Json => ({
  type: "section", scheme: o.scheme ?? "scheme-1", full: false, style: flex(o.dir ?? "column", o.h, o.gap),
  content: { t: "group", mobileColumn: true, style: { ...pad(o.pad ?? 56), ...flex(o.dir ?? "column", o.h, o.gap) }, children },
});
const slide = (title: string): Json => ({ bg: { image: "", alt: "" }, content: { t: "group", mobileColumn: true, style: flex("column", "flex-start", 12), children: [text(`<h2>${title}</h2>`, "h2"), text("<p>Say what makes it worth a look.</p>"), button()] } });
const listStyle = (cols: number) => ({ ...pad(48), "--gap": "12px", "--resource-list-column-gap-desktop": "8px", "--resource-list-row-gap-desktop": "8px", "--resource-list-columns": `repeat(${cols}, 1fr)`, "--resource-list-columns-mobile": "repeat(2, 1fr)" });

export interface Preset { id: string; name: string; hint: string; make(): Json; product?: boolean }
export const SECTIONS: Preset[] = [
  { id: "banner", name: "Banner", hint: "Big picture or video with text", make: () => ({ type: "hero", scheme: "scheme-5", style: { ...pad(72), "--hero-min-height": "var(--section-height-large)", ...flex("column", "flex-start", 20) },
    media: [{ image: "", alt: "", desktop: true, mobile: true }], overlay: { "--overlay-color": "#00000066", kind: "solid" }, href: null,
    content: { t: "group", mobileColumn: true, style: flex("column", "flex-start", 20), children: [text("<h1>Your headline</h1>", "h1"), text("<p>One line about what you sell and who it’s for.</p>"), button()] } }) },
  { id: "text", name: "Text", hint: "Heading and a paragraph", make: () => wrap([text("<h2>A heading</h2>", "h2", centered), text("<p>Tell your story here.</p>", "rte", centered)], { h: "center" }) },
  { id: "image-text", name: "Image with text", hint: "Side by side, stacked on phones", make: () => wrap([group([image("1")]), group([text("<h2>A heading</h2>", "h2"), text("<p>Describe what’s in the picture.</p>"), button("Learn more")], "column", "flex-start", 16)], { dir: "row", gap: 40 }) },
  { id: "products", name: "Featured products", hint: "Products you pick, or a collection", make: () => ({ type: "product-list", scheme: "scheme-1", style: { ...pad(48), "--gap": "12px" }, products: [], collection: "all", limit: 8, carousel: false, header: [text("<h3>Featured</h3>", "h3", { "--padding-block-end": "20px" })] }) },
  { id: "collections", name: "Collection links", hint: "A grid of links or logos", make: () => ({ type: "collection-list", variant: "pills", scheme: "scheme-1", style: listStyle(4), cardStyle: { "--border-width": "1px", "--border-style": "solid", "--border-color": "rgb(var(--color-foreground-rgb) / 0.2)", "--border-radius": "100px", "--horizontal-alignment": "center", "--vertical-alignment": "center" },
    items: [{ title: "All products", href: "/collections/all", image: null, showTitle: true }, { title: "On sale", href: "/collections/sale", image: null, showTitle: true }, { title: "Free", href: "/collections/free", image: null, showTitle: true }] }) },
  { id: "columns", name: "Three columns", hint: "Features or benefits", make: () => wrap(["Fast", "Simple", "Made for you"].map(t => group([text(`<h4>${t}</h4>`, "h4"), text("<p>Explain it in a sentence or two.</p>")], "column", "flex-start", 10)), { dir: "row", gap: 32 }) },
  { id: "slideshow", name: "Slideshow", hint: "Pictures with text, one at a time", make: () => ({ type: "slideshow", scheme: "scheme-5", style: { ...box }, slides: [slide("First slide"), slide("Second slide")] }) },
  { id: "stacked", name: "Stacked slideshow", hint: "Slides that fan open", make: () => ({ type: "layered-slideshow", scheme: "scheme-5", style: { "--padding-block-start": "40px", "--padding-block-end": "40px" }, slides: [slide("First slide"), slide("Second slide"), slide("Third slide")] }) },
  { id: "strip", name: "Scrolling strip", hint: "Logos or words that move past", make: () => ({ type: "marquee", scheme: "scheme-2", style: { ...pad(24), "--marquee-gap": gapOf(96), "--marquee-direction": "normal" }, items: ["New releases", "Instant download", "Made by creators", "Free updates"].map(t => text(`<p>${t}</p>`, "h4", { "--width": "fit-content", "--max-width": "none" })) }) },
  { id: "video", name: "Video", hint: "A wide video", make: () => wrap([{ t: "video", video: "", poster: "", style: { ...box, ...sized("100%") } }], { h: "center" }) },
  { id: "compare", name: "Before & after", hint: "A slider between two pictures", make: () => wrap([text("<h2>See the difference</h2>", "h2", centered), { t: "compare", before: "", after: "", style: { ...box, ...sized("100%"), "--ratio": "16 / 9" } }], { h: "center", gap: 24 }) },
  { id: "faq", name: "FAQ", hint: "Questions that open", make: () => wrap([text("<h2>Questions</h2>", "h2"), faq()], { gap: 24 }) },
  { id: "cta", name: "Call to action", hint: "A bold line and a button", make: () => wrap([text("<h2>Ready to start?</h2>", "h2", centered), button()], { h: "center", gap: 24, scheme: "scheme-5", pad: 80 }) },
  { id: "posts", name: "Blog posts", hint: "Your newest posts", make: () => ({ type: "blog-posts", scheme: "scheme-1", style: { ...pad(48), "--gap": "12px" }, blog: "news", limit: 3, posts: [], header: text("<h3>From the blog</h3>", "h3") }) },
  { id: "recommend", name: "You may also like", hint: "Related products", make: () => ({ type: "product-recommendations", scheme: "scheme-1", style: pad(48), heading: "You may also like" }) },
  { id: "details", name: "Product details", hint: "Photos, price and buy buttons", product: true, make: () => ({ type: "main-product", scheme: "scheme-1", style: { ...pad(24), "--gap": "12px" }, mediaPosition: "left", split: "half",
    gallery: { t: "gallery", layout: "grid", thumbnails: true, columns: 2, extend: false, style: { ...box, "--media-radius": "12px", "--image-gap": "4px" } },
    details: [{ t: "title", cls: "h1", style: { ...box, "--width": "100%" } }, { t: "price", style: box }, { t: "variants" }, { t: "buy" }, { t: "description", style: box }] }) },
  { id: "code", name: "Custom code", hint: "HTML you were given", make: () => ({ type: "custom", scheme: "scheme-1", name: "", html: '<div style="padding:48px 24px;text-align:center">Custom code</div>' }) },
];
export const BLOCKS: Preset[] = [
  { id: "heading", name: "Heading", hint: "", make: () => text("<h2>New heading</h2>", "h2") },
  { id: "text", name: "Text", hint: "", make: () => text("<p>New text. Double-click to edit.</p>") },
  { id: "button", name: "Button", hint: "", make: () => button() },
  { id: "image", name: "Image", hint: "", make: () => image() },
  { id: "video", name: "Video", hint: "", make: () => ({ t: "video", video: "", poster: "", style: { ...box, ...sized("100%") } }) },
  { id: "columns", name: "Columns", hint: "", make: () => group([group([text("<p>First column</p>")]), group([text("<p>Second column</p>")])], "row", "flex-start", 24) },
  { id: "group", name: "Group", hint: "", make: () => group([]) },
  { id: "faq", name: "FAQ", hint: "", make: faq },
  { id: "compare", name: "Before & after", hint: "", make: () => ({ t: "compare", before: "", after: "", style: { ...box, ...sized("100%"), "--ratio": "16 / 9" } }) },
  { id: "jumbo", name: "Big headline", hint: "", make: () => ({ t: "jumbo", text: "Big headline", style: {} }) },
  { id: "icon", name: "Small image", hint: "", make: () => ({ t: "icon", src: "", style: { "--icon-width": "88px" } }) },
  { id: "html", name: "Custom code", hint: "", make: () => ({ t: "html", html: "<p>Custom code</p>", css: "" }) },
  { id: "title", name: "Product title", hint: "", product: true, make: () => ({ t: "title", cls: "h1", style: { ...box, "--width": "100%" } }) },
  { id: "price", name: "Price", hint: "", product: true, make: () => ({ t: "price", style: box }) },
  { id: "variants", name: "Options", hint: "", product: true, make: () => ({ t: "variants" }) },
  { id: "buy", name: "Buy buttons", hint: "", product: true, make: () => ({ t: "buy" }) },
  { id: "description", name: "Description", hint: "", product: true, make: () => ({ t: "description", style: box }) },
];
export const makeSection = (p: Preset) => { const s = p.make(); return { id: fresh(s.type), ...s }; };
