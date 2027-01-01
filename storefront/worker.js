/**
 * MoonBear storefront Worker.
 *
 * Serves the store's theme on Shopify's URL layout. The theme files (engine, theme.json, templates, yancey.js)
 * come from the Sellify admin site, which ships them under /themes/<id>/ with every deploy, and are cached here:
 *   /  /products/<handle>  /collections/<handle>  /collections/<c>/products/<handle>  /pages/<handle>
 *   /blogs/<blog>  /blogs/<blog>/tagged/<tag>  /blogs/<blog>/<article>  /search  /cart  /policies/<handle>
 *
 * Per request it:
 *   - sends www. to the bare domain (301), like Shopify's primary domain setting;
 *   - follows the store's URL redirects (the Appwrite "redirects" table, imported from Shopify) with a 301,
 *     but only when the path doesn't exist, which is how Shopify applies them;
 *   - puts the real title, description, canonical URL and social-share tags into the HTML, and answers
 *     404 for products, pages and posts that don't exist, so search engines see what they saw on Shopify;
 *   - passes the storefront's own Appwrite reads, checkout calls and customer sign-in (emailed code) through
 *     /appwrite/v1, so the browser talks to this domain only (no Appwrite web platform needed for it), and
 *     keeps the customer's session in a cookie for this domain;
 *   - serves the store's public images and videos from /files/<bucket>/<id>/<view|preview>, from the R2 copy (MEDIA)
 *     when there is one, else from Appwrite, cached at Cloudflare's edge for a month so visitors don't use Appwrite bandwidth. Appwrite file URLs in theme files, product data
 *     and share tags are rewritten to that path on the way out (see toEdgeFiles).
 */

const READ_TABLES = new Set(["products", "collections", "pages", "articles", "redirects"]);
const CACHE_SECONDS = 300;
const DESIGN_SECONDS = 60;   // how long a design published in the theme editor takes to reach visitors, at most

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.hostname === "www." + env.CANONICAL_HOST) {
      url.hostname = env.CANONICAL_HOST;
      return Response.redirect(url.toString(), 301);
    }
    if (url.pathname.startsWith("/appwrite/v1/")) return appwriteProxy(request, url, env);
    if (url.pathname.startsWith("/files/")) return fileProxy(request, url, env, ctx);

    // Browsers and search engines ask for /favicon.ico directly; send them the store's Branding icon.
    if (url.pathname === "/favicon.ico" || url.pathname === "/apple-touch-icon.png") return brandIcon(url, env, ctx);

    // Theme files: the engine, theme JSON, templates, yancey.js and store settings.
    if (url.pathname === "/store.json") return storeJson(env);
    const asset = assetPath(url.pathname, env);
    if (asset) return (await designFile(url.pathname, env, ctx)) || themeFile(asset, env, ctx);

    // Shopify sends /products/x/ and /PRODUCTS/X to the same page; keep URLs in one form.
    const clean = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
    if (clean !== url.pathname) { url.pathname = clean; return Response.redirect(url.toString(), 301); }

    const db = new Store(env, ctx);
    const route = parseRoute(url.pathname);
    let found;
    try { found = await lookup(db, route, url); }
    catch (e) { console.error("lookup failed", e); found = { ok: true, meta: {} }; }   // Appwrite unreachable: still serve the page

    if (!found.ok) {
      const target = await db.redirect(url.pathname, url.search).catch(() => null);
      if (target) return Response.redirect(new URL(target, url).toString(), 301);
    }

    const branding = await db.one("branding", [], ["favicon", "appleTouchIcon", "ogImage", "themeColor", "shareTitle", "shareDescription"]).catch(() => null);
    const shell = new Response(INDEX_HTML, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    const html = injectMeta(shell, found.meta, url, env, found.ok, branding || {});
    const headers = new Headers(html.headers);
    headers.set("Cache-Control", "public, max-age=0, must-revalidate");
    return new Response(html.body, { status: found.ok ? 200 : 404, headers });
  },
};

/** /favicon.ico and /apple-touch-icon.png: a redirect to the icon set under Content → Branding (404 when there is none). */
async function brandIcon(url, env, ctx) {
  const b = await new Store(env, ctx).one("branding", [], ["favicon", "appleTouchIcon"]).catch(() => null);
  const src = url.pathname === "/favicon.ico" ? b?.favicon : b?.appleTouchIcon || b?.favicon;
  if (!src) return new Response("Not found", { status: 404, headers: { "Cache-Control": "public, max-age=300" } });
  return new Response(null, { status: 302, headers: { Location: new URL(toEdgeFiles(src, env), url).toString(), "Cache-Control": "public, max-age=3600" } });
}

/* ---------------- theme files ---------------- */

// The theme's index.html (public/themes/<id>/index.html) with paths from the store's root.
const INDEX_HTML = `<!doctype html>
<html lang="en" data-theme-root="/">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>MoonBear.shop</title>
  <meta name="description" content="Premium creative assets for filmmakers: LUTs, title templates, fonts, textures, overlays and effects.">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="/engine/engine.css">
</head>
<body>
  <div id="app"></div>
  <script src="/engine/engine.js"></script>
</body>
</html>`;

/** Storefront path → path on the admin site, or null when it isn't a theme file. */
function assetPath(p, env) {
  if (p.startsWith("/engine/") && /\.(js|css)$/.test(p)) return "/themes" + p;
  if (p === "/theme.json" || (p.startsWith("/templates/") && p.endsWith(".json"))) return `/themes/${env.THEME_ID}${p}`;
  if (p === "/yancey.js") return "/yancey.js";
  if (p === "/banner.jpg") return `/themes/${env.THEME_ID}/banner.jpg`;   // the thank-you page header
  return null;
}

/** theme.json or a template as published in the theme editor (admin: Online store → Themes → Customize), which replaces
 *  the theme's own file. Null when the merchant hasn't changed it, or Appwrite can't be reached. */
async function designFile(pathname, env, ctx) {
  const name = pathname === "/theme.json" ? "theme" : (pathname.match(/^\/templates\/([\w.-]{1,90})\.json$/) || [])[1];
  if (!name) return null;
  try {
    const [row] = await new Store(env, ctx).rows("theme_designs", [eq("themeId", env.THEME_ID), eq("name", name), { method: "limit", values: [1] }], DESIGN_SECONDS);
    if (!row || !row.data) return null;
    JSON.parse(row.data);   // never serve a broken design
    const res = new Response(toEdgeFiles(row.data, env), { headers: { "Content-Type": "application/json" } });
    res.headers.set("Cache-Control", `public, max-age=${DESIGN_SECONDS}`);
    return res;
  } catch (e) { console.error("design lookup failed", e); return null; }
}

async function themeFile(path, env, ctx) {
  const src = env.ASSET_ORIGIN.replace(/\/$/, "") + path, cache = caches.default, key = new Request(src);
  let res = await cache.match(key);
  if (!res) {
    const up = await fetch(src, { cf: { cacheTtl: Number(env.ASSET_TTL) || 300 } });
    if (!up.ok) return new Response("Not found", { status: 404 });
    const isJson = path.endsWith(".json");
    res = new Response(isJson ? toEdgeFiles(await up.text(), env) : up.body, up);
    if (isJson) res.headers.delete("Content-Length");
    res.headers.set("Cache-Control", `public, max-age=${Number(env.ASSET_TTL) || 300}`);
    for (const h of ["Set-Cookie", "Access-Control-Allow-Origin", "X-Robots-Tag"]) res.headers.delete(h);
    ctx.waitUntil(cache.put(key, res.clone()));
  }
  return res;
}

function storeJson(env) {
  return json({ endpoint: "/appwrite/v1", project: env.APPWRITE_PROJECT, site: env.SITE_ID, currency: env.CURRENCY || "USD", successUrl: "/account",
    tracking: { meta: env.META_PIXEL_ID || "", tiktok: env.TIKTOK_PIXEL_ID || "", ga4: env.GA4_ID || "", ads: env.GOOGLE_ADS_ID || "", adsLabel: env.GOOGLE_ADS_PURCHASE_LABEL || "" } }, 200);
}

/* ---------------- routes ---------------- */

function parseRoute(pathname) {
  let p;
  try { p = decodeURI(pathname).toLowerCase(); } catch { p = pathname.toLowerCase(); }
  const [a, b, c, d] = p.split("/").filter(Boolean);
  if (!a) return { type: "home" };
  if (a === "products" && b) return { type: "product", handle: b };
  if (a === "collections" && b && c === "products" && d) return { type: "product", handle: d, collection: b };
  if (a === "collections") return { type: "collection", handle: b || "all" };
  if (a === "pages" && b) return { type: "page", handle: b };
  if (a === "blogs" && b && c === "tagged" && d) return { type: "blog", blog: b };
  if (a === "blogs" && b && c) return { type: "article", blog: b, handle: c };
  if (a === "blogs" && b) return { type: "blog", blog: b };
  if (["cart", "search", "account", "checkout", "thank-you"].includes(a)) return { type: a };   // /account/* too
  if (a === "policies" && b) return { type: "policy", handle: b };
  return { type: "other" };
}

/** Whether the route exists, and the title/description/image for its HTML head. */
async function lookup(db, r, url) {
  switch (r.type) {
    case "home": case "cart": case "search": case "account": case "checkout": case "thank-you":
      return { ok: true, meta: {} };
    case "product": {
      const p = await db.one("products", [eq("handle", r.handle)], ["title", "subtitle", "seoTitle", "seoDescription", "description", "imageUrl", "status", "price", "handle"]);
      if (!p || !["active", "unlisted"].includes(p.status)) return { ok: false };
      const name = p.subtitle ? `${p.title} - ${p.subtitle}` : p.title;
      return { ok: true, meta: { title: p.seoTitle || name, description: p.seoDescription || text(p.description), image: p.imageUrl, type: "product",
        canonical: "/products/" + p.handle, price: p.price, noindex: p.status === "unlisted" } };
    }
    case "collection": {
      if (r.handle === "all") return { ok: true, meta: { title: "Products", canonical: "/collections/all" } };
      const c = await db.one("collections", [eq("handle", r.handle)], ["title", "seoTitle", "seoDescription", "description", "imageUrl", "published"]);
      // Collections the theme builds from tags (no row) still exist on the storefront.
      if (!c) return { ok: true, meta: { title: r.handle.replace(/-/g, " ").replace(/\b\w/g, (x) => x.toUpperCase()), canonical: "/collections/" + r.handle } };
      if (c.published === false) return { ok: false };
      return { ok: true, meta: { title: c.seoTitle || c.title, description: c.seoDescription || text(c.description), image: c.imageUrl, canonical: "/collections/" + r.handle } };
    }
    case "page": case "policy": {
      const pg = await db.one("pages", [eq("handle", r.handle)], ["title", "seoTitle", "seoDescription", "bodyHtml", "published"]);
      if (!pg || pg.published === false) return r.type === "policy" ? { ok: true, meta: { title: r.handle.replace(/-/g, " ") } } : { ok: false };
      return { ok: true, meta: { title: pg.seoTitle || pg.title, description: pg.seoDescription || text(pg.bodyHtml), canonical: url.pathname } };
    }
    case "blog": {
      const a = await db.one("articles", [eq("blogHandle", r.blog)], ["blogTitle"]);
      return a ? { ok: true, meta: { title: a.blogTitle || r.blog, canonical: url.pathname } } : { ok: false };
    }
    case "article": {
      const a = await db.one("articles", [eq("blogHandle", r.blog), eq("handle", r.handle)], ["title", "seoTitle", "seoDescription", "summaryHtml", "bodyHtml", "imageUrl", "published"]);
      if (!a || a.published === false) return { ok: false };
      return { ok: true, meta: { title: a.seoTitle || a.title, description: a.seoDescription || text(a.summaryHtml || a.bodyHtml), image: a.imageUrl, type: "article", canonical: url.pathname } };
    }
    default:
      return { ok: false };
  }
}

const eq = (attribute, value) => ({ method: "equal", attribute, values: [value] });
const text = (html) => (html ? String(html).replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim().slice(0, 300) : "");

/* ---------------- Appwrite (public reads, cached at the edge) ---------------- */

class Store {
  constructor(env, ctx) { this.env = env; this.ctx = ctx; }

  async rows(table, queries, ttl = CACHE_SECONDS) {
    const e = this.env;
    const q = [eq("siteId", e.SITE_ID), ...queries].map((x, i) => `queries[${i}]=${encodeURIComponent(JSON.stringify(x))}`).join("&");
    const url = `${e.APPWRITE_ENDPOINT}/tablesdb/${e.APPWRITE_DATABASE}/tables/${table}/rows?${q}`;
    const cache = caches.default, key = new Request(url);
    let res = await cache.match(key);
    if (!res) {
      res = await fetch(url, { headers: { "X-Appwrite-Project": e.APPWRITE_PROJECT } });
      if (!res.ok) throw new Error(`Appwrite ${res.status} reading ${table}`);
      res = new Response(res.body, res);
      res.headers.set("Cache-Control", `public, max-age=${ttl}`);
      this.ctx.waitUntil(cache.put(key, res.clone()));
    }
    return (await res.json()).rows;
  }

  async one(table, queries, fields) {
    const rows = await this.rows(table, [...queries, { method: "select", values: fields }, { method: "limit", values: [1] }]);
    return rows[0] || null;
  }

  /** The redirect for a path, matched the way yancey.js and the admin store it: lower case, no trailing slash, query kept. */
  async redirect(pathname, search) {
    let base;
    try { base = decodeURI(pathname).toLowerCase(); } catch { base = pathname.toLowerCase(); }
    base = base.replace(/\/{2,}/g, "/");
    if (base.length > 1) base = base.replace(/\/+$/, "");
    const full = search && search.length > 1 ? base + search : base;
    const rows = await this.rows("redirects", [{ method: "equal", attribute: "path", values: full === base ? [base] : [full, base] }, { method: "limit", values: [2] }]);
    const hit = rows.find((r) => r.path === full) || rows[0];
    return hit && hit.target !== base ? hit.target : null;
  }
}

/** Customer sign-in calls (email code) the storefront may make, as "METHOD /path". */
const ACCOUNT_CALLS = new Set(["POST /account/tokens/email", "POST /account/sessions/token", "GET /account", "POST /account/jwts", "DELETE /account/sessions/current"]);

/** /appwrite/v1/*: only the storefront's public table reads, checkout calls and customer sign-in, nothing else.
 *  Sign-in sessions live in an Appwrite cookie that this Worker re-issues for the store's own domain. */
async function appwriteProxy(request, url, env) {
  const rest = url.pathname.slice("/appwrite/v1".length);
  const read = rest.match(/^\/tablesdb\/([^/]+)\/tables\/([^/]+)\/rows$/);
  const exec = rest === "/functions/checkout/executions";
  const account = ACCOUNT_CALLS.has(`${request.method} ${rest}`);
  if (!((request.method === "GET" && read && read[1] === env.APPWRITE_DATABASE && READ_TABLES.has(read[2])) || (request.method === "POST" && exec) || account)) {
    return json({ message: "Not allowed" }, 403);
  }
  const headers = { "X-Appwrite-Project": env.APPWRITE_PROJECT };
  if (request.method === "POST") headers["Content-Type"] = "application/json";
  const ip = request.headers.get("CF-Connecting-IP");
  if (ip) headers["X-Forwarded-For"] = ip;
  const ua = request.headers.get("User-Agent");
  if (ua) headers["User-Agent"] = ua;
  if (account) {
    // Only Appwrite's own session cookies go upstream.
    const cookies = (request.headers.get("Cookie") || "").split(/;\s*/).filter((c) => /^a_session_/.test(c));
    if (cookies.length) headers["Cookie"] = cookies.join("; ");
  }
  const res = await fetch(env.APPWRITE_ENDPOINT + rest + url.search, {
    method: request.method, headers, body: request.method === "POST" ? await request.text() : undefined,
  });
  const out = new Response(read && res.ok ? toEdgeFiles(await res.text(), env) : res.body, res);
  if (read) out.headers.delete("Content-Length");
  out.headers.delete("Set-Cookie");
  out.headers.delete("X-Fallback-Cookies");
  out.headers.set("Cache-Control", "no-store");
  if (account) {
    for (const c of res.headers.getSetCookie ? res.headers.getSetCookie() : []) {
      if (!/^a_session_/.test(c)) continue;
      // Same cookie, scoped to this domain: drop Appwrite's Domain, keep it HTTP-only and secure.
      const parts = c.split(/;\s*/).filter((p) => !/^(domain|samesite|secure|httponly|path)=?/i.test(p));
      out.headers.append("Set-Cookie", [...parts, "Path=/", "HttpOnly", "Secure", "SameSite=Lax"].join("; "));
    }
  }
  return out;
}

/** Appwrite file URLs (…/v1/storage/buckets/<b>/files/<id>/view|preview?project=…) -> this domain's /files/<b>/<id>/<kind>.
 *  `base` makes them absolute (share tags); in theme and product JSON they stay relative to the page's own host. */
const APPWRITE_FILE = /https?:(?:\\?\/){2}[\w.-]*appwrite\.io(?:\\?\/)v1(?:\\?\/)storage(?:\\?\/)buckets(?:\\?\/)([\w-]+)(?:\\?\/)files(?:\\?\/)([\w-]+)(?:\\?\/)(view|preview)(\?[^"'\s)<>\\]*)?/g;
function toEdgeFiles(text, env, base = "") {
  const bucket = env.FILES_BUCKET || "files";
  return String(text).replace(APPWRITE_FILE, (m, b, id, kind, q = "") => {
    if (b !== bucket) return m;
    const keep = new URLSearchParams(q.replace(/&amp;/g, "&"));
    keep.delete("project"); keep.delete("mode");
    const qs = keep.toString();
    const slash = m.includes("\\/") ? "\\/" : "/";
    const path = ["", "files", b, id, kind].join(slash) + (qs ? "?" + qs : "");
    return base ? base.replace(/\/$/, "") + path : path;
  });
}

/* ---------------- Public images and videos: edge cache in front of Appwrite Storage ---------------- */

const FILE_QUERY = new Set(["width", "height", "gravity", "quality", "output", "borderWidth", "borderColor", "borderRadius", "opacity", "rotation", "background"]);
const FILE_TTL = 60 * 60 * 24 * 30;

/** GET /files/<bucket>/<fileId>/<view|preview>: the files bucket's public files, cached for a month.
 *  Only the one public bucket is reachable (never the private deliverables), and failures are never cached. */
async function fileProxy(request, url, env, ctx) {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405 });
  const m = url.pathname.match(/^\/files\/([\w-]+)\/([\w-]{1,64})\/(view|preview)$/);
  if (!m || m[1] !== (env.FILES_BUCKET || "files")) return new Response("Not found", { status: 404 });
  const params = new URLSearchParams();
  for (const k of [...url.searchParams.keys()].sort()) if (FILE_QUERY.has(k)) params.set(k, url.searchParams.get(k));
  const qs = params.toString();
  const key = new Request(`${url.origin}${url.pathname}${qs ? "?" + qs : ""}`);
  const cache = caches.default;
  // match() with the visitor's own request honours Range, which video needs.
  const hit = await cache.match(request.headers.has("Range") ? new Request(key, { headers: { Range: request.headers.get("Range") } }) : key);
  if (hit) return hit;

  // The R2 copy of the files bucket: no Appwrite bandwidth at all. /preview (resized images) and any file
  // that isn't in R2 fall through to Appwrite below.
  if (env.MEDIA && m[3] === "view" && !qs) {
    const obj = await env.MEDIA.get(m[2], { range: request.headers });
    if (obj) {
      const h = new Headers();
      obj.writeHttpMetadata(h);
      h.set("ETag", obj.httpEtag);
      h.set("Accept-Ranges", "bytes");
      h.set("Cache-Control", `public, max-age=${FILE_TTL}, s-maxage=${FILE_TTL}`);
      const partial = request.headers.has("Range") && obj.range && obj.range.length != null;
      if (partial) h.set("Content-Range", `bytes ${obj.range.offset}-${obj.range.offset + obj.range.length - 1}/${obj.size}`);
      h.set("Content-Length", String(partial ? obj.range.length : obj.size));
      const out = new Response(request.method === "HEAD" ? null : obj.body, { status: partial ? 206 : 200, headers: h });
      if (!partial && request.method === "GET") ctx.waitUntil(cache.put(key, out.clone()));
      return out;
    }
  }

  params.set("project", env.APPWRITE_PROJECT);
  const up = await fetch(`${env.APPWRITE_ENDPOINT}/storage/buckets/${m[1]}/files/${m[2]}/${m[3]}?${params}`);
  if (!up.ok) return new Response(up.status === 404 ? "Not found" : "Temporarily unavailable", { status: up.status === 404 ? 404 : 502, headers: { "Cache-Control": "no-store" } });
  const res = new Response(up.body, up);
  for (const h of ["Set-Cookie", "Access-Control-Allow-Origin", "Access-Control-Allow-Credentials", "X-Appwrite-Project"]) res.headers.delete(h);
  res.headers.set("Cache-Control", `public, max-age=${FILE_TTL}, s-maxage=${FILE_TTL}`);
  res.headers.set("Accept-Ranges", "bytes");
  if (request.method === "GET") ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}

const json = (body, status) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/* ---------------- HTML head ---------------- */

function injectMeta(res, meta = {}, url, env, ok, brand = {}) {
  const store = env.STORE_NAME;
  const title = !ok ? `404 Not Found – ${store}` : meta.title ? `${meta.title} – ${store}` : null;
  const canonical = `https://${env.CANONICAL_HOST}${meta.canonical || (url.pathname === "/" ? "/" : url.pathname)}`;
  // Branding (admin: Content → Branding) fills in what a page doesn't set itself.
  meta = { ...meta, description: meta.description || brand.shareDescription, image: meta.image || brand.ogImage };
  const shareTitle = !meta.title && brand.shareTitle ? brand.shareTitle : null;
  const tags = [
    brand.favicon && `<link rel="icon" href="${attr(toEdgeFiles(brand.favicon, env))}">`,
    brand.appleTouchIcon && `<link rel="apple-touch-icon" href="${attr(toEdgeFiles(brand.appleTouchIcon, env))}">`,
    /^#[0-9a-f]{6}$/i.test(brand.themeColor || "") && `<meta name="theme-color" content="${attr(brand.themeColor)}">`,
    `<link rel="canonical" href="${attr(canonical)}">`,
    `<meta property="og:site_name" content="${attr(store)}">`,
    `<meta property="og:url" content="${attr(canonical)}">`,
    `<meta property="og:type" content="${meta.type || "website"}">`,
    (title || shareTitle) && `<meta property="og:title" content="${attr(meta.title || shareTitle || title)}">`,
    meta.description && `<meta property="og:description" content="${attr(meta.description)}">`,
    meta.image && `<meta property="og:image" content="${attr(toEdgeFiles(meta.image, env, "https://" + env.CANONICAL_HOST))}">`,
    meta.image ? `<meta name="twitter:card" content="summary_large_image">` : `<meta name="twitter:card" content="summary">`,
    meta.price != null && `<meta property="og:price:amount" content="${attr(Number(meta.price).toFixed(2))}"><meta property="og:price:currency" content="USD">`,
    (!ok || meta.noindex || url.hostname !== env.CANONICAL_HOST) && `<meta name="robots" content="noindex">`,
  ].filter(Boolean).join("\n  ");

  return new HTMLRewriter()
    .on("title", { element(el) { if (title) el.setInnerContent(title); else if (shareTitle) el.setInnerContent(shareTitle); } })
    .on('meta[name="description"]', { element(el) { if (meta.description) el.setAttribute("content", meta.description); } })
    .on("head", { element(el) { el.append("\n  " + tags + "\n", { html: true }); } })
    .transform(res);
}

const attr = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
