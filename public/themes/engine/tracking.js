/**
 * Ad tracking for the storefront: Meta Pixel, TikTok Pixel, Google tag (GA4 + Google Ads).
 * IDs come from /store.json -> "tracking" (set as Worker vars: META_PIXEL_ID, TIKTOK_PIXEL_ID, GA4_ID,
 * GOOGLE_ADS_ID, GOOGLE_ADS_PURCHASE_LABEL). With none set this does nothing and loads nothing.
 *
 * Events: PageView, ViewContent, AddToCart, InitiateCheckout, Purchase (once per order, de-duplicated), and for
 * free downloads Lead (GA4: generate_lead) when the form is sent, FreeDownload (GA4: free_download) when it's delivered.
 * GA4 also gets page_not_found (with the URL and where the visitor came from) and search.
 * Page views are sent once the page has its final title, because GA4 reports group pages by title.
 * Also remembers the landing page's UTM / click ids (fbclid, ttclid, gclid) for the session.
 */
(function () {
  "use strict";
  var T = null, cur = "USD", last = {};

  function load(src) { var s = document.createElement("script"); s.async = true; s.src = src; document.head.appendChild(s); }
  function safe(fn) { try { fn(); } catch (e) { console.warn("tracking:", e); } }

  function init(t) {
    T = t;
    if (t.meta) safe(function () {
      !function (f, b, e, v, n, tt, s) { if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); }; if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = "2.0"; n.queue = []; tt = b.createElement(e); tt.async = !0; tt.src = v; s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(tt, s); }(window, document, "script", "https://connect.facebook.net/en_US/fbevents.js");
      window.fbq("init", t.meta);
    });
    if (t.tiktok) safe(function () {
      !function (w, d, t2) { w.TiktokAnalyticsObject = t2; var ttq = w[t2] = w[t2] || []; ttq.methods = ["page", "track", "identify", "instances", "debug", "on", "off", "once", "ready", "alias", "group", "enableCookie", "disableCookie"]; ttq.setAndDefer = function (t3, e) { t3[e] = function () { t3.push([e].concat(Array.prototype.slice.call(arguments, 0))); }; }; for (var i = 0; i < ttq.methods.length; i++) ttq.setAndDefer(ttq, ttq.methods[i]); ttq.load = function (e) { ttq._i = ttq._i || {}; ttq._i[e] = []; ttq._t = ttq._t || {}; ttq._t[e] = +new Date; var s = d.createElement("script"); s.async = !0; s.src = "https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=" + e + "&lib=" + t2; d.head.appendChild(s); }; ttq.load(t.tiktok); }(window, document, "ttq");
    });
    if (t.ga4 || t.ads) safe(function () {
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () { window.dataLayer.push(arguments); };
      window.gtag("js", new Date());
      load("https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(t.ga4 || t.ads));
      if (t.ga4) window.gtag("config", t.ga4, { send_page_view: false });   // onPage sends it
      if (t.ads) window.gtag("config", t.ads);
    });
  }

  /** item: { id, name, price, quantity } */
  function send(ev, d) {
    if (!T) return;
    d = d || {}; var items = d.items || [], value = Number(d.value) || 0, ids = items.map(function (i) { return String(i.id); });
    var cur2 = d.currency || cur;
    safe(function () {
      if (T.meta && window.fbq) {
        var m = { PageView: ["PageView"], ViewContent: ["ViewContent"], AddToCart: ["AddToCart"], InitiateCheckout: ["InitiateCheckout"], Purchase: ["Purchase"], Lead: ["Lead"] }[ev];
        var p = ev === "PageView" ? undefined : { content_ids: ids, content_type: "product", value: value, currency: cur2, num_items: items.reduce(function (n, i) { return n + (i.quantity || 1); }, 0), contents: items.map(function (i) { return { id: String(i.id), quantity: i.quantity || 1, item_price: i.price }; }) };
        if (!m) { /* not a Meta event */ }
        else if (d.eventId) window.fbq("track", m[0], p, { eventID: d.eventId }); else window.fbq("track", m[0], p);
      }
      if (T.tiktok && window.ttq) {
        var tm = { PageView: null, ViewContent: "ViewContent", AddToCart: "AddToCart", InitiateCheckout: "InitiateCheckout", Purchase: "CompletePayment", Lead: "SubmitForm" }[ev];
        if (ev === "PageView") window.ttq.page();
        else if (tm) window.ttq.track(tm, { content_type: "product", contents: items.map(function (i) { return { content_id: String(i.id), content_name: i.name, quantity: i.quantity || 1, price: i.price }; }), value: value, currency: cur2 });
      }
      if ((T.ga4 || T.ads) && window.gtag) {
        var gi = items.map(function (i) { return { item_id: String(i.id), item_name: i.name, price: i.price, quantity: i.quantity || 1 }; });
        if (ev === "PageView") { if (T.ga4) window.gtag("event", "page_view", { send_to: T.ga4, page_title: document.title, page_location: location.href }); }
        else if (ev === "Lead") window.gtag("event", "generate_lead", { currency: cur2, value: 0, items: gi });
        else if (ev === "FreeDownload") window.gtag("event", "free_download", { transaction_id: d.orderId, items: gi });
        else if (ev === "ViewContent") window.gtag("event", "view_item", { currency: cur2, value: value, items: gi });
        else if (ev === "AddToCart") window.gtag("event", "add_to_cart", { currency: cur2, value: value, items: gi });
        else if (ev === "InitiateCheckout") window.gtag("event", "begin_checkout", { currency: cur2, value: value, items: gi });
        else if (ev === "Purchase") {
          window.gtag("event", "purchase", { transaction_id: d.orderId, currency: cur2, value: value, items: gi });
          if (T.ads && T.adsLabel) window.gtag("event", "conversion", { send_to: T.ads + "/" + T.adsLabel, value: value, currency: cur2, transaction_id: d.orderId });
        }
      }
    });
  }

  function remember() {   // keep the ad click that brought the visitor, for the whole session
    try {
      var q = new URLSearchParams(location.search), keep = {}, any = false;
      ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "fbclid", "ttclid", "gclid"].forEach(function (k) { if (q.get(k)) { keep[k] = q.get(k); any = true; } });
      if (any) sessionStorage.setItem("mb_ads", JSON.stringify(keep));
    } catch (e) {}
  }

  function itemOf(p, v, qty) { return { id: (v && v.sku) || p.$id, name: p.title, price: Number(v ? v.price : p.price) || 0, quantity: qty || 1 }; }

  async function cartItems() {   // the visitor's cart, priced from the catalog
    if (!window.Yancey) return [];
    var items = Yancey.cart.items(), list = await Yancey.products().catch(function () { return []; });
    return items.map(function (it) {
      var p = list.find(function (x) { return x.$id === it.productId; });
      if (!p) return null;
      var v = (p.variants || []).find(function (x) { return x.id === it.variantId; });
      return itemOf(p, v, it.quantity);
    }).filter(Boolean);
  }
  var sum = function (a) { return a.reduce(function (n, i) { return n + i.price * i.quantity; }, 0); };

  function purchaseOnReturn() {
    var q = new URLSearchParams(location.search);
    if (!(q.get("checkout") || (q.get("token") && q.get("PayerID") !== null))) return;
    var id = q.get("checkout") && q.get("checkout") !== "success" ? q.get("checkout") : q.get("token") || "success";
    try {
      var snap = JSON.parse(sessionStorage.getItem("mb_checkout") || "null");
      if (!snap) return;                                            // no checkout started in this browser
      var done = JSON.parse(localStorage.getItem("mb_purchased") || "[]");
      if (done.indexOf(snap.at) !== -1) return;                     // already reported
      send(snap.value > 0 ? "Purchase" : "FreeDownload", { items: snap.items, value: snap.value, orderId: id === "success" ? "mb-" + snap.at : id, eventId: "p-" + snap.at });
      done.push(snap.at); localStorage.setItem("mb_purchased", JSON.stringify(done.slice(-20)));
      sessionStorage.removeItem("mb_checkout");
    } catch (e) {}
  }

  function onPage(d) {
    last = d || {};
    if (!T) return;                                                 // not configured (or not loaded yet: replayed after load)
    send("PageView");
    if (d && T.ga4 && window.gtag) {
      if (d.type === "missing") window.gtag("event", "page_not_found", { missing_path: location.pathname.slice(0, 100), came_from: (document.referrer || "direct").slice(0, 100) });
      if (d.type === "search" && d.query) window.gtag("event", "search", { search_term: d.query });
    }
    if (d && d.type === "product" && d.product) send("ViewContent", { items: [itemOf(d.product)], value: Number(d.product.price) || 0 });
    purchaseOnReturn();
  }

  /** Remember what is being bought, so the thank-you page can report it. */
  function startCheckout(items) {
    var snap = { at: Date.now(), items: items, value: sum(items) };
    try { sessionStorage.setItem("mb_checkout", JSON.stringify(snap)); } catch (x) {}
    return snap;
  }
  function onlyThis() { return [itemOf(last.product, last.ctx && last.ctx.variant)]; }

  // The free download form skips the cart, like Buy now.
  document.addEventListener("submit", function (e) {
    if (!T || !last.product || !e.target.dataset || !e.target.dataset.free) return;
    send("Lead", { items: startCheckout(onlyThis()).items });
  }, true);

  // Add to cart / Buy now / checkout clicks (the theme uses data-add, data-buynow and data-checkout buttons).
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-add],[data-buynow],[data-checkout]");
    if (!t || !T) return;
    if (t.dataset.buynow) {
      if (!last.product) return;
      var now = startCheckout(onlyThis());
      send("InitiateCheckout", { items: now.items, value: now.value });
    } else if (t.dataset.add) {
      var p = last.product, price = p ? Number(p.price) || 0 : 0;
      if (p) setTimeout(function () {   // after the theme has added it, so the chosen variant is final
        var v = last.ctx && last.ctx.variant;
        send("AddToCart", { items: [itemOf(p, v)], value: v ? Number(v.price) : price });
      }, 0);
    } else if (t.dataset.checkout) {
      cartItems().then(function (items) {
        var snap = startCheckout(items);
        send("InitiateCheckout", { items: items, value: snap.value });
      });
    }
  }, true);

  window.MBTrack = { send: send };
  window.addEventListener("mb:page", function (e) { last = e.detail || {}; onPage(e.detail); });

  remember();
  fetch("/store.json").then(function (r) { return r.json(); }).then(function (s) {
    cur = s.currency || "USD";
    if (s.tracking && (s.tracking.meta || s.tracking.tiktok || s.tracking.ga4 || s.tracking.ads)) init(s.tracking);
    if (window.__mbPage) onPage(window.__mbPage);   // the page rendered before this finished loading
  }).catch(function () {});
})();
