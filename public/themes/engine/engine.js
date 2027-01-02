/*!
 * Sellify theme engine: renders a theme's JSON templates into a storefront.
 *
 * A theme is a folder with theme.json (fonts, colors, header, footer), templates/*.json
 * (index.json, product.json, product.<suffix>.json, ...) and an index.html that loads this
 * file. Products, collections, cart and checkout come from Sellify through yancey.js.
 *
 * Routes (Shopify's): /  /products/<handle>  /collections/<handle>  /collections/<c>/products/<handle>
 *   /pages/<handle>  /blogs/<blog>  /blogs/<blog>/tagged/<tag>  /blogs/<blog>/<article>  /search?q=  /cart
 *   /policies/<handle>  — anything else follows the store's URL redirects, else shows "page not found".
 * On the store's own domain these are real paths (the host serves index.html for every
 * path). Inside the Sellify dashboard (preview) the route travels in ?page=… instead.
 */
(function () {
  "use strict";
  var me = document.currentScript;
  var params = new URLSearchParams(location.search);
  var root = document.documentElement;
  var THEME = new URL(root.dataset.themeRoot || "./", location.href);   // folder holding theme.json
  var preview = params.has("page") || params.has("preview") || /\/themes\//.test(location.pathname);
  var state = { theme: null, cfg: null, products: null, cache: {} };
  // Inside the dashboard's theme editor (same origin, framed) the design arrives by message; see editor.js.
  var editing = params.has("editor") && window.parent !== window;
  // The dashboard's SEO page editor shows unsaved changes: it frames this page (same origin) and leaves the row in window.__pageDraft.
  // On a store's own domain the parent is never readable, so nothing outside the dashboard can use this.
  function draftFor(path, kind) {
    if (!preview || !params.has("draft") || window.parent === window) return null;
    try { var d = window.parent.__pageDraft; return d && d.path === path && d.kind === kind ? JSON.parse(JSON.stringify(d.row)) : null; } catch (e) { return null; }
  }
  var paths = null;   // editor only: block object -> its path inside the section
  var mark = function (n) { var p = paths && paths.get(n); return p ? ' data-e="' + attr(p) + '" data-k="item"' : ""; };
  var BLANK = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><rect width="160" height="90" fill="#8d9390" opacity=".35"/><g fill="none" stroke="#fff" stroke-width="2"><rect x="62" y="28" width="36" height="28" rx="3"/><path d="m64 52 10-10 8 8 5-5 9 9"/></g></svg>');

  /* ---------------- helpers ---------------- */
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var attr = esc;
  function styleOf(vars, extra) {
    var out = [];
    Object.keys(vars || {}).forEach(function (k) { if (k.indexOf("--") === 0) out.push(k + ":" + vars[k]); });
    if (extra) out.push(extra);
    return out.length ? ' style="' + attr(out.join(";")) + '"' : "";
  }
  function money(n) {
    var cur = (state.cfg && state.cfg.currency) || "USD";
    try { return new Intl.NumberFormat("en-US", { style: "currency", currency: cur }).format(Number(n) || 0); } catch (e) { return "$" + (Number(n) || 0).toFixed(2); }
  }
  /** Turn a storefront path into a link that works here (real path, or ?page= in preview). */
  function href(path) {
    if (!path || /^(https?:|mailto:|tel:|#)/.test(path)) return path || "#";
    if (!preview) return path;
    var q = new URLSearchParams(location.search);
    q.set("page", path);
    return location.pathname + "?" + q.toString();
  }
  function route() {
    if (preview) return params.get("page") || "/";
    var base = (state.cfg && state.cfg.basePath) || "/";
    var p = location.pathname;
    return "/" + (p.indexOf(base) === 0 ? p.slice(base.length) : p).replace(/^\/+/, "");
  }
  async function getJSON(url) {
    var res = await fetch(url, preview ? { cache: "no-cache" } : {});   // live: lets the browser use what the page preloaded
    if (!res.ok) throw new Error(res.status + " " + url);
    return res.json();
  }
  function icon(name) {
    var p = {
      search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
      account: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
      cart: '<path d="M5 8h14l-1 12H6L5 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
      menu: '<path d="M4 7h16M4 12h16M4 17h10"/>',
      close: '<path d="M6 6l12 12M18 6 6 18"/>',
      caret: '<path d="m6 9 6 6 6-6"/>',
      plus: '<path d="M12 5v14M5 12h14"/>',
      prev: '<path d="m15 6-6 6 6 6"/>',
      next: '<path d="m9 6 6 6-6 6"/>',
      bag: '<path d="M5 8h14l-1 12H6L5 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/><path d="m9.5 14 2 2 3.5-3.5"/>',
    }[name] || "";
    return '<svg class="i i-' + name + '" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + p + "</svg>";
  }

  /* ---------------- images ---------------- */
  // Uploads are often several megabytes. On the store's own domain its Worker serves resized WebP copies (see worker.js);
  // blog images still on Shopify's CDN resize with ?width=. Anything else is used as it is.
  var WIDTHS = [400, 800, 1600];
  function sized(src, w) {
    var m = String(src || "").match(/^(\/files\/[\w-]+\/[\w-]+)\/view$/);
    if (m) return m[1] + "/preview?width=" + w;
    if (/^https:\/\/cdn\.shopify\.com\/[^?]+\.(png|jpe?g|webp)(\?|$)/i.test(src)) return src + (src.indexOf("?") < 0 ? "?" : "&") + "width=" + w;
    return null;
  }
  /** src (and srcset) attributes for an image shown at `sizes`, a CSS sizes value. */
  function pic(src, sizes) {
    if (!sized(src, 800)) return 'src="' + attr(src) + '"';
    return 'src="' + attr(sized(src, 800)) + '" srcset="' + WIDTHS.map(function (w) { return attr(sized(src, w)) + " " + w + "w"; }).join(", ") + '" sizes="' + sizes + '"';
  }
  var HALF = "(max-width: 989px) 100vw, 50vw", CARD = "(max-width: 989px) 50vw, 25vw";
  /** Pages and posts: the same for images inside the merchant's own text. */
  function lighten(html) {
    return String(html || "").replace(/<img\b[^>]*>/gi, function (tag) {
      var m = tag.match(/\ssrc=(["'])(.*?)\1/i), src = m && m[2].replace(/&amp;/g, "&");
      if (!m || /\ssrcset=/i.test(tag) || !sized(src, 800)) return tag;
      return tag.replace(m[0], " " + pic(src, "(max-width: 800px) 100vw, 800px") + (/\sloading=/i.test(tag) ? "" : ' loading="lazy"'));
    });
  }

  /* ---------------- data ---------------- */
  function loadScript(src, data) {
    return new Promise(function (ok, fail) {
      var s = document.createElement("script");
      s.src = src;
      Object.keys(data || {}).forEach(function (k) { if (data[k]) s.dataset[k] = data[k]; });
      s.onload = ok; s.onerror = function () { fail(new Error("Could not load " + src)); };
      document.head.appendChild(s);
    });
  }
  var hasStore = function () { return !!(window.Yancey && state.cfg.project && state.cfg.site); };
  async function allProducts() {
    if (state.products) return state.products;
    try { state.products = hasStore() ? await Yancey.products() : []; }
    catch (e) { console.error("Could not load products:", e); state.products = []; }
    return state.products;
  }
  async function productByHandle(h) {
    if (state.cache[h] !== undefined) return state.cache[h];
    var list = await allProducts();
    var p = list.find(function (x) { return x.handle === h || x.$id === h; });
    if (!p && hasStore()) p = await Yancey.product(h).catch(function () { return null; });
    return (state.cache[h] = p || null);
  }
  var imagesOf = function (p) {
    var imgs = (p.images || []).map(function (i) { return typeof i === "string" ? { src: i } : i; }).filter(function (i) { return i && i.src; });
    if (!imgs.length && p.imageUrl) imgs = [{ src: p.imageUrl, alt: p.title }];
    return imgs;
  };
  var onSale = function (p) { return p.compareAtPrice && p.compareAtPrice > p.price; };

  /** Products for a collection handle: a Sellify collection if one exists, else matched by tag / type / software. */
  async function collectionProducts(handle) {
    if (hasStore()) {
      try { var c = await Yancey.collection(handle); if (c.products.length) return c; } catch (e) { /* no such collection */ }
    }
    var list = await allProducts();
    var rule = (state.theme.collections || {})[handle] || {};
    var title = rule.title || handle.replace(/-/g, " ").replace(/\b\w/g, function (c) { return c.toUpperCase(); });
    var words = (rule.match || [handle.replace(/^adobe-/, "").replace(/-/g, " ")]).map(function (w) { return w.toLowerCase(); });
    var matches = list.filter(function (p) {
      if (p.status === "unlisted") return false;   // like Shopify: reachable by URL only
      if (handle === "all") return true;
      if (handle === "sale") return onSale(p);
      if (handle === "free") return Number(p.price) === 0;
      var hay = [p.productType, p.title].concat(p.tags || []).join(" ").toLowerCase();
      return words.some(function (w) { return hay.indexOf(w) >= 0; });
    });
    return { title: title, description: rule.description || "", products: matches };
  }

  /* ---------------- blocks ---------------- */
  function align(node) {
    var s = node.style || {};
    var dir = s["--flex-direction"] || "column";
    var h = s["--horizontal-alignment"] || "", v = s["--vertical-alignment"] || "";
    var vm = s["--vertical-alignment-mobile"] || v;
    var row = dir.indexOf("row") === 0;
    var css = "--jc:" + ((row ? h : v) || "flex-start") + ";--ai:" + ((row ? v : h) || "stretch");
    // On phones a "mobile column" row stacks; then horizontal alignment drives align-items.
    css += ";--jc-m:" + ((node.mobileColumn ? vm : (row ? h : vm)) || "flex-start") + ";--ai-m:" + ((node.mobileColumn || !row ? h : vm) || "stretch");
    return css;
  }
  function sizeClass(node) {
    var s = node.style || {}, sizes = node.sizes || [], w = s["--size-style-width"];
    if (sizes.indexOf("width-fit-content") >= 0 || w === "fit-content") return " w-fit";
    if (sizes.indexOf("width-custom") >= 0 || (w && w !== "100%" && w !== "fill")) return " w-custom";
    if (sizes.indexOf("width-fill") >= 0 || w === "100%") return " w-fill";
    return "";
  }
  function bgMedia(bg) {
    if (!bg) return "";
    var m = bg.video
      ? '<video class="bg-media" src="' + attr(bg.video) + '" poster="' + attr(bg.poster || "") + '" data-autoplay preload="none" muted loop playsinline></video>'
      : '<img class="bg-media" ' + pic(bg.image, "100vw") + ' alt="" loading="lazy">';
    return m + (bg.overlay ? overlay(bg.overlay) : "");
  }
  function overlay(o) {
    if (!o) return "";
    return '<div class="overlay overlay--' + (o.kind || "solid") + '"' + styleOf(o) + "></div>";
  }

  function block(n, ctx) {
    if (!n || n.hidden) return "";
    if (Array.isArray(n)) return n.map(function (x) { return block(x, ctx); }).join("");
    var html = blockHTML(n, ctx), p = paths && paths.get(n);
    if (!p) return html;
    // Editor: label the block's own element, so the page lays out exactly as it does on the live store.
    var at = ' data-e="' + attr(p) + '" data-k="' + attr(n.t) + '"';
    if (n.t === "buy" || n.t === "html" || !/^<[a-z][\w-]*[\s>]/i.test(html)) return '<div class="e-wrap"' + at + ">" + (html || '<span class="e-empty">' + esc(n.t === "variants" ? "Options show here when a product has them" : "Empty " + n.t) + "</span>") + "</div>";
    return html.replace(/^<[a-z][\w-]*/i, function (m) { return m + at; });
  }
  function blockHTML(n, ctx) {
    switch (n.t) {
      case "group": {
        var tag = n.href ? "a" : "div";
        var cls = "g" + sizeClass(n) + (n.mobileColumn ? " m-col" : "") + (n.bg ? " has-bg" : "") + (n.scheme ? " " + n.scheme + " scheme" : "") + ((n.sizes || []).indexOf("height-fill") >= 0 ? " h-fill" : "");
        var gs = n.style || {}, mid = gs["--horizontal-alignment"] === "center", rowed = String(gs["--flex-direction"] || "").indexOf("row") === 0;
        if (mid && !rowed) cls += " g--center"; else if (mid && n.mobileColumn) cls += " g--center-m";   // centred text stays centred when it wraps
        return "<" + tag + ' class="' + cls + '"' + (n.href ? ' href="' + attr(href(n.href)) + '"' : "") + styleOf(n.style, align(n)) + ">" + bgMedia(n.bg) + block(n.children, ctx) + "</" + tag + ">";
      }
      case "text":
        return '<div class="t t-' + n.cls + sizeClass(n) + '"' + styleOf(n.style) + ">" + linkify(n.html) + "</div>";
      case "title": {
        var p = ctx.product;
        return '<div class="t t-' + (n.cls || "h1") + '"' + styleOf(n.style) + "><h1>" + esc(p ? p.title : "") + "</h1></div>";
      }
      case "description":
        return '<div class="t t-rte product-description"' + styleOf(n.style) + ">" + linkify(lighten(ctx.product && ctx.product.description)) + "</div>";
      case "price":
        return '<div class="price-block"' + styleOf(n.style) + ' data-price>' + priceHTML(ctx.product, ctx.variant) + "</div>";
      case "buy":
        return buyBlock(ctx);
      case "variants":
        ctx.pickerShown = true;
        return variantPicker(ctx.product);
      case "button":
        return '<a class="btn btn--' + n.variant + sizeClass(n) + '" href="' + attr(href(n.href)) + '"' + styleOf(n.style) + ">" + esc(n.label) + "</a>";
      case "image": {
        var src = n.image, alt = n.alt || "";
        if (n.dynamic === "featured" && ctx.product) { var f = imagesOf(ctx.product)[0]; if (f) { src = f.src; alt = f.alt || ctx.product.title; } }
        if (!src) { if (!editing) return ""; src = BLANK; }
        var img = '<img ' + pic(src, HALF) + ' alt="' + attr(alt) + '" loading="lazy">', mcls = "media-block" + (n.dynamic === "featured" && ctx.product ? " media-block--featured" : "") + sizeClass(n);
        return (n.href ? '<a class="' + mcls + '" href="' + attr(href(n.href)) + '"' : '<div class="' + mcls + '"') + styleOf(n.style) + ">" + img + (n.href ? "</a>" : "</div>");
      }
      case "video":
        if (!n.video) return editing ? '<div class="media-block' + sizeClass(n) + '"' + styleOf(n.style) + '><img src="' + BLANK + '" alt=""></div>' : "";
        return '<div class="media-block' + sizeClass(n) + '"' + styleOf(n.style) + '><video src="' + attr(n.video) + '" poster="' + attr(n.poster || "") + '" data-autoplay preload="none" muted loop playsinline></video></div>';
      case "icon":
        if (!n.src && !editing) return "";
        return '<div class="icon-block"><img src="' + attr(n.src || BLANK) + '" alt="" loading="lazy"' + styleOf(n.style) + "></div>";
      case "logo":
        return '<a class="logo-block" href="' + attr(href("/")) + '"><img src="' + attr(state.theme.logo) + '" alt="' + attr(state.theme.name) + '"></a>';
      case "accordion":
        return '<div class="accordion' + (n.plus ? " accordion--plus" : "") + (n.dividers !== false ? " accordion--dividers" : "") + '"' + styleOf(n.style) + ">" +
          n.items.map(function (it) {
            return "<details" + mark(it) + (it.open ? " open" : "") + "><summary><span>" + esc(it.title) + "</span>" + icon(n.plus ? "plus" : "caret") + '</summary><div class="details-content">' + block(it.children, ctx) + "</div></details>";
          }).join("") + "</div>";
      case "compare":
        if (!n.before || !n.after) { if (!editing) return ""; n = { style: n.style, before: n.before || BLANK, after: n.after || BLANK }; }
        return '<div class="compare"' + styleOf(n.style) + ' data-compare><img src="' + attr(n.before) + '" alt="Before"><div class="compare__after"><img src="' + attr(n.after) + '" alt="After"></div><div class="compare__handle" role="slider" tabindex="0" aria-label="Before and after" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50"></div></div>';
      case "jumbo":
        return '<div class="jumbo" data-jumbo' + styleOf(n.style) + "><span>" + esc(n.text) + "</span></div>";
      case "html":
        return (n.css ? "<style>" + n.css + "</style>" : "") + n.html;
      default:
        return "";
    }
  }
  function linkify(html) {   // internal links inside rich text follow the preview's routing
    if (!preview || !html) return html || "";
    return html.replace(/href="(\/[^"]*)"/g, function (_, p) { return 'href="' + attr(href(p)) + '"'; });
  }
  function priceHTML(p, v) {
    if (!p) return "";
    var price = v ? v.price : p.price, cmp = v ? (v.compareAtPrice != null ? v.compareAtPrice : p.compareAtPrice) : p.compareAtPrice;
    var sale = cmp && cmp > price;
    return '<span class="price">' + (Number(price) === 0 ? "Free" : money(price)) + "</span>" + (sale ? ' <s class="compare-at">' + money(cmp) + "</s>" : "");
  }
  function buyBlock(ctx) {
    var p = ctx.product;
    if (!p) return "";
    var picker = ctx.pickerShown ? "" : variantPicker(p);
    // Free downloads: no cart and no payment, just the email to send it to.
    if (Number(p.price) === 0 && !(p.variants || []).some(function (v) { return Number(v.price) > 0; })) {
      return picker + '<form class="free-form" data-free="' + attr(p.$id) + '"><label for="free-email">Where should we send your free download?</label>' +
        '<div class="free-form__row"><input id="free-email" type="email" name="email" required autocomplete="email" placeholder="you@example.com">' +
        '<button type="submit" class="btn btn--primary">Get free download</button></div><p class="free-form__err" role="alert"></p></form>';
    }
    return picker + '<div class="buy-buttons"><button type="button" class="btn btn--primary btn--atc" data-add="' + attr(p.$id) + '">' + icon("cart") + "<span>Add to cart</span></button>" + '<button type="button" class="btn btn--secondary btn--buynow" data-buynow="' + attr(p.$id) + '">Buy now</button></div>';
  }

  function variantPicker(p) {
    var vs = ((p && p.variants) || []).filter(function (v) { return v.title && v.title !== "Default Title"; });
    if (vs.length < 2) return "";
    return '<div class="variant-picker"><span class="variant-picker__label">' + esc(Object.keys(vs[0].options || { Option: 1 })[0]) + '</span><div class="variant-picker__opts">' +
      vs.map(function (v, i) { return '<button type="button" class="variant' + (i === 0 ? " is-selected" : "") + '" data-variant="' + attr(v.id) + '">' + esc(v.title) + "</button>"; }).join("") + "</div></div>";
  }

  /** <form data-waitlist="name">: an email field, a button and a .free-form__err line; the thank-you replaces the form. */
  async function joinWaitlist(f) {
    if (!window.Yancey || !Yancey.waitlist) return;
    var b = f.querySelector("button"), err = f.querySelector(".free-form__err"), label = b.textContent;
    b.disabled = true; b.textContent = "Joining…"; err.textContent = "";
    try {
      await Yancey.waitlist(f.dataset.waitlist, f.email.value.trim(), f.website && f.website.value);
      window.dispatchEvent(new CustomEvent("mb:waitlist", { detail: { list: f.dataset.waitlist } }));
      document.querySelectorAll('form[data-waitlist="' + f.dataset.waitlist + '"]').forEach(function (x) {
        var done = document.createElement("p");
        done.className = "waitlist-done"; done.textContent = "You’re on the list. We’ll email you when the beta is ready.";
        if (x === f) { done.setAttribute("role", "status"); done.tabIndex = -1; }
        x.replaceWith(done);
        if (x === f) done.focus({ preventScroll: true });
      });
    } catch (x) { b.disabled = false; b.textContent = label; err.textContent = x.message; }
  }

  /* ---------------- product cards ---------------- */
  function card(p) {
    var imgs = imagesOf(p);
    return '<div class="card"><a class="card__media" href="' + attr(href("/products/" + (p.handle || p.$id))) + '">' +
      (imgs[0] ? '<img ' + pic(imgs[0].src, CARD) + ' alt="' + attr(imgs[0].alt || p.title) + '" loading="lazy">' : '<div class="card__placeholder"></div>') +
      (onSale(p) ? '<span class="badge">Sale</span>' : "") + "</a>" +
      '<a class="card__title" href="' + attr(href("/products/" + (p.handle || p.$id))) + '">' + esc(p.title) + "</a>" +
      '<div class="card__price">' + priceHTML(p) + "</div></div>";
  }
  function cardRow(list, carousel) {
    if (!list.length) return '<p class="empty">No products yet.</p>';
    return '<div class="' + (carousel ? "carousel" : "grid") + '" ' + (carousel ? "data-carousel" : "") + ">" + list.map(card).join("") + "</div>" +
      (carousel ? '<div class="carousel__nav"><button type="button" data-dir="-1" aria-label="Previous">' + icon("prev") + '</button><button type="button" data-dir="1" aria-label="Next">' + icon("next") + "</button></div>" : "");
  }

  /* ---------------- sections ---------------- */
  async function section(s, ctx) {
    if (s.hidden) return "";
    var open = '<section class="sec sec--' + s.type + " " + (s.scheme || "scheme-1") + ' scheme" id="' + attr(s.id) + '"' + styleOf(s.style) + ">";
    switch (s.type) {
      case "hero": {
        var media = (s.media || []).map(function (m) {
          var vis = m.desktop && !m.mobile ? " only-desktop" : m.mobile && !m.desktop ? " only-mobile" : "";
          return '<div class="hero__media' + vis + '">' + (m.video
            ? '<video src="' + attr(m.video) + '" poster="' + attr(m.poster || "") + '" data-autoplay preload="none" muted loop playsinline></video>'
            : '<img ' + pic(m.image || BLANK, "100vw") + ' alt="' + attr(m.alt || "") + '"' + (ctx.first ? "" : ' loading="lazy"') + ">") + "</div>";
        }).join("");
        ctx.first = false;
        return open + (s.href ? '<a class="hero__link" href="' + attr(href(s.href)) + '" aria-label="Open"></a>' : "") + '<div class="hero__media-grid">' + media + overlay(s.overlay) + '</div><div class="hero__content page-width"' + styleOf(s.style) + ">" + block(s.content, ctx) + "</div></section>";
      }
      case "marquee": {
        var items = block(s.items, ctx);
        return open + '<div class="marquee"><div class="marquee__track"><div class="marquee__items">' + items + '</div><div class="marquee__items" aria-hidden="true">' + items + "</div></div></div></section>";
      }
      case "section":
        return open + bgMedia(s.bg) + '<div class="sec__inner' + (s.full ? " full-width" : " page-width") + '">' + block(s.content, ctx) + "</div></section>";
      case "product-list": {
        var list = s.collection ? (await collectionProducts(s.collection)).products.slice(0, s.limit || 12) : [];   // a whole collection, or hand-picked products
        for (var i = 0; !s.collection && i < (s.products || []).length; i++) { var p = await productByHandle(s.products[i]); if (p) list.push(p); }
        return open + '<div class="page-width">' + (s.header ? block(s.header, ctx) : "") + cardRow(list, s.carousel) + "</div></section>";
      }
      case "collection-list":
        return open + '<div class="page-width"><div class="collections collections--' + s.variant + '">' + s.items.map(function (c) {
          return '<a class="collection-card"' + mark(c) + styleOf(s.cardStyle) + ' href="' + attr(href(c.href)) + '">' + (c.image ? '<img ' + pic(c.image, CARD) + ' alt="' + attr(c.title) + '" loading="lazy">' : "") +
            (c.showTitle !== false && !c.image ? "<span>" + esc(c.title) + "</span>" : '<span class="visually-hidden">' + esc(c.title) + "</span>") + "</a>";
        }).join("") + "</div></div></section>";
      case "layered-slideshow":
        return open + '<div class="page-width"><div class="layered" data-layered>' + s.slides.map(function (sl, i) {
          return '<div' + mark(sl) + ' class="layered__slide' + (i === 0 ? " is-active" : "") + '" data-i="' + i + '">' + bgMedia(sl.bg) + '<div class="layered__shade"></div><div class="layered__content">' + block(sl.content, ctx) + '</div><button type="button" class="layered__tab" aria-label="Show slide ' + (i + 1) + '">' + icon("plus") + "</button></div>";
        }).join("") + "</div></div></section>";
      case "blog-posts":
        var posts = s.posts || [];
        if (s.blog && hasStore()) {   // the newest posts of a blog, instead of a fixed list
          var bl = await Yancey.blog(s.blog).catch(function () { return null; });
          if (bl && bl.articles.length) posts = bl.articles.slice(0, s.limit || 3).map(function (a) {
            return { title: a.title, image: a.imageUrl, href: "/blogs/" + a.blogHandle + "/" + a.handle, meta: [a.publishedAt && fmtDate(a.publishedAt), a.author].filter(Boolean) };
          });
        }
        return open + '<div class="page-width">' + (s.header ? block(s.header, ctx) : "") + '<div class="posts">' + posts.map(function (p) {
          var link = href(p.href);
          return '<a class="post"' + mark(p) + ' href="' + attr(link) + '">' + (p.image ? '<img ' + pic(p.image, CARD) + ' alt="" loading="lazy">' : "") + "<h3>" + esc(p.title) + '</h3><p class="post__meta">' + esc((p.meta || []).join(" | ")) + "</p></a>";
        }).join("") + "</div></div></section>";
      case "main-product":
        return open + mainProduct(s, ctx) + "</section>";
      case "product-recommendations": {
        var all = await allProducts(), me = ctx.product;
        var related = all.filter(function (p) { return !me || (p.$id !== me.$id && (p.productType === me.productType || (p.tags || []).some(function (t) { return (me.tags || []).indexOf(t) >= 0; }))); }).slice(0, 4);
        if (related.length < 4) related = related.concat(all.filter(function (p) { return (!me || p.$id !== me.$id) && related.indexOf(p) < 0; }).slice(0, 4 - related.length));
        return open + '<div class="page-width"><h3 class="rec__title">' + esc(s.heading || "You may also like") + "</h3>" + cardRow(related, false) + "</div></section>";
      }
      case "slideshow":
        return open + '<div class="slideshow" data-slideshow>' + s.slides.map(function (sl, i) {
          return '<div' + mark(sl) + ' class="slideshow__slide' + (i === 0 ? " is-active" : "") + '">' + bgMedia(sl.bg) + '<div class="page-width slideshow__content">' + block(sl.content, ctx) + "</div></div>";
        }).join("") + (s.slides.length > 1 ? '<div class="slideshow__nav"><button type="button" data-dir="-1">' + icon("prev") + '</button><button type="button" data-dir="1">' + icon("next") + "</button></div>" : "") + "</div></section>";
      case "media-with-content":
        return open + '<div class="page-width mwc mwc--' + (s.mediaPosition || "left") + '"><div class="mwc__media">' + bgMedia(s.media) + '</div><div class="mwc__content">' + block(s.content, ctx) + "</div></div></section>";
      case "custom":
        return s.html || "";   // the merchant's own section markup, with its own styles
      case "collection":
        return open + await collectionPage(ctx.collection) + "</section>";
      default:
        return "";
    }
  }

  function mainProduct(s, ctx) {
    var p = ctx.product, g = s.gallery || {}, imgs = imagesOf(p);
    var gallery;
    if (g.layout === "carousel") {
      gallery = '<div class="gallery gallery--carousel" data-gallery><div class="gallery__stage">' +
        imgs.map(function (im, i) { return '<div class="gallery__slide' + (i === 0 ? " is-active" : "") + '"><img ' + pic(im.src, HALF) + ' alt="' + attr(im.alt || p.title) + '"' + (i ? ' loading="lazy"' : "") + "></div>"; }).join("") +
        (imgs.length > 1 ? '<button type="button" class="gallery__arrow gallery__arrow--prev" data-dir="-1" aria-label="Previous image">' + icon("prev") + '</button><button type="button" class="gallery__arrow gallery__arrow--next" data-dir="1" aria-label="Next image">' + icon("next") + "</button>" : "") + "</div>" +
        (g.thumbnails && imgs.length > 1 ? '<div class="gallery__thumbs">' + imgs.map(function (im, i) { return '<button type="button" class="' + (i === 0 ? "is-active" : "") + '" data-i="' + i + '"><img src="' + attr(sized(im.src, 400) || im.src) + '" alt="" loading="lazy"></button>'; }).join("") + "</div>" : "") + "</div>";
    } else {
      gallery = '<div class="gallery gallery--grid" style="--cols:' + (g.columns || 2) + '">' + imgs.map(function (im, i) { return '<div class="gallery__cell"><img ' + pic(im.src, "(max-width: 749px) 86vw, 25vw") + ' alt="' + attr(im.alt || p.title) + '"' + (i ? ' loading="lazy"' : "") + "></div>"; }).join("") + "</div>";
    }
    return '<div class="page-width product product--media-' + (s.mediaPosition || "left") + " product--" + (s.split || "half") + '" data-product="' + attr(p.$id) + '">' +
      '<div class="product__media"' + styleOf(g.style) + ">" + gallery + '</div><div class="product__details">' + block(s.details, ctx) + "</div></div>";
  }

  async function collectionPage(c) {
    return '<div class="page-width"><h1 class="collection__title">' + esc(c.title) + "</h1>" + (c.description ? '<div class="t t-rte">' + c.description + "</div>" : "") + cardRow(c.products, false) + "</div>";
  }

  /* ---------------- header, footer, cart ---------------- */
  function header(transparent) {
    var t = state.theme, h = t.header || {};
    function item(m) {
      if (m.children && m.children.length) {
        return '<li class="nav__item has-sub"><button type="button" class="nav__link" aria-expanded="false">' + esc(m.title) + '</button><div class="mega"><div class="mega__inner page-width">' +
          m.children.map(function (c) {
            return '<div class="mega__col"><a class="mega__heading" href="' + attr(href(c.href)) + '">' + esc(c.title) + "</a>" +
              (c.children || []).map(function (cc) { return '<a href="' + attr(href(cc.href)) + '">' + esc(cc.title) + "</a>"; }).join("") + "</div>";
          }).join("") + "</div></div></li>";
      }
      var active = route() === m.href ? " is-active" : "";
      return '<li class="nav__item"><a class="nav__link' + active + '" href="' + attr(href(m.href)) + '">' + esc(m.title) + "</a></li>";
    }
    var drawer = (h.menu || []).map(function (m) {
      if (!m.children) return '<a href="' + attr(href(m.href)) + '">' + esc(m.title) + "</a>";
      return "<details><summary>" + esc(m.title) + icon("caret") + "</summary>" + m.children.map(function (c) {
        return '<a class="sub" href="' + attr(href(c.href)) + '">' + esc(c.title) + "</a>" + (c.children || []).map(function (cc) { return '<a class="sub2" href="' + attr(href(cc.href)) + '">' + esc(cc.title) + "</a>"; }).join("");
      }).join("") + "</details>";
    }).join("");
    return '<header class="site-header ' + (h.scheme || "scheme-2") + " scheme" + (transparent ? " is-transparent" : "") + '"><div class="site-header__row page-width">' +
      '<button type="button" class="hdr-icon only-mobile" data-open="menu" aria-label="Menu">' + icon("menu") + "</button>" +
      '<button type="button" class="hdr-icon only-mobile" data-open="search" aria-label="Search">' + icon("search") + "</button>" +
      '<a class="logo" href="' + attr(href("/")) + '"><img src="' + attr(t.logo) + '" alt="' + attr(t.name) + '"></a>' +
      '<nav class="nav only-desktop" aria-label="Main"><ul>' + (h.menu || []).map(item).join("") + "</ul></nav>" +
      '<div class="hdr-actions"><button type="button" class="hdr-icon only-desktop" data-open="search" aria-label="Search">' + icon("search") + "</button>" +
      '<a class="hdr-icon" href="' + attr(href(hasStore() ? "/account" : h.accountUrl || "#")) + '" aria-label="Account">' + icon("account") + "</a>" +
      '<button type="button" class="hdr-icon cart-btn" data-open="cart" aria-label="Cart">' + icon("cart") + '<span class="cart-count" data-cart-count hidden></span></button></div></div>' +
      '<div class="menu-drawer scheme-1 scheme" data-drawer="menu"><button type="button" class="hdr-icon drawer-close" data-close aria-label="Close">' + icon("close") + "</button><nav>" + drawer + "</nav></div></header>";
  }
  function footer() {
    var f = state.theme.footer || {}, year = new Date().getFullYear();
    return '<footer class="site-footer"><div class="footer ' + (f.scheme || "scheme-2") + ' scheme"><div class="page-width footer__cols" style="--cols:' + (f.menus || []).length + '">' +
      (f.menus || []).map(function (m) {
        return '<div class="footer__col"><h2>' + esc(m.title) + "</h2><ul>" + m.links.map(function (l) { return '<li><a href="' + attr(href(l.href)) + '">' + esc(l.title) + "</a></li>"; }).join("") + "</ul></div>";
      }).join("") + "</div></div>" +
      '<div class="footer-utils ' + (f.utilitiesScheme || "scheme-1") + ' scheme"><div class="page-width footer-utils__row"><span>© ' + year + ' <a href="' + attr(href("/")) + '">' + esc(f.copyright || state.theme.name) + "</a></span>" +
      (f.policies && f.policies.length ? '<details class="policies"><summary>Terms and Policies</summary><div>' + f.policies.map(function (l) { return '<a href="' + attr(href(l.href)) + '">' + esc(l.title) + "</a>"; }).join("") + "</div></details>" : "") +
      "<span></span></div></div></footer>";
  }
  function cartDrawer() {
    return '<div class="drawer-backdrop" data-close></div><aside class="cart-drawer scheme-1 scheme" data-drawer="cart" aria-label="Cart"><div class="cart-drawer__head"><h2>Cart</h2><button type="button" class="hdr-icon" data-close aria-label="Close">' + icon("close") + '</button></div><div class="cart-drawer__body" data-cart-body></div></aside>' +
      '<div class="search-panel scheme-1 scheme" data-drawer="search"><div class="page-width"><input type="search" placeholder="Search" aria-label="Search" data-search><button type="button" class="hdr-icon" data-close aria-label="Close">' + icon("close") + '</button></div><div class="page-width search-results" data-search-results></div></div>';
  }
  var paypalOn;
  function paypalEnabled() {
    if (!paypalOn) paypalOn = (window.Yancey && Yancey.config ? Yancey.config() : Promise.resolve({})).then(function (c) { return !!(c && c.paypal); }, function () { return false; });
    return paypalOn;
  }
  async function renderCart() {
    var body = document.querySelector("[data-cart-body]");
    if (!body || !window.Yancey) return;
    var items = Yancey.cart.items(), list = await allProducts();
    var count = Yancey.cart.count();
    document.querySelectorAll("[data-cart-count]").forEach(function (b) { b.textContent = count; b.hidden = !count; });
    if (!items.length) { body.innerHTML = '<p class="cart-empty">Your cart is empty</p><a class="btn btn--primary" href="' + attr(href("/collections/all")) + '">Continue shopping</a>'; return; }
    var total = 0;
    var rows = items.map(function (it) {
      var p = list.find(function (x) { return x.$id === it.productId; }) || { title: "Item", price: 0 };
      var v = (p.variants || []).find(function (x) { return x.id === it.variantId; });
      var price = v ? v.price : p.price; total += price * it.quantity;
      var img = imagesOf(p)[0];
      return '<div class="cart-line">' + (img ? '<img src="' + attr(sized(img.src, 400) || img.src) + '" alt="">' : "<span></span>") + '<div><div class="cart-line__title">' + esc(p.title) + "</div>" + (v && v.title !== "Default Title" ? '<div class="cart-line__variant">' + esc(v.title) + "</div>" : "") +
        '<div class="cart-line__qty"><button type="button" data-qty="' + attr(it.productId) + '" data-v="' + attr(it.variantId || "") + '" data-n="' + (it.quantity - 1) + '">−</button><span>' + it.quantity + '</span><button type="button" data-qty="' + attr(it.productId) + '" data-v="' + attr(it.variantId || "") + '" data-n="' + (it.quantity + 1) + '">+</button></div></div><div>' + money(price * it.quantity) + "</div></div>";
    }).join("");
    body.innerHTML = rows + '<div class="cart-total"><span>Estimated total</span><strong>' + money(total) + '</strong></div><input class="cart-discount" placeholder="Discount code" data-discount><button type="button" class="btn btn--primary btn--block" data-checkout="stripe">Check out</button><button type="button" class="btn btn--secondary btn--block" data-checkout="paypal" style="display:none">PayPal</button><p class="cart-error" data-cart-error></p>';
    // PayPal only shows once the store has PayPal keys (checkout /config says so).
    paypalEnabled().then(function (on) { var b = body.querySelector('[data-checkout="paypal"]'); if (b && on) b.style.display = ""; });
  }

  /* ---------------- interactions ---------------- */
  function openDrawer(name) {
    document.querySelectorAll("[data-drawer]").forEach(function (d) { d.classList.toggle("is-open", d.dataset.drawer === name); });
    document.body.classList.toggle("drawer-open", !!name);
    if (name === "cart") renderCart();
    if (name === "search") setTimeout(function () { var i = document.querySelector("[data-search]"); if (i) i.focus(); }, 50);
  }
  /** Document-level behaviour: once per page. `state.ctx` is the page being shown. */
  function wire() {
    document.addEventListener("click", async function (e) {
      var ctx = state.ctx;
      var t = e.target.closest("button, a, summary");
      if (!t) return;
      if (t.dataset.open) { e.preventDefault(); openDrawer(t.dataset.open); return; }
      if (t.hasAttribute("data-close")) { openDrawer(null); return; }
      if (t.classList.contains("variant")) {
        t.parentNode.querySelectorAll(".variant").forEach(function (b) { b.classList.toggle("is-selected", b === t); });
        ctx.variant = (ctx.product.variants || []).find(function (v) { return v.id === t.dataset.variant; });
        document.querySelectorAll("[data-price]").forEach(function (el) { el.innerHTML = priceHTML(ctx.product, ctx.variant); });
        return;
      }
      if (t.dataset.add) {
        if (!window.Yancey) return;
        var vs = (ctx.product && ctx.product.variants) || [];
        var vid = ctx.variant ? ctx.variant.id : vs.length === 1 && vs[0].title !== "Default Title" ? vs[0].id : vs.length > 1 ? vs[0].id : vs[0] && vs[0].id;
        Yancey.cart.add(t.dataset.add, 1, (ctx.product.variants || []).length ? vid : undefined);
        t.classList.add("is-added"); setTimeout(function () { t.classList.remove("is-added"); }, 1200);
        openDrawer("cart");
        return;
      }
      if (t.dataset.buynow) {
        if (!window.Yancey) return;
        var bvs = (ctx.product && ctx.product.variants) || [];
        var bid = ctx.variant ? ctx.variant.id : bvs.length ? bvs[0].id : undefined;
        t.disabled = true;
        try { await Yancey.checkout("stripe", { items: [{ productId: t.dataset.buynow, quantity: 1, variantId: bid || undefined }] }); }
        catch (x) { t.disabled = false; alert(x.message); }
        return;
      }
      if (t.dataset.qty) { Yancey.cart.setQuantity(t.dataset.qty, Number(t.dataset.n), t.dataset.v || undefined); renderCart(); return; }
      if (t.dataset.checkout) {
        var err = document.querySelector("[data-cart-error]"), code = (document.querySelector("[data-discount]") || {}).value;
        t.disabled = true; if (err) err.textContent = "";
        try { await Yancey.checkout(t.dataset.checkout, { discountCode: code || undefined }); } catch (x) { if (err) err.textContent = x.message; t.disabled = false; }
        return;
      }
      if (t.classList.contains("nav__link") && t.tagName === "BUTTON") {
        var li = t.parentNode, open = !li.classList.contains("is-open");
        document.querySelectorAll(".nav__item.is-open").forEach(function (x) { x.classList.remove("is-open"); });
        li.classList.toggle("is-open", open); t.setAttribute("aria-expanded", open);
        return;
      }
      if (t.classList.contains("layered__tab")) { var sl = t.closest(".layered__slide"); sl.parentNode.querySelectorAll(".layered__slide").forEach(function (x) { x.classList.toggle("is-active", x === sl); }); return; }
      if (t.dataset.dir && t.closest("[data-carousel], .carousel__nav")) {
        var row = t.closest(".page-width").querySelector("[data-carousel]");
        row.scrollBy({ left: Number(t.dataset.dir) * row.clientWidth * 0.8, behavior: "smooth" }); return;
      }
      var gal = t.closest("[data-gallery]");
      if (gal && (t.dataset.dir || t.dataset.i)) {
        var slides = gal.querySelectorAll(".gallery__slide"), thumbs = gal.querySelectorAll(".gallery__thumbs button");
        var cur = [].findIndex.call(slides, function (x) { return x.classList.contains("is-active"); });
        var next = t.dataset.i ? Number(t.dataset.i) : (cur + Number(t.dataset.dir) + slides.length) % slides.length;
        slides.forEach(function (x, i) { x.classList.toggle("is-active", i === next); });
        thumbs.forEach(function (x, i) { x.classList.toggle("is-active", i === next); });
        return;
      }
      var ss = t.closest("[data-slideshow]");
      if (ss && t.dataset.dir) {
        var ssl = ss.querySelectorAll(".slideshow__slide"), c2 = [].findIndex.call(ssl, function (x) { return x.classList.contains("is-active"); });
        var n2 = (c2 + Number(t.dataset.dir) + ssl.length) % ssl.length;
        ssl.forEach(function (x, i) { x.classList.toggle("is-active", i === n2); });
        return;
      }
      // keep internal navigation inside the preview
      if (preview && t.tagName === "A") {
        var h = t.getAttribute("href") || "";
        if (h.charAt(0) === "/" && h.indexOf("?page=") < 0 && !/\/themes\//.test(h)) { e.preventDefault(); location.href = href(h); }
      }
    });
    document.addEventListener("submit", async function (e) {
      var f = e.target, id = f.dataset && f.dataset.free;
      if (f.dataset && f.dataset.waitlist) { e.preventDefault(); return joinWaitlist(f); }
      if (!id) return;
      e.preventDefault();
      if (!window.Yancey) return;
      var b = f.querySelector("button"), err = f.querySelector(".free-form__err"), v = state.ctx.variant || (state.ctx.product.variants || [])[0];
      b.disabled = true; b.textContent = "Sending…"; err.textContent = "";
      try { await Yancey.checkout("stripe", { items: [{ productId: id, quantity: 1, variantId: (v && v.id) || undefined }], email: f.email.value.trim() }); }
      catch (x) { b.disabled = false; b.textContent = "Get free download"; err.textContent = x.message; }
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") openDrawer(null); });
    window.addEventListener("yancey:cart", function () { renderCart(); });

    var search = document.querySelector("[data-search]"), out = document.querySelector("[data-search-results]");
    if (search) search.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && search.value.trim()) location.href = href("/search") + (preview ? "&q=" : "?q=") + encodeURIComponent(search.value.trim());
    });
    if (search) search.addEventListener("input", async function () {
      var q = search.value.trim().toLowerCase(), list = await allProducts();
      var hits = q ? list.filter(function (p) { return (p.title + " " + (p.tags || []).join(" ") + " " + (p.productType || "")).toLowerCase().indexOf(q) >= 0; }).slice(0, 8) : [];
      out.innerHTML = q ? (hits.length ? '<div class="grid">' + hits.map(card).join("") + "</div>" : "<p>No results</p>") : "";
    });

    // header turns solid once you scroll past the hero
    addEventListener("scroll", onScroll, { passive: true }); onScroll();
  }
  function onScroll() { var hdr = document.querySelector(".site-header"); if (hdr) hdr.classList.toggle("is-scrolled", scrollY > 40); }
  var videoWatch;
  /** Behaviour of the elements inside `root`: the whole page, or one section the editor just redrew. */
  function enhance(root) {

    // before / after sliders (theme blocks and the merchant's own "ritual-ba" section)
    root.querySelectorAll("[data-compare], .ritual-ba__stage").forEach(function (stage) {
      var after = stage.querySelector(".compare__after, .ritual-ba__after"), handle = stage.querySelector(".compare__handle, .ritual-ba__handle"), divider = stage.querySelector(".ritual-ba__divider");
      if (!after || !handle) return;
      var drag = false;
      var set = function (x) {
        var r = stage.getBoundingClientRect(), pct = Math.max(0, Math.min(100, ((x - r.left) / r.width) * 100));
        after.style.width = pct + "%"; handle.style.left = pct + "%"; if (divider) divider.style.left = pct + "%";
        handle.setAttribute("aria-valuenow", Math.round(pct));
      };
      stage.addEventListener("pointerdown", function (e) { drag = true; set(e.clientX); stage.setPointerCapture(e.pointerId); });
      stage.addEventListener("pointermove", function (e) { if (drag) set(e.clientX); });
      stage.addEventListener("pointerup", function () { drag = false; });
      handle.addEventListener("keydown", function (e) {
        var cur = parseFloat(handle.style.left) || 50, r = stage.getBoundingClientRect();
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); set(r.left + r.width * (cur + (e.key === "ArrowLeft" ? -2 : 2)) / 100); }
      });
    });
    root.querySelectorAll(".ritual-ba__nav-item").forEach(function (item, i, all) {
      item.addEventListener("click", function () {
        var sec = item.closest(".claude-b4-after, section") || document;
        sec.querySelectorAll(".ritual-ba__comparison").forEach(function (c, j) { c.classList.toggle("active", j === i); });
        all.forEach(function (x) { x.classList.toggle("active", x === item); });
      });
    });
    // the merchant's AI "definition panel" blocks
    root.querySelectorAll("[class*='ai-definition-panel-'][class$='__term'], [class*='__term'][class*='ai-definition-panel-']").forEach(function (term) {
      var box = term.parentNode, def = box.querySelector("[class*='__definition']"), ic = box.querySelector("[class*='__icon']");
      var toggle = function () { var on = !def.classList.contains("expanded"); def.classList.toggle("expanded", on); if (ic) ic.classList.toggle("rotated", on); term.setAttribute("aria-expanded", on); };
      term.addEventListener("click", toggle);
      term.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } });
    });
    // big headline that fills its width
    root.querySelectorAll("[data-jumbo]").forEach(function (j) {
      var span = j.firstChild, fit = function () { span.style.fontSize = "100px"; span.style.fontSize = Math.max(24, (100 * j.clientWidth) / Math.max(1, span.scrollWidth)) + "px"; };
      fit(); addEventListener("resize", fit);
    });
    // Videos load and play only once they're on screen; until then (and where autoplay is off) the poster shows.
    if ("IntersectionObserver" in window) {
      var io = videoWatch = videoWatch || new IntersectionObserver(function (es) { es.forEach(function (en) { if (en.isIntersecting) en.target.play && en.target.play().catch(function () {}); else en.target.pause && en.target.pause(); }); }, { rootMargin: "150px" });
      root.querySelectorAll("video[data-autoplay]").forEach(function (v) { io.observe(v); });
    }
  }

  /* ---------------- Shopify routes: pages, blogs, search, redirects ---------------- */
  function shopifyRoute(path) {
    if (window.Yancey && Yancey.route) return Yancey.route(path);
    var m = path.match(/^\/(?:collections\/[^/]+\/)?products\/([^/?#]+)/), c = path.match(/^\/collections\/([^/?#]+)/);
    if (m) return { type: "product", handle: decodeURIComponent(m[1]) };
    if (c) return { type: "collection", handle: decodeURIComponent(c[1]) };
    var g = path.match(/^\/pages\/([^/?#]+)/), b = path.match(/^\/blogs\/([^/?#]+)(?:\/([^/?#]+))?$/);
    if (g) return { type: "page", handle: decodeURIComponent(g[1]) };
    if (b) return { type: b[2] ? "article" : "blog", blog: decodeURIComponent(b[1]), handle: b[2] && decodeURIComponent(b[2]) };
    if (path === "/" || path === "/cart") return { type: path === "/" ? "home" : "cart" };
    return { type: "other" };
  }
  /** Follow the store's URL redirect for this path, as Shopify does for URLs that don't exist. */
  async function followRedirect(path) {
    if (preview || !hasStore() || !Yancey.redirect) return false;
    var target = await Yancey.redirect(path + location.search).catch(function () { return null; });
    if (!target) return false;
    state.redirecting = true; location.replace(target); return true;
  }
  async function notFound(path, ctx) {
    if (await followRedirect(path)) return;
    var top = (await allProducts()).filter(function (p) { return p.price > 0; }).slice(0, 8);
    ctx.missing = '<h1 class="collection__title">Page not found</h1><p>That page has moved or no longer exists. Try one of these, or <a href="' + attr(href("/collections/all")) + '">see everything</a>.</p>' +
      (top.length ? '<div class="missing__products">' + cardRow(top, false) + "</div>" : "");
    var robots = document.createElement("meta"); robots.name = "robots"; robots.content = "noindex"; document.head.appendChild(robots);
  }
  function setMeta(name, content) {
    var m = document.querySelector('meta[name="' + name + '"]');
    if (!m) { m = document.createElement("meta"); m.name = name; document.head.appendChild(m); }
    m.content = String(content).replace(/<[^>]+>/g, "").slice(0, 320);
  }
  function titleCase(h) { return String(h).replace(/-/g, " ").replace(/\b\w/g, function (c) { return c.toUpperCase(); }); }
  function fmtDate(d) { try { return new Date(d).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" }); } catch (e) { return ""; } }
  function article(title, body, a) {
    var meta = a ? [a.author, a.publishedAt && fmtDate(a.publishedAt)].filter(Boolean).join(" | ") : "";
    return '<div class="page-width page-narrow"><h1 class="collection__title">' + esc(title) + "</h1>" + (meta ? '<p class="post__meta">' + esc(meta) + "</p>" : "") +
      (a && a.imageUrl ? '<img class="article__image" ' + pic(a.imageUrl, "(max-width: 800px) 100vw, 800px") + ' alt="">' : "") + '<div class="t t-rte">' + lighten(body) + "</div>" +
      (a ? '<p><a href="' + attr(href("/blogs/" + a.blogHandle)) + '">← Back to ' + esc(a.blogTitle || titleCase(a.blogHandle)) + "</a></p>" : "") + "</div>";
  }
  function blogList(b, tag) {
    return '<div class="page-width"><h1 class="collection__title">' + esc(b.title) + (tag ? " – " + esc(titleCase(tag)) : "") + '</h1><div class="posts">' + b.articles.map(function (a) {
      return '<a class="post" href="' + attr(href("/blogs/" + a.blogHandle + "/" + a.handle)) + '">' + (a.imageUrl ? '<img ' + pic(a.imageUrl, CARD) + ' alt="" loading="lazy">' : "") +
        "<h3>" + esc(a.title) + '</h3><p class="post__meta">' + esc([a.author, a.publishedAt && fmtDate(a.publishedAt)].filter(Boolean).join(" | ")) + "</p></a>";
    }).join("") + "</div></div>";
  }
  function searchProducts(list, q) {
    var words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return list.filter(function (p) {
      if (p.status === "unlisted") return false;
      var hay = [p.title, p.subtitle, p.productType, p.vendor, p.description].concat(p.tags || []).join(" ").toLowerCase();
      return words.every(function (w) { return hay.indexOf(w) >= 0; });
    });
  }

  /* ---------------- bundle files: one list per bundle, with a search box when it's long ---------------- */
  function bundleFiles(b, where) {
    var files = b.files || [], ready = files.filter(function (f) { return f.download; }).length;
    var head = (b.all ? "All access · " : "") + files.length + " file" + (files.length === 1 ? "" : "s") +
      (ready < files.length ? " · " + ready + " ready" : "");
    var rows = files.map(function (f) {
      var act = f.download ? '<a class="bfiles__dl" href="' + attr(f.download) + '" rel="noopener">Download</a>' +
          (where === "account" ? "<small>" + esc(f.downloadsLeft) + " left</small>" : "")
        : f.downloadPending ? '<span class="bfiles__soon">Coming soon</span>'
        : f.downloadsLeft === 0 ? '<span class="bfiles__soon">Limit reached</span>' : "";
      return '<li data-name="' + attr(((f.title || "") + " " + (f.subtitle || "")).toLowerCase()) + '"><span class="bfiles__name">' + esc(f.title || "File") +
        (f.subtitle ? " <small>" + esc(f.subtitle) + "</small>" : "") + '</span><span class="bfiles__act">' + act + "</span></li>";
    }).join("");
    var search = files.length > 8 ? '<input class="bfiles__search" type="search" placeholder="Find a file" aria-label="Find a file" data-file-search>' : "";
    var list = '<div class="bfiles bfiles--' + where + '"><div class="bfiles__head">' + esc(head) + "</div>" + search +
      '<ul class="bfiles__list">' + rows + '</ul><p class="bfiles__none" hidden>No files match.</p></div>';
    // In the account, a long bundle starts folded so the order list stays readable.
    return where === "account" && files.length > 8
      ? '<details class="bfiles__fold"><summary>Show ' + files.length + " files</summary>" + list + "</details>" : list;
  }
  function bindFileSearch(root) {
    root.querySelectorAll("[data-file-search]").forEach(function (box) {
      box.addEventListener("input", function () {
        var q = box.value.trim().toLowerCase(), wrap = box.parentNode, shown = 0;
        wrap.querySelectorAll(".bfiles__list li").forEach(function (li) {
          var hit = !q || li.getAttribute("data-name").indexOf(q) !== -1; li.hidden = !hit; if (hit) shown++;
        });
        wrap.querySelector(".bfiles__none").hidden = shown > 0;
      });
    });
  }

  /* ---------------- customer account: sign in with an emailed code, then orders and downloads ---------------- */
  /* The payment-return address (/account?checkout=… or ?token=&PayerID=) opens the buyer's downloads, so ad and analytics
     tags must never see it. On those pages tracking.js loads only once the address bar has been cleaned; the original
     query is kept in this tab's history entry, so reloading still shows the order. */
  function isReturn(search) { var q = new URLSearchParams(search); return !!q.get("checkout") || !!(q.get("token") && q.get("PayerID") !== null); }
  function returnQuery() {
    if (isReturn(location.search)) return location.search;
    return route() === "/account" && history.state && history.state.mbReturn || "";
  }
  function loadTracking() { if (state.cfg && state.cfg.tracking) loadScript(new URL("tracking.js", me.src).href).catch(function () {}); }
  // Download links carry a signed token: keep clicks on them away from the tags' automatic link tracking. The link still opens.
  ["mousedown", "mouseup", "click", "auxclick"].forEach(function (type) {
    window.addEventListener(type, function (e) {
      if (e.target.closest && e.target.closest('a[href*="/download?token="]')) e.stopImmediatePropagation();
    }, true);
  });

  function accountPage(el) {
    if (!el) return;
    if (!hasStore() || !Yancey.account) { el.innerHTML = '<h1 class="collection__title">Account</h1><p>Accounts are available on the live store.</p>'; return; }
    var A = Yancey.account, state = { email: "", userId: null };
    var set = function (html) { el.innerHTML = '<h1 class="collection__title">Account</h1>' + html; };
    /* Right after paying, the buyer lands here with ?checkout=<id> (Stripe) or ?token=&PayerID= (PayPal): show their
       downloads straight away, no sign-in. They can still sign in below to see every order. */
    function thanks(checkoutId) {
      var tries = 0;
      el.innerHTML = '<div class="thanks"><p class="account__msg">Confirming your payment…</p></div>';
      (async function poll() {
        var res = null;
        try { res = await A.order(checkoutId); } catch (e) {}
        if (res && res.order) return showThanks(res);
        if (++tries < 15) return setTimeout(poll, 2000);
        emailStep("Your payment went through, and your receipt with download links is on its way. You can also sign in here to see your downloads.");
      })();
    }
    function showThanks(res) {
      var o = res.order, links = [];
      window.__mbOrder = o;   // paid and confirmed: tracking.js reports the purchase
      window.dispatchEvent(new CustomEvent("mb:order", { detail: o }));
      o.items.forEach(function (i) {
        if (i.download) links.push(i.download);
        if (i.bundle) i.bundle.files.forEach(function (f) { if (f.download) links.push(f.download); });
      });
      var rows = o.items.map(function (it) {
        var act = it.download ? '<a class="thanks__dl" href="' + attr(it.download) + '" rel="noopener">Download</a>'
          : it.downloadPending ? '<span class="thanks__soon">Coming soon. We’ll email it when it’s ready.</span>'
          : it.downloadsLeft === 0 ? '<span class="thanks__soon">Download limit reached. Reply to your receipt for a new link.</span>' : "";
        return '<div class="thanks__item"><div class="thanks__name">' + esc(it.title || "Item") + (it.quantity > 1 ? " × " + esc(it.quantity) : "") + "</div>" + act +
          (it.bundle ? bundleFiles(it.bundle, "thanks") : "") + "</div>";
      }).join("");
      var digital = o.items.some(function (i) { return i.download || i.downloadPending || i.downloadsLeft === 0 || i.bundle; });
      var hasBundle = o.items.some(function (i) { return i.bundle; });
      el.innerHTML = '<div class="thanks"><img class="thanks__banner" src="' + attr(new URL("banner.jpg", THEME).href) + '" alt="" onerror="this.remove()">' +
        '<h1 class="thanks__title"><span>Thank You,</span> ' + esc(res.name || "friend") + "!</h1>" +
        "<p class=\"thanks__sub\">" + (digital ? "Download your files below" : "Your order #" + esc(o.number) + " is confirmed") + "</p>" +
        '<div class="thanks__card">' + rows + "</div>" +
        (links.length > 1 && links.length <= 12 ? '<button type="button" class="thanks__all" data-all>Download All</button>' : "") +
        '<p class="thanks__note">Order #' + esc(o.number) + " · a receipt with " + (hasBundle ? "a link to this page" : "these links") + " is on its way to your email.</p>" +
        (hasBundle ? '<p class="thanks__note">Your bundle stays in your account: sign in with this email anytime to download again.</p>' : "") +
        '<p class="thanks__note"><button type="button" class="btn btn--link" data-orders>See all your orders</button></p>' +
        '<iframe name="dlframe" hidden></iframe></div>';
      var all = el.querySelector("[data-all]");
      if (all) all.addEventListener("click", function () {
        links.forEach(function (u, i) {   // one download after another, each posted like the Download button does
          setTimeout(function () {
            var url = new URL(u), f = document.createElement("form");
            f.method = "post"; f.action = url.origin + url.pathname; f.target = "dlframe"; f.hidden = true;
            f.innerHTML = '<input name="token" value="' + attr(url.searchParams.get("token")) + '">';
            document.body.appendChild(f); f.submit(); f.remove();
          }, i * 1500);
        });
      });
      bindFileSearch(el);
      el.querySelector("[data-orders]").addEventListener("click", function () { A.get().then(function (u) { if (u) ordersStep(); else emailStep(); }).catch(function () { emailStep(); }); });
    }
    var errorText = function (e) {
      if (e && e.status === 429) return "Too many attempts. Please wait a few minutes and try again.";
      if (e && /token|secret|invalid/i.test(e.type || "")) return "That code didn’t work. Check it, or send a new one.";
      return (e && e.message) || "Something went wrong. Please try again.";
    };
    function emailStep(msg) {
      set('<p>Sign in with your email. We’ll send you a 6-digit code — no password needed. Use the email you ordered with to see your past orders and downloads.</p>' +
        '<form class="account__form" data-step="email"><label>Email<input type="email" name="email" required autocomplete="email" value="' + attr(state.email) + '"></label>' +
        '<button class="btn btn--primary" type="submit">Send code</button><p class="account__err" role="alert">' + esc(msg || "") + "</p></form>");
      var f = el.querySelector("form");
      f.addEventListener("submit", async function (e) {
        e.preventDefault();
        var b = f.querySelector("button"); b.disabled = true; b.textContent = "Sending…";
        state.email = f.email.value.trim();
        try { state.userId = await A.sendCode(state.email); codeStep(); }
        catch (err) { emailStep(errorText(err)); }
      });
      f.email.focus();
    }
    function codeStep(msg) {
      set('<p>We sent a 6-digit code to <strong>' + esc(state.email) + '</strong>. It can take a minute to arrive; check your spam folder too.</p>' +
        '<form class="account__form" data-step="code"><label>Code<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required></label>' +
        '<button class="btn btn--primary" type="submit">Sign in</button><p class="account__err" role="alert">' + esc(msg || "") + "</p>" +
        '<p class="account__alt"><button type="button" class="btn btn--link" data-resend>Send a new code</button> · <button type="button" class="btn btn--link" data-change>Use a different email</button></p></form>');
      var f = el.querySelector("form");
      f.addEventListener("submit", async function (e) {
        e.preventDefault();
        var b = f.querySelector('button[type="submit"]'); b.disabled = true; b.textContent = "Signing in…";
        try { await A.verify(state.userId, f.code.value); await ordersStep(); }
        catch (err) { codeStep(errorText(err)); }
      });
      el.querySelector("[data-resend]").addEventListener("click", async function () {
        try { state.userId = await A.sendCode(state.email); codeStep("New code sent."); } catch (err) { codeStep(errorText(err)); }
      });
      el.querySelector("[data-change]").addEventListener("click", function () { emailStep(); });
      f.code.focus();
    }
    async function ordersStep() {
      set('<p class="account__msg">Loading your orders…</p>');
      var data;
      try { data = await A.orders(); }
      catch (err) { if (err.status === 401) return emailStep(); set('<p class="account__err">' + esc(errorText(err)) + "</p>"); return; }
      var orders = data.orders || [];
      set('<p class="account__who">Signed in as <strong>' + esc(data.email) + '</strong> · <button type="button" class="btn btn--link" data-signout>Sign out</button></p>' +
        "<h2>Orders</h2>" + (orders.length ? orders.map(orderCard).join("") : '<p>No orders for this email yet. <a href="' + attr(href("/collections/all")) + '">Start shopping</a></p>'));
      bindFileSearch(el);
      el.querySelector("[data-signout]").addEventListener("click", async function () { await A.signOut(); state = { email: "", userId: null }; emailStep(); });
    }
    function orderCard(o) {
      var status = o.cancelled ? "Cancelled" : { paid: "Paid", refunded: "Refunded", partially_refunded: "Partly refunded", pending: "Payment pending", voided: "Voided" }[o.financialStatus] || o.financialStatus || "";
      return '<div class="account__order"><div class="account__order-head"><strong>Order #' + esc(o.number) + "</strong><span>" + esc(o.placedAt ? fmtDate(o.placedAt) : "") + "</span><span>" + esc(status) + "</span><span>" + esc(money(o.total)) + "</span></div><ul>" +
        o.items.map(function (it) {
          var right = it.download ? '<a class="btn btn--secondary account__dl" href="' + attr(it.download) + '" rel="noopener">Download</a><small>' + esc(it.downloadsLeft) + " left</small>"
            : it.downloadPending ? "<small>Your download will appear here soon.</small>"
            : it.downloadsLeft === 0 ? "<small>Download limit reached — contact us for a new link.</small>" : "";
          var line = "<li><span>" + esc(it.title || "Item") + (it.variantTitle && it.variantTitle !== "Default Title" ? " – " + esc(it.variantTitle) : "") + (it.quantity > 1 ? " × " + esc(it.quantity) : "") + '</span><span class="account__item-right">' + right + "</span></li>";
          return it.bundle ? line.replace(/<\/li>$/, bundleFiles(it.bundle, "account") + "</li>").replace("<li>", '<li class="account__bundle">') : line;
        }).join("") + "</ul></div>";
    }
    var ret = returnQuery();
    if (ret && ret !== location.search) history.replaceState(history.state, "", location.pathname + ret);   // a reload: put it back for handleReturn
    var qs = new URLSearchParams(location.search), back = qs.get("checkout") && qs.get("checkout") !== "success" ? qs.get("checkout") : null;
    if (back || (qs.get("token") && qs.get("PayerID") !== null)) {
      // Confirms a PayPal payment and clears the cart, then shows what was bought.
      var confirmed = Yancey.handleReturn();   // reads the address right away, so it can be cleaned now
      window.__mbReturn = ret;
      history.replaceState({ mbReturn: ret }, "", location.pathname);
      loadTracking();
      confirmed.catch(function () { return null; }).then(function (r) { var id = back || (r && r.orderId); if (id) thanks(id); else emailStep(); });
      return;
    }
    A.get().then(function (u) { if (u) ordersStep(); else emailStep(); }).catch(function () { emailStep(); });
  }

  /* ---------------- boot ---------------- */
  async function templateFor(name) {
    if (editing) return state.tpl;
    if (state.designs[name]) return state.designs[name];
    try { return await getJSON(new URL("templates/" + name + ".json", THEME)); }
    catch (e) { if (name.indexOf("product.") === 0) return state.designs.product || getJSON(new URL("templates/product.json", THEME)); throw e; }
  }
  /** What the merchant published in the theme editor: { theme, index, product, ... }. The store's own domain gets
   *  these in theme.json and templates/*.json from its Worker; previews and plain static hosting read them here. */
  async function publishedDesigns(cfg, themeId) {
    var out = {};
    if (!cfg.project || !cfg.site || !/^https?:/.test(cfg.endpoint || "")) return out;
    var q = [{ method: "equal", attribute: "siteId", values: [cfg.site] }, { method: "equal", attribute: "themeId", values: [themeId] }, { method: "limit", values: [200] }]
      .map(function (x, i) { return "queries[" + i + "]=" + encodeURIComponent(JSON.stringify(x)); }).join("&");
    try {
      var res = await fetch(cfg.endpoint + "/tablesdb/yancey/tables/theme_designs/rows?" + q, { headers: { "X-Appwrite-Project": cfg.project } });
      if (res.ok) (await res.json()).rows.forEach(function (r) { try { out[r.name] = JSON.parse(r.data); } catch (e) { /* keep the theme's own file */ } });
    } catch (e) { /* offline: the theme's own files */ }
    return out;
  }
  function notice(msg) { return '<div class="page-width notice">' + msg + "</div>"; }

  // Stands in while a product template is edited before any product uses it.
  var SAMPLE = { $id: "sample", handle: "sample", title: "Sample product", price: 29, compareAtPrice: 39, tags: [], variants: [], images: [{ src: BLANK }], description: "<p>Your product’s description shows here.</p>" };
  /** Loads what a path shows. Returns { type, tpl, title, desc }, or null when the visitor is being redirected. */
  async function resolve(path, ctx) {
    var theme = state.theme, tpl, title = theme.name, desc = null;
    var r = shopifyRoute(path);
    var page = function (html, t) { tpl = { sections: [] }; ctx.html = html; title = t + " – " + theme.name; };
    if (r.type === "product") {
      ctx.product = draftFor(path, "product") || await productByHandle(r.handle) || (editing ? SAMPLE : null);
      if (!ctx.product) await notFound(path, ctx);
      else {
        var suffix = params.get("template") || ctx.product.templateSuffix;
        tpl = await templateFor(suffix ? "product." + suffix : "product");
        title = ctx.product.seoTitle || ctx.product.title + " – " + theme.name;
        desc = ctx.product.seoDescription;
      }
    } else if (r.type === "collection") {
      ctx.collection = await collectionProducts(r.handle);
      var dc = draftFor(path, "collection");
      if (dc) ctx.collection = Object.assign({}, ctx.collection, { title: dc.title, description: dc.description, seoTitle: dc.seoTitle });
      if (!dc && !ctx.collection.products.length && r.handle !== "all" && await followRedirect(path)) return;
      tpl = { sections: [{ id: "collection", type: "collection", scheme: theme.collectionScheme || "scheme-2" }] };
      title = (ctx.collection.seoTitle || ctx.collection.title) + " – " + theme.name;
      desc = ctx.collection.seoDescription;
    } else if (r.type === "page" || r.type === "policy") {
      var pg = draftFor(path, "page") || (hasStore() ? await Yancey.page(r.handle).catch(function () { return null; }) : null);
      if (pg) {
        // A landing page (its content starts with class="landing") has its own headline and uses the full width.
        page(/^\s*<div class="landing\b/.test(pg.bodyHtml || "") ? lighten(pg.bodyHtml) : article(pg.title, pg.bodyHtml), pg.seoTitle || pg.title);
        desc = pg.seoDescription;
      }
      else if (r.type === "policy") page(article(titleCase(r.handle), "<p>This policy is being updated. Please check back soon, or contact us.</p>"), titleCase(r.handle));
      else await notFound(path, ctx);
    } else if (r.type === "blog") {
      var b = hasStore() ? await Yancey.blog(r.blog, { tag: r.tag }).catch(function () { return null; }) : null;
      if (b && b.articles.length) page(blogList(b, r.tag), b.title);
      else await notFound(path, ctx);
    } else if (r.type === "article") {
      var a = draftFor(path, "article") || (hasStore() ? await Yancey.article(r.blog, r.handle).catch(function () { return null; }) : null);
      if (a) { page(article(a.title, a.bodyHtml, a), a.seoTitle || a.title); desc = a.seoDescription; }
      else await notFound(path, ctx);
    } else if (r.type === "search") {
      var q = (params.get("q") || "").trim();
      ctx.collection = { title: q ? "Search results for “" + q + "”" : "Search", products: q ? searchProducts(await allProducts(), q) : [] };
      tpl = { sections: [{ id: "collection", type: "collection", scheme: theme.collectionScheme || "scheme-2" }] };
      title = "Search – " + theme.name;
    } else if (r.type === "home" || r.type === "cart") {
      tpl = await templateFor("index");
    } else if (r.type === "account") {
      page('<div class="page-width page-narrow account" data-account><h1 class="collection__title">Account</h1><p class="account__msg">Loading…</p></div>', "Account");
      ctx.account = true;
    } else {
      await notFound(path, ctx);
    }
    if (state.redirecting) return null;
    // Analytics groups pages by title, so a missing page must never carry the homepage's.
    if (ctx.missing) return { type: "missing", tpl: { sections: [] }, title: "404 Not Found – " + theme.name, desc: null };
    // The Worker already wrote this page's title into the HTML: keep it, so tabs, search results and analytics agree.
    if (!preview && root.dataset.serverTitle !== undefined) title = document.title;
    return { type: r.type, tpl: tpl || { sections: [] }, title: title, desc: desc };
  }
  function isTransparent(tpl) {
    var first = (tpl.sections || []).filter(function (x) { return !x.hidden; })[0], h = state.theme.header;
    return !!(first && first.type === "hero" && h && h.transparentOverHero);
  }

  async function boot() {
    var themeId = THEME.pathname.split("/").filter(Boolean).pop() || "";
    var files = await Promise.all([getJSON(new URL("theme.json", THEME)), getJSON(new URL("store.json", THEME)).catch(function () { return {}; })]);
    var store = files[1];
    var cfg = state.cfg = {
      endpoint: params.get("endpoint") || store.endpoint, project: params.get("project") || store.project, site: params.get("site") || store.site,
      currency: store.currency || "USD", basePath: store.basePath || "/", yancey: params.get("yancey") || store.yancey || new URL("../../yancey.js", me.src).href,
      successUrl: store.successUrl, tracking: store.tracking,
    };
    if (!editing && !returnQuery()) loadTracking();   // otherwise accountPage loads it, after cleaning the address
    if (editing) {
      if (cfg.project && cfg.site) await loadScript(cfg.yancey, { endpoint: cfg.endpoint, project: cfg.project, site: cfg.site }).catch(function () {});
      window.__themeEditor = { state: state, paint: paint };
      return loadScript(new URL("editor.js", me.src).href);
    }
    state.designs = await publishedDesigns(cfg, store.theme || themeId);
    var theme = state.theme = state.designs.theme || files[0];
    applyTheme(theme);
    if (cfg.project && cfg.site) await loadScript(cfg.yancey, { endpoint: cfg.endpoint, project: cfg.project, site: cfg.site, successUrl: cfg.successUrl }).catch(function () {});

    var path = route(), ctx = state.ctx = { first: true }, page = await resolve(path, ctx);
    if (!page) return;
    var tpl = page.tpl;
    if (page.desc) setMeta("description", page.desc);
    document.title = page.title;
    var html = "";
    for (var i = 0; i < tpl.sections.length; i++) html += await section(tpl.sections[i], ctx);
    var app = document.getElementById("app");
    app.innerHTML = header(isTransparent(tpl)) + "<main id=\"main\">" + (ctx.missing ? notice(ctx.missing) : ctx.html ? '<section class="sec scheme-1 scheme">' + ctx.html + "</section>" : html) + "</main>" + footer() + cartDrawer();
    if (!hasStore()) app.insertAdjacentHTML("afterbegin", '<div class="preview-bar">Preview without store data: open it from Sellify (Online store → Themes) to see your products.</div>');
    wire();
    enhance(document);
    renderCart();
    window.__mbPage = { type: page.type, product: ctx.product, ctx: ctx, query: page.type === "search" ? params.get("q") : null };
    window.dispatchEvent(new CustomEvent("mb:page", { detail: window.__mbPage }));
    if (page.type === "cart") openDrawer("cart");
    if (ctx.account) accountPage(document.querySelector("[data-account]"));
    document.body.classList.add("is-ready");
  }

  /* ---------------- theme editor: draw the design the dashboard sends, redrawing only what changed ---------------- */
  var drawn = {};   // section id -> { html, el }
  async function paint(msg) {
    state.theme = msg.theme; state.tpl = msg.template;
    if (msg.products) state.products = msg.products;
    applyTheme(msg.theme);
    var ctx = state.ctx = { first: false }, page = await resolve(msg.page, ctx), app = document.getElementById("app");
    if (!document.getElementById("main")) { app.innerHTML = '<header class="site-header"></header><main id="main"></main><footer class="site-footer"></footer>' + cartDrawer(); wire(); enhance(document); }
    swap(".site-header", header(isTransparent(page.tpl))); swap(".site-footer", footer());
    onScroll();
    var main = document.getElementById("main"), fixed = ctx.missing ? notice(ctx.missing) : ctx.html ? '<section class="sec scheme-1 scheme">' + ctx.html + "</section>" : null;
    var next = {}, els = [];
    if (fixed !== null || page.tpl !== msg.template) {   // a page without a design of its own: shown, not editable
      var out = fixed || "";
      for (var k = 0; fixed === null && k < page.tpl.sections.length; k++) out += await section(page.tpl.sections[k], ctx);
      next["*"] = piece("*", out); els.push(next["*"].el);
    } else for (var i = 0; i < page.tpl.sections.length; i++) {
      var s = page.tpl.sections[i], html;
      paths = new Map(); walk(s, "");
      ctx.pickerShown = false;
      try { html = await section(s, ctx); } finally { paths = null; }
      var key = s.id in next ? s.id + "#" + i : s.id;
      next[key] = piece(key, html);
      next[key].el.dataset.sw = i; next[key].el.dataset.type = s.type;
      els.push(next[key].el);
    }
    drawn = next;
    els.forEach(function (el, n) { if (main.children[n] !== el) main.insertBefore(el, main.children[n] || null); });
    while (main.children.length > els.length) main.lastChild.remove();
    main.classList.toggle("is-empty", !els.length);
    document.body.classList.add("is-ready");
    renderCart();
  }
  function piece(key, html) {
    if (drawn[key] && drawn[key].html === html) return drawn[key];
    var el = (drawn[key] && drawn[key].el) || document.createElement("div");
    el.innerHTML = html; requestAnimationFrame(function () { enhance(el); });
    return { html: html, el: el };
  }
  function swap(sel, html) {
    var el = document.querySelector(sel);
    if (el.__html === html) return;
    el.insertAdjacentHTML("afterend", html);
    el.nextElementSibling.__html = html; el.remove();
  }
  function walk(n, path) {
    Object.keys(n).forEach(function (k) {
      var v = n[k];
      if (!v || typeof v !== "object") return;
      var p = path ? path + "." + k : k;
      if (!Array.isArray(v)) paths.set(v, p);
      walk(v, p);
    });
  }

  function applyTheme(t) {
    var css = [], f = t.fonts || {};
    if (f.googleFontsUrl) { var l = headTag("link", "theme-fonts"); l.rel = "stylesheet"; if (l.getAttribute("href") !== f.googleFontsUrl) l.href = f.googleFontsUrl; }
    css.push(":root{--font-body--family:" + f.body + ";--font-heading--family:" + f.heading + ";--font-subheading--family:" + (f.subheading || f.heading) + ";--font-accent--family:" + (f.accent || f.body) + ";" +
      Object.keys(t.type || {}).map(function (k) { return "--size-" + k + ":" + t.type[k] + "px"; }).join(";") + "}");
    Object.keys(t.schemes || {}).forEach(function (k) {
      var s = t.schemes[k];
      css.push("." + k + "{--color-background:" + s.background + ";--color-foreground:" + s.foreground + ";--color-foreground-heading:" + (s.heading || s.foreground) +
        ";--color-border-rgb:" + rgb(s.border || s.foreground) + ";--color-foreground-rgb:" + rgb(s.foreground) + ";--btn-bg:" + s.buttonBackground + ";--btn-fg:" + s.buttonText +
        ";--btn2-bg:" + (s.secondaryButtonBackground || "transparent") + ";--btn2-fg:" + (s.secondaryButtonText || s.foreground) + ";--btn-border:" + (s.buttonBorder || s.buttonBackground) + "}");
    });
    if (t.css) css.push(t.css);
    headTag("style", "theme-css").textContent = css.join("\n");
    if (t.favicon) { var ic = headTag("link", "theme-icon"); ic.rel = "icon"; ic.href = t.favicon; }
  }
  function headTag(tag, id) {
    var el = document.getElementById(id);
    if (!el) { el = document.createElement(tag); el.id = id; document.head.appendChild(el); }
    return el;
  }
  function rgb(c) {
    c = String(c || "#000").trim();
    var m = c.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/i);
    if (m) { var n = parseInt(m[1], 16); return ((n >> 16) & 255) + " " + ((n >> 8) & 255) + " " + (n & 255); }
    var r = c.match(/rgba?\(([^)]+)\)/); if (r) { var p = r[1].split(/[ ,/]+/); return p[0] + " " + p[1] + " " + p[2]; }
    return "0 0 0";
  }

  boot().catch(function (e) {
    console.error(e);
    document.getElementById("app").innerHTML = '<div class="notice">This store could not load: ' + esc(e.message) + "</div>";
  });
})();
