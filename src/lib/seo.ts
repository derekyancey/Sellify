import { create, list, update } from "./data";
import { loadTheme } from "./themes";
import { plainText } from "../components/forms";
import { fullTitle, type Article, type Branding, type Collection, type Page, type Product, type Site } from "./types";
import { articlePath, blogPath, collectionPath, pagePath, parsePath, productPath } from "./urls";

/* Every page of a store in one shape, so the SEO page can list, check and edit them together. */

export type PageKind = "home" | "product" | "collection" | "page" | "article" | "blog" | "theme";
export const KINDS: Record<PageKind, string> = { home: "Home page", product: "Product", collection: "Collection", page: "Page", article: "Blog post", blog: "Blog", theme: "Built by theme" };
/** "link" = products only: opens by link, but is kept out of the store's lists and Google. */
export type Visibility = "visible" | "link" | "hidden";
export interface PageFields { title: string; seoTitle: string; seoDescription: string; body: string; visibility: Visibility }
export type FieldName = keyof PageFields;

export interface SeoPage extends PageFields {
  $id: string;
  kind: PageKind;
  site: Site;
  path: string;
  image?: string;
  /** What can be changed here. */
  can: FieldName[];
  /** The database row behind it: a product, page, post, collection, branding row, or the posts of a blog. */
  row?: Product | Collection | Page | Article | Branding;
  posts?: Article[];
  /** The store-wide description, which search engines get when a page has nothing of its own. */
  fallback?: string;
}

const CONTENT: FieldName[] = ["title", "seoTitle", "seoDescription", "body", "visibility"];
const shown = (r: { published?: boolean }): Visibility => r.published === false ? "hidden" : "visible";
const texts = (r: { title: string; seoTitle?: string; seoDescription?: string }) => ({ title: r.title, seoTitle: r.seoTitle ?? "", seoDescription: r.seoDescription ?? "" });

/** All pages of the given stores (one store, or every store). */
export async function loadPages(sites: Site[]): Promise<SeoPage[]> {
  const only = sites.length === 1 ? sites[0].$id : undefined;
  const [products, collections, pages, articles, branding, themed] = await Promise.all([
    list("products", only), list("collections", only), list("pages", only), list("articles", only), list("branding", only),
    Promise.all(sites.map(async s => s.themeId ? (await loadTheme(s.themeId, s.$id).catch(() => null))?.collections ?? [] : [])),
  ]);
  return sites.flatMap((site, n) => {
    const mine = <T extends { siteId: string }>(rows: T[]) => rows.filter(r => r.siteId === site.$id);
    const brand = mine(branding)[0], fallback = brand?.shareDescription ?? "";
    const own = mine(collections), posts = mine(articles), handles = new Set(own.map(c => c.handle));
    const blogs = [...new Set(posts.map(a => a.blogHandle))];
    const out: SeoPage[] = [
      { $id: `home:${site.$id}`, kind: "home", site, path: "/", title: "Home page", seoTitle: brand?.shareTitle ?? "", seoDescription: fallback, body: "", visibility: "visible", image: brand?.ogImage, can: ["seoTitle", "seoDescription"], row: brand },
      ...mine(products).map((p): SeoPage => ({ $id: p.$id, kind: "product", site, path: productPath(p), ...texts(p), body: p.description ?? "", image: p.imageUrl, can: CONTENT, row: p,
        visibility: p.status === "active" ? "visible" : p.status === "unlisted" ? "link" : "hidden" })),
      ...own.map((c): SeoPage => ({ $id: c.$id, kind: "collection", site, path: collectionPath(c), ...texts(c), body: c.description ?? "", image: c.imageUrl, can: CONTENT, row: c, visibility: shown(c) })),
      ...mine(pages).map((p): SeoPage => ({ $id: p.$id, kind: "page", site, path: pagePath(p), ...texts(p), body: p.bodyHtml ?? "", can: CONTENT, row: p, visibility: shown(p) })),
      ...blogs.map((b): SeoPage => {
        const all = posts.filter(a => a.blogHandle === b);
        return { $id: `blog:${site.$id}:${b}`, kind: "blog", site, path: blogPath(b), title: all.find(a => a.blogTitle)?.blogTitle || b, seoTitle: "", seoDescription: "", body: "",
          visibility: all.some(a => a.published !== false) ? "visible" : "hidden", can: ["title"], posts: all };
      }),
      ...posts.map((a): SeoPage => ({ $id: a.$id, kind: "article", site, path: articlePath(a), ...texts(a), body: a.bodyHtml ?? "", image: a.imageUrl, can: CONTENT, row: a, visibility: shown(a) })),
    ];
    if (site.themeId) for (const h of new Set(["all", "sale", "free", ...themed[n]])) {
      if (!handles.has(h)) out.push({ $id: `theme:${site.$id}:${h}`, kind: "theme", site, path: `/collections/${h}`, seoTitle: "", seoDescription: "", body: "", visibility: "visible", can: [],
        title: h === "all" ? "All Products" : h.replace(/-/g, " ").replace(/\b\w/g, c => c.toUpperCase()) });
    }
    return out.map(p => ({ ...p, fallback }));
  });
}

/** The title Google and browser tabs show. Storefronts on a Yancey theme add the store's name to every page but the home page. */
export function searchTitle(p: SeoPage): string {
  const own = p.seoTitle.trim() || (p.kind === "home" ? "" : p.kind === "product" ? fullTitle({ ...(p.row as Product), title: p.title }) : p.title.trim());
  return own && p.site.themeId && p.kind !== "home" ? `${own} – ${p.site.name}` : own || p.site.name;
}
/** The description search engines are given: the page's own, else the start of its text, else the store's. */
export const searchDescription = (p: SeoPage) => p.seoDescription.trim() || plainText(p.body).slice(0, 300) || p.fallback || "";

/* ---------------- checks ---------------- */

export type Level = "error" | "warning" | "notice";
export interface Issue { id: string; label: string; level: Level; fix: string }
const ISSUES: Record<string, [Level, string, string]> = {
  "title-dup": ["error", "Same title as another page", "Give this page its own title, so Google knows which one to show."],
  "title-long": ["warning", "Title too long", "Google cuts titles off at about 60 characters. Put the important words first."],
  "title-short": ["warning", "Title too short", "Say what the page offers, in about 30 to 60 characters."],
  "title-brand": ["warning", "Store name in the title twice", "The store's name is added for you. Take it out of the search title."],
  "desc-missing": ["warning", "No description", "Write one or two sentences that make people want to click."],
  "desc-long": ["notice", "Description too long", "Google cuts descriptions off at about 160 characters."],
  "desc-short": ["notice", "Description too short", "Use about 70 to 160 characters."],
  "desc-dup": ["warning", "Same description as another page", "Write a description for this page only."],
  "thin": ["warning", "Not much text", "Add text that answers what visitors want to know."],
  "h1": ["notice", "Extra main heading in the text", "The page's title is already the main heading. Use Heading 2 or smaller in the text."],
  "headings": ["notice", "Long text without headings", "Break the text up with a few headings."],
  "alt": ["notice", "Images without a description", "Describe each image, for Google Images and screen readers."],
  "links": ["notice", "No links to your other pages", "Link to a related product or page."],
};
const issue = (id: string): Issue => ({ id, level: ISSUES[id][0], label: ISSUES[id][1], fix: ISSUES[id][2] });
export const issueLabel = (id: string) => ISSUES[id][1];

const same = (s: string) => s.trim().toLowerCase();
const key = (p: SeoPage, text: string) => `${p.site.$id}|${same(text)}`;
/** Titles and descriptions in use, to spot repeats. */
export interface Used { titles: Map<string, string[]>; descriptions: Map<string, string[]> }
export function usedTexts(pages: SeoPage[]): Used {
  const u: Used = { titles: new Map(), descriptions: new Map() };
  const add = (m: Map<string, string[]>, k: string, id: string) => m.set(k, [...(m.get(k) ?? []), id]);
  for (const p of pages) if (p.visibility === "visible") {
    add(u.titles, key(p, searchTitle(p)), p.$id);
    if (p.seoDescription.trim()) add(u.descriptions, key(p, p.seoDescription), p.$id);
  }
  return u;
}

const MIN_WORDS: Partial<Record<PageKind, number>> = { article: 300, page: 100, product: 80, collection: 30 };

/** What could be better about a page. Nothing for pages Google can't see, or that aren't edited here. */
export function audit(p: SeoPage, used: Used): Issue[] {
  if (p.visibility !== "visible" || !p.can.length) return [];
  const out: string[] = [], title = searchTitle(p), desc = p.seoDescription.trim();
  const repeated = (m: Map<string, string[]>, text: string) => (m.get(key(p, text)) ?? []).some(id => id !== p.$id);
  if (p.kind !== "home" || p.seoTitle.trim()) {
    if (repeated(used.titles, title)) out.push("title-dup");
    if (title.length > 60) out.push("title-long"); else if (title.length < 30 && p.kind !== "blog") out.push("title-short");
    if (p.site.themeId && p.kind !== "home" && same(p.seoTitle).includes(same(p.site.name))) out.push("title-brand");
  }
  if (p.can.includes("seoDescription")) {
    if (!desc) out.push("desc-missing");
    else {
      if (desc.length > 160) out.push("desc-long"); else if (desc.length < 70) out.push("desc-short");
      if (repeated(used.descriptions, desc)) out.push("desc-dup");
    }
  }
  if (p.can.includes("body")) {
    const words = wordCount(p.body), doc = new DOMParser().parseFromString(p.body, "text/html");
    const landing = doc.body.firstElementChild?.classList.contains("landing");   // landing pages bring their own headline
    if (words < (MIN_WORDS[p.kind] ?? 0)) out.push("thin");
    if (!landing && doc.querySelector("h1")) out.push("h1");
    if (words > 300 && !doc.querySelector("h1,h2,h3")) out.push("headings");
    if ([...doc.images].some(i => !i.getAttribute("alt")?.trim())) out.push("alt");
    if ((p.kind === "article" || p.kind === "page") && words >= 100 && ![...doc.querySelectorAll("a[href]")].some(a => {
      const h = a.getAttribute("href")!; return h.startsWith("/") || (!!p.site.domain && h.includes(p.site.domain)); })) out.push("links");
  }
  return out.map(issue);
}
export const wordCount = (html: string) => plainText(html).split(" ").filter(Boolean).length;
const COST: Record<Level, number> = { error: 30, warning: 15, notice: 5 };
export const score = (issues: Issue[]) => Math.max(0, 100 - issues.reduce((t, i) => t + COST[i.level], 0));

/* ---------------- saving ---------------- */

/** Save only what was changed, so edits made elsewhere in the meantime aren't undone. */
export async function savePage(p: SeoPage, next: Partial<PageFields>): Promise<void> {
  const changed = (Object.keys(next) as FieldName[]).filter(k => p.can.includes(k) && next[k] !== undefined && next[k] !== p[k]);
  if (!changed.length) return;
  const text = (k: "title" | "seoTitle" | "seoDescription") => (next[k] ?? "").trim();
  if (changed.includes("title") && !text("title")) throw new Error("The title can't be empty.");
  if (p.kind === "blog") {   // a blog's name is kept on each of its posts
    for (const a of p.posts ?? []) await update("articles", a.$id, { blogTitle: text("title") });
    return;
  }
  const d: any = {};
  for (const k of changed) {
    if (k === "title" || k === "seoTitle" || k === "seoDescription") d[k] = text(k) || null;
    else if (k === "body") d[p.kind === "product" || p.kind === "collection" ? "description" : "bodyHtml"] = next.body || null;
    else if (p.kind === "product") d.status = next.visibility === "visible" ? "active" : next.visibility === "link" ? "unlisted" : "draft";
    else {
      d.published = next.visibility === "visible";
      if (d.published && (p.kind === "page" || p.kind === "article") && !(p.row as Page).publishedAt) d.publishedAt = new Date().toISOString();
    }
  }
  if (p.kind === "home") {
    const b: any = {};
    if ("seoTitle" in d) b.shareTitle = d.seoTitle;
    if ("seoDescription" in d) b.shareDescription = d.seoDescription;
    const row = p.row ?? (await list("branding", p.site.$id))[0];
    await (row ? update("branding", row.$id, b) : create("branding", { siteId: p.site.$id, ...b }));
    return;
  }
  await update(({ product: "products", collection: "collections", page: "pages", article: "articles" } as const)[p.kind as "product"], p.$id, d);
}

/** Put a product back to exactly the status it had (hiding turns archived and unlisted alike into draft). */
export const restoreVisibility = (p: SeoPage) => p.kind === "product" ? update("products", p.$id, { status: (p.row as Product).status }).then(() => {})
  : savePage({ ...p, visibility: p.visibility === "visible" ? "hidden" : "visible" }, { visibility: p.visibility });

/** The row with unsaved changes applied, for the live preview. */
export const draftRow = (p: SeoPage) => ({ ...p.row, title: p.title, seoTitle: p.seoTitle, seoDescription: p.seoDescription, description: p.body, bodyHtml: p.body, published: true, status: "active" });

/** The page a full URL or path belongs to, in the form `SeoPage.path` uses (a product inside a collection is the product). */
export function pathOfUrl(url: string): string {
  let p = url.replace(/^[a-z]+:\/\/[^/?#]+/i, "").split(/[?#]/)[0] || "/";
  try { p = decodeURI(p); } catch { /* keep as is */ }
  const r = parsePath(p);
  return r.type === "product" ? `/products/${r.handle}` : p.length > 1 ? p.toLowerCase().replace(/\/+$/, "") : p;
}
