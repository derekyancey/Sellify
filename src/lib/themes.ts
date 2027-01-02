import { config, isDemo } from "./appwrite";
import { create, list, remove, update } from "./data";
import type { Site, ThemeDoc } from "./types";

/**
 * Storefront themes. Each theme is a folder under public/themes/<id>/ (theme.json, templates/*.json,
 * index.html) drawn by the shared engine in public/themes/engine/. The dashboard serves them, so a
 * theme can be previewed with any store's live products before it is published.
 *
 * A store changes its theme in the theme editor. The folder stays the original; changed documents are rows in
 * `theme_drafts` while being worked on and in `theme_designs` once published.
 */
export interface ThemeInfo { id: string; name: string; description?: string; version?: string; logo?: string;
  productTemplates: { suffix: string; label: string; custom?: boolean }[];
  /** Handles of collections the theme builds itself, from tags. */
  collections: string[] }

/** Installed themes (folders under public/themes). */
export const THEME_IDS = ["moonbear"];

/* A design is the theme's JSON; its blocks are open-ended, so they are typed loosely here and checked by the engine. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Json = any;
export interface Template { sections: Json[] }
/** Every document by name: "theme", "index", "product", "product.<suffix>". */
export type Design = Record<string, Json>;

async function themeFile(id: string, path: string): Promise<Json> {
  const res = await fetch(`/themes/${id}/${path}`, { cache: "no-cache" });
  if (!res.ok) throw new Error(`Theme "${id}" is missing public/themes/${id}/${path}`);
  return res.json();
}

const notCreated = (e: any) => e?.code === 404;
async function docs(table: "theme_designs" | "theme_drafts", siteId: string, themeId: string): Promise<ThemeDoc[]> {
  return (await list(table, siteId)).filter(r => r.themeId === themeId);
}
const parsed = (rows: ThemeDoc[]): Design => Object.fromEntries(rows.flatMap(r => { try { return [[r.name, JSON.parse(r.data)]]; } catch { return []; } }));

/** A theme's name and product templates; with a store, as that store has published it. */
export async function loadTheme(id: string, siteId?: string): Promise<ThemeInfo> {
  const own = siteId ? parsed(await docs("theme_designs", siteId, id).catch(e => { if (notCreated(e)) return []; throw e; })).theme : null;
  const t = own ?? await themeFile(id, "theme.json");
  return { id, name: t.name, description: t.description, version: t.version, logo: t.logo, productTemplates: t.productTemplates ?? [{ suffix: "", label: "Default product" }],
    collections: Object.keys(t.collections ?? {}) };
}

/** URL of a theme page rendered with a store's products, e.g. page "/" or "/products/<handle>". */
export function previewUrl(themeId: string, site: Site, page = "/", template?: string) {
  const q = new URLSearchParams({ page, preview: "1" });
  if (!isDemo) { q.set("site", site.$id); q.set("project", config.projectId); q.set("endpoint", config.endpoint); }
  if (template !== undefined) q.set("template", template);
  return `/themes/${themeId}/index.html?${q}`;
}
/** The same page as a canvas for the theme editor. */
export const editorUrl = (themeId: string, site: Site) => previewUrl(themeId, site) + "&editor=1";

export const templateName = (suffix: string) => suffix ? `product.${suffix}` : "product";

export interface LoadedDesign {
  original: Design;            // the theme's own files
  published: Design;           // what visitors see
  design: Design;              // published + drafts: what the editor opens
  drafts: string[];            // names with unpublished changes
  ready: boolean;              // false until appwrite/setup.py has added the two tables
}
/** The store's whole current design: home page, every product template, header, footer, colors and fonts. */
export async function loadDesign(themeId: string, siteId: string): Promise<LoadedDesign> {
  const theme = await themeFile(themeId, "theme.json");
  let ready = true;
  const read = (t: "theme_designs" | "theme_drafts") => docs(t, siteId, themeId).then(parsed).catch(e => { if (!notCreated(e)) throw e; ready = false; return {} as Design; });
  const [live, draft] = await Promise.all([read("theme_designs"), read("theme_drafts")]);
  const names = ["index", ...(theme.productTemplates ?? [{ suffix: "" }]).map((t: { suffix: string }) => templateName(t.suffix))];
  const files = await Promise.all(names.map(n => themeFile(themeId, `templates/${n}.json`)));
  const original: Design = { theme, ...Object.fromEntries(names.map((n, i) => [n, files[i]])) };
  const published = { ...original, ...live };
  return { original, published, design: { ...published, ...draft }, drafts: Object.keys(draft), ready };
}

async function put(table: "theme_designs" | "theme_drafts", siteId: string, themeId: string, changes: Record<string, Json | null>) {
  const rows = await docs(table, siteId, themeId);
  for (const [name, doc] of Object.entries(changes)) {
    const row = rows.find(r => r.name === name);
    if (doc === null) { if (row) await remove(table, row.$id); }
    else if (row) await update(table, row.$id, { data: JSON.stringify(doc) });
    else await create(table, { siteId, themeId, name, data: JSON.stringify(doc) });
  }
}
/** Save (or, with null, discard) unpublished changes. */
export const saveDrafts = (siteId: string, themeId: string, changes: Record<string, Json | null>) => put("theme_drafts", siteId, themeId, changes);

/** Make these documents live (null = back to the theme's own file), then clear their drafts. */
export async function publishDesign(siteId: string, themeId: string, changes: Record<string, Json | null>) {
  // Pages first: the theme document lists product templates, which must exist before products can use them.
  const order = Object.entries(changes).sort(([a], [b]) => Number(a === "theme") - Number(b === "theme"));
  await put("theme_designs", siteId, themeId, Object.fromEntries(order));
  await put("theme_drafts", siteId, themeId, Object.fromEntries(order.map(([n]) => [n, null])));
}
