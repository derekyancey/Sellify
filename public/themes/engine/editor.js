/*!
 * Theme editor, inside the page: outlines, selecting, dragging, dropping and typing on the real design.
 * Loaded by engine.js only when the page is framed by the dashboard (?editor=1). The dashboard owns the design;
 * this file draws what it is sent and reports what the merchant does. Messages are same-origin only.
 *
 * Paths: "<section index>.<path in the section>", e.g. "2.content.children.0". A section alone is "2";
 * the header and footer are "@header" and "@footer".
 */
(function () {
  "use strict";
  var T = window.__themeEditor, selected = null, hovered = null, dragging = null, typing = null, design = true, target = null, queue = null, busy = false, follow = null;
  var post = function (type, data) { window.parent.postMessage(Object.assign({ sellify: type }, data), location.origin); };

  var css = document.createElement("style");
  css.textContent = [
    "#main [data-e]{pointer-events:auto}", ".hero__link{display:none!important}",
    ".e-empty{padding:8px 12px;border:1px dashed currentColor;border-radius:6px;font:13px system-ui;opacity:.6}",
    "#main .g[data-e]:not(:has([data-e])){min-height:56px}", "#main .t[data-e]:empty{min-height:24px;min-width:80px}",
    "#main.is-empty{min-height:60vh;display:grid;place-items:center}#main.is-empty::before{content:'Drag a section here';font:16px system-ui;padding:24px 40px;border:2px dashed #8d9390;border-radius:12px;color:#8d9390}",
    "[contenteditable]{outline:2px solid #2f7d4f!important;outline-offset:4px;cursor:text}",
    ".e-box{position:fixed;z-index:2147483000;pointer-events:none;border:2px solid #2f7d4f;border-radius:3px;display:none}",
    ".e-box--hover{border:1px dashed #2f7d4f}",
    ".e-bar{position:fixed;z-index:2147483002;display:none;align-items:center;background:#151418;color:#fff;border-radius:8px;font:500 12px/1 system-ui;box-shadow:0 4px 14px rgb(0 0 0/.35);overflow:hidden;user-select:none;-webkit-user-select:none}",
    ".e-bar span{padding:8px 10px;cursor:grab;white-space:nowrap}", ".e-bar button{all:unset;padding:7px 8px;cursor:pointer;line-height:0}", ".e-bar button:hover{background:#3b3940}", ".e-bar button:focus-visible{outline:2px solid #fff;outline-offset:-2px}",
    ".e-line{position:fixed;z-index:2147483001;pointer-events:none;background:#2f7d4f;border-radius:3px;display:none}",
    ".e-into{outline:2px dashed #2f7d4f!important;outline-offset:-2px}",
  ].join("\n");
  document.head.appendChild(css);
  var always = document.createElement("style"); always.textContent = ".e-wrap{display:contents}"; document.head.appendChild(always);
  var add = function (cls) { var d = document.createElement("div"); d.className = cls; document.body.appendChild(d); return d; };
  var box = add("e-box"), hover = add("e-box e-box--hover"), line = add("e-line"), bar = add("e-bar");
  var ic = function (d) { return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + d + "</svg>"; };
  bar.innerHTML = '<span draggable="true"></span><button data-a="up" title="Move earlier" aria-label="Move earlier">' + ic('<path d="m6 15 6-6 6 6"/>') + '</button><button data-a="down" title="Move later" aria-label="Move later">' + ic('<path d="m6 9 6 6 6-6"/>') +
    '</button><button data-a="duplicate" title="Duplicate" aria-label="Duplicate">' + ic('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h9"/>') + '</button><button data-a="remove" title="Delete" aria-label="Delete">' + ic('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>') + "</button>";
  var NAMES = { group: "Group", text: "Text", title: "Product title", description: "Product description", price: "Price", buy: "Buy buttons", variants: "Options", button: "Button", image: "Image", video: "Video", icon: "Small image", logo: "Logo", accordion: "FAQ", compare: "Before & after", jumbo: "Big headline", html: "Custom code", item: "Item" };

  /* ---------- paths and rectangles ---------- */
  function pathOf(el) {
    if (!el || !el.closest) return null;
    if (el.closest(".site-header, .menu-drawer")) return "@header";
    if (el.closest(".site-footer")) return "@footer";
    var sec = el.closest("[data-sw]"), b = el.closest("[data-e]");
    if (!sec) return null;
    return b && sec.contains(b) ? sec.dataset.sw + "." + b.dataset.e : sec.dataset.sw;
  }
  function find(path) {
    if (!path) return null;
    if (path === "@header") return document.querySelector(".site-header");
    if (path === "@footer") return document.querySelector(".site-footer");
    var dot = path.indexOf("."), sec = document.querySelector('[data-sw="' + (dot < 0 ? path : path.slice(0, dot)) + '"]');
    return !sec || dot < 0 ? sec : sec.querySelector('[data-e="' + path.slice(dot + 1) + '"]');
  }
  function rect(el) {
    if (!el) return null;
    if (getComputedStyle(el).display !== "contents") return el.getBoundingClientRect();
    var out = null;
    [].forEach.call(el.children, function (c) {
      var r = c.getBoundingClientRect(); if (!r.width && !r.height) return;
      out = out ? { left: Math.min(out.left, r.left), top: Math.min(out.top, r.top), right: Math.max(out.right, r.right), bottom: Math.max(out.bottom, r.bottom) } : { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    });
    if (out) { out.width = out.right - out.left; out.height = out.bottom - out.top; }
    return out;
  }
  function place(d, r) {
    if (!r || (!r.width && !r.height)) { d.style.display = "none"; return; }
    d.style.cssText = "display:block;left:" + r.left + "px;top:" + r.top + "px;width:" + r.width + "px;height:" + r.height + "px";
  }
  function frame() {   // marquees move and images load, so outlines follow every frame
    var el = design && !dragging ? find(selected) : null, r = rect(el);
    place(box, typing ? null : r);
    place(hover, design && !dragging && !typing && hovered !== selected ? rect(find(hovered)) : null);
    var fixed = selected && selected.charAt(0) === "@";
    if (r && r.width && !typing && r.bottom > 0 && r.top < innerHeight) {
      var name = bar.firstChild, label = selected === "@header" ? "Header" : selected === "@footer" ? "Footer" : el.dataset.sw ? "Section" : NAMES[el.dataset.k] || "Item";
      if (name.textContent !== "⠿ " + label && !fixed) name.textContent = "⠿ " + label;
      if (fixed) name.textContent = label;
      [].forEach.call(bar.querySelectorAll("button"), function (b) { b.style.display = fixed || !/(^|\.)\d+$/.test(selected) ? "none" : ""; });
      bar.style.display = "flex";
      bar.style.left = Math.max(4, Math.min(r.left, innerWidth - bar.offsetWidth - 4)) + "px";
      bar.style.top = (r.top > 40 ? r.top - 36 : Math.min(Math.max(r.top, 0) + 6, innerHeight - 40)) + "px";
    } else bar.style.display = "none";
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  /* ---------- selecting ---------- */
  function reveal(path) {   // open the slide or FAQ answer that holds the selection
    for (var el = find(path); el && el !== document.body; el = el.parentElement) {
      if (el.tagName === "DETAILS") el.open = true;
      var cls = el.classList.contains("layered__slide") ? "layered__slide" : el.classList.contains("slideshow__slide") ? "slideshow__slide" : null;
      if (cls && !el.classList.contains("is-active")) [].forEach.call(el.parentNode.querySelectorAll("." + cls), function (x) { x.classList.toggle("is-active", x === el); });
    }
  }
  function select(path, tell, scroll) {
    selected = path; reveal(path);
    if (tell) post("select", { path: path });
    if (scroll) { var r = rect(find(path)); follow = busy || queue || !r ? path : null; if (r && (r.top < 60 || r.bottom > innerHeight)) scrollTo({ top: scrollY + r.top - Math.max(80, (innerHeight - r.height) / 2), behavior: "smooth" }); }
  }
  var PASS = ".slideshow__nav button, .gallery__arrow, .gallery__thumbs button, .carousel__nav button, summary";
  addEventListener("click", function (e) {
    if (typing && typing.el.contains(e.target)) { if (e.target.closest("a, summary")) e.preventDefault(); return; }
    var act = e.target.closest(".e-bar button");
    if (act) { e.preventDefault(); e.stopPropagation(); post("action", { action: act.dataset.a, path: selected }); return; }
    if (e.target.closest(".e-bar")) return;
    if (!design) {   // trying the page out: links move the editor to that page
      var a = e.target.closest("a[href]");
      if (a) { e.preventDefault(); e.stopPropagation(); var u = new URL(a.href, location.href), to = u.pathname === location.pathname && u.searchParams.get("page"); if (to) post("navigate", { page: to }); }
      if (e.target.closest("[data-buynow], [data-checkout]")) { e.preventDefault(); e.stopPropagation(); post("note", { text: "Checkout is off in the editor." }); }
      return;
    }
    if (!e.target.closest(PASS)) { e.preventDefault(); e.stopPropagation(); }
    select(pathOf(e.target), true);
  }, true);
  addEventListener("submit", function (e) { e.preventDefault(); }, true);
  addEventListener("mouseover", function (e) {
    if (!design || typing || e.target.closest(".e-bar")) return;
    hovered = pathOf(e.target);
    var b = e.target.closest("[data-e]");
    if (b && !typing) b.draggable = true;
  });
  document.documentElement.addEventListener("mouseleave", function () { hovered = null; });
  addEventListener("keydown", function (e) {
    if (typing) { if (e.key === "Escape") { e.preventDefault(); stopTyping(); } return; }
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    var mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    var action = mod && k === "z" ? (e.shiftKey ? "redo" : "undo") : mod && k === "y" ? "redo" : mod && k === "d" ? "duplicate" : k === "delete" || k === "backspace" ? "remove" : k === "escape" ? "deselect" : null;
    if (action && (design || /do$/.test(action))) { e.preventDefault(); post("action", { action: action, path: selected }); }
  });

  /* ---------- typing on the page ---------- */
  addEventListener("dblclick", function (e) {
    if (!design || typing) return;
    var el = e.target.closest("[data-e]"); if (!el) return;
    var key = { text: "html", button: "label", jumbo: "text" }[el.dataset.k];
    if (!key) return;
    e.preventDefault();
    var box = el.dataset.k === "jumbo" ? el.firstChild : el;
    typing = { el: box, key: key, path: pathOf(el), before: box.innerHTML };
    el.draggable = false;
    for (var p = el; p; p = p.parentElement) if (p.draggable && p.dataset) p.draggable = false;
    box.contentEditable = key === "html" ? "true" : "plaintext-only";
    if (box.contentEditable === "inherit") box.contentEditable = "true";
    box.focus();
    post("select", { path: typing.path });
  });
  addEventListener("mousedown", function (e) { if (typing && !typing.el.contains(e.target)) stopTyping(); }, true);
  addEventListener("blur", function () { if (typing) stopTyping(); });
  addEventListener("paste", function (e) {
    if (!typing) return;
    e.preventDefault(); document.execCommand("insertText", false, (e.clipboardData || window.clipboardData).getData("text/plain"));
  }, true);
  function stopTyping() {
    var t = typing; typing = null;
    t.el.removeAttribute("contenteditable"); getSelection().removeAllRanges();
    if (t.el.innerHTML === t.before) return;
    if (t.key === "html") [].forEach.call(t.el.querySelectorAll("a[href]"), function (a) {   // undo the preview's own link routing
      var u = new URL(a.href, location.href); if (u.pathname === location.pathname && u.searchParams.get("page")) a.setAttribute("href", u.searchParams.get("page"));
    });
    post("text", { path: t.path, key: t.key, value: t.key === "html" ? t.el.innerHTML : t.el.textContent.trim() });
  }

  /* ---------- dragging ---------- */
  var BLOCK_LIST = /(^|\.)(children|details|header)$/;
  function listOf(path) { var m = /^(.*)\.(\d+)$/.exec(path || ""); return m ? { list: m[1], index: Number(m[2]) } : null; }
  function takesBlocks(list) {
    if (BLOCK_LIST.test(list)) return true;
    var m = /^(\d+)\.items$/.exec(list), sec = m && find(m[1]);
    return !!(sec && sec.dataset.type === "marquee");
  }
  addEventListener("dragstart", function (e) {
    if (!design || typing) { e.preventDefault(); return; }
    var path = e.target.closest && e.target.closest(".e-bar") ? selected : pathOf(e.target), at = listOf(path);
    if (!path || path.charAt(0) === "@" || (path.indexOf(".") > 0 && !at)) { e.preventDefault(); return; }
    e.dataTransfer.setData("text/plain", "sellify"); e.dataTransfer.effectAllowed = "move";
    dragging = { kind: path.indexOf(".") < 0 ? "section" : takesBlocks(at.list) ? "block" : "item", path: path };
    hovered = null;
    post("drag", { path: path });
  }, true);
  function axisOf(el) { var s = getComputedStyle(el); return /flex/.test(s.display) ? /^row/.test(s.flexDirection) : /grid/.test(s.display) && s.gridTemplateColumns.split(" ").length > 1; }
  function parentBox(el) { var p = el.parentElement; while (p && getComputedStyle(p).display === "contents") p = p.parentElement; return p; }
  /** Drop beside `el`, which sits in a list. */
  function beside(path, el, x, y) {
    var at = listOf(path), r = rect(el); if (!at || !r) return null;
    var row = axisOf(parentBox(el)), after = row ? x > r.left + r.width / 2 : y > r.top + r.height / 2;
    return { list: at.list, index: at.index + (after ? 1 : 0), line: row ? { left: (after ? r.right : r.left) - 2, top: r.top, width: 4, height: r.height } : { left: r.left, top: (after ? r.bottom : r.top) - 2, width: r.width, height: 4 } };
  }
  /** Drop inside a container whose blocks are in `list`, at the gap nearest the pointer. */
  function inside(list, box, x, y) {
    var kids = [], sec = find(list.split(".")[0]), rel = list.slice(list.indexOf(".") + 1), best = null, dist = Infinity;
    [].forEach.call(sec.querySelectorAll('[data-e^="' + rel + '."]'), function (k) { if (/^\d+$/.test(k.dataset.e.slice(rel.length + 1)) && !kids.some(function (o) { return o.dataset.e === k.dataset.e; })) kids.push(k); });
    kids.forEach(function (k) {
      var r = rect(k); if (!r) return;
      var dx = Math.max(r.left - x, 0, x - r.right), dy = Math.max(r.top - y, 0, y - r.bottom), d = dx * dx + dy * dy;
      if (d < dist) { dist = d; best = k; }
    });
    if (best) return beside(sec.dataset.sw + "." + best.dataset.e, best, x, y);
    return { list: list, index: 0, into: box };
  }
  function dropAt(e) {
    var x = e.clientX, y = e.clientY, sec = e.target.closest && e.target.closest("[data-sw]"), main = document.getElementById("main");
    if (dragging.kind === "section") {
      var all = main.querySelectorAll("[data-sw]");
      if (!all.length) return main.classList.contains("is-empty") ? { list: "", index: 0, into: main } : null;
      if (!sec) sec = y < all[0].getBoundingClientRect().top + 40 || e.target.closest(".site-header") ? all[0] : all[all.length - 1];
      var r = sec.getBoundingClientRect(), after = y > r.top + r.height / 2 || e.target.closest(".site-footer");
      return { list: "", index: Number(sec.dataset.sw) + (after ? 1 : 0), line: { left: 0, top: (after ? r.bottom : r.top) - 3, width: innerWidth, height: 6 } };
    }
    if (!sec) return null;
    var from = dragging.path, mine = from && find(from);
    if (dragging.kind === "item") {   // slides, cards and posts only move within their own list
      var l = listOf(from).list, it = e.target.closest("[data-e]");
      while (it) { var p = sec.dataset.sw + "." + it.dataset.e, a = listOf(p); if (a && a.list === l) return beside(p, it, x, y); it = it.parentElement && it.parentElement.closest("[data-e]"); }
      return null;
    }
    var el = e.target.closest("[data-e]");
    if (el && !sec.contains(el)) el = null;
    while (el && mine && mine !== el && mine.contains(el)) el = mine;
    for (; el; el = el.parentElement && el.parentElement.closest("[data-e]")) {
      var path = sec.dataset.sw + "." + el.dataset.e, at = listOf(path), r2 = rect(el);
      if (el === mine) return beside(path, el, x, y);
      if (el.dataset.k === "group") {
        var edge = Math.min(10, r2.height / 4, r2.width / 4);
        var onEdge = at && takesBlocks(at.list) && (x < r2.left + edge || x > r2.right - edge || y < r2.top + edge || y > r2.bottom - edge);
        return onEdge ? beside(path, el, x, y) : inside(path + ".children", el, x, y);
      }
      if (at && takesBlocks(at.list)) return beside(path, el, x, y);
      var item = at && /\.items$/.test(at.list) && e.target.closest(".details-content");   // an FAQ answer
      if (item) return inside(path + ".children", item, x, y);
    }
    var root = sec.querySelector('[data-k="group"][data-e="content"]');
    if (root) return inside(sec.dataset.sw + ".content.children", root, x, y);
    var details = sec.querySelector(".product__details");
    return details && details.contains(e.target) ? inside(sec.dataset.sw + ".details", details, x, y) : null;
  }
  function show(t) {
    if (target && target.into) target.into.classList.remove("e-into");
    target = t;
    place(line, t && t.line ? t.line : null);
    if (t && t.into) t.into.classList.add("e-into");
  }
  addEventListener("dragover", function (e) {
    if (!dragging) return;
    show(dropAt(e));
    if (target) { e.preventDefault(); if (e.dataTransfer.effectAllowed !== "copy") e.dataTransfer.dropEffect = "move"; }
    var zone = 70;   // scroll when held near the top or bottom
    if (e.clientY < zone) scrollBy(0, -14); else if (e.clientY > innerHeight - zone) scrollBy(0, 14);
  });
  addEventListener("dragleave", function (e) { if (!e.relatedTarget) show(null); });
  addEventListener("drop", function (e) {
    if (!dragging) return;
    e.preventDefault();
    if (target) post("drop", { list: target.list, index: target.index });
    show(null); dragging = null;
  });
  addEventListener("dragend", function () { show(null); dragging = null; post("dragend", {}); });

  /* ---------- messages from the dashboard ---------- */
  async function run() {   // newest design wins; drawing one takes a moment
    if (busy) return;
    busy = true;
    while (queue) { var m = queue; queue = null; try { await T.paint(m); if (m.top) scrollTo(0, 0); if (selected) reveal(selected); if (follow) { select(follow, false, true); follow = null; } } catch (err) { console.error(err); post("note", { text: "This page could not be drawn: " + err.message }); } }
    busy = false;
    post("painted", {});
  }
  addEventListener("message", function (e) {
    if (e.origin !== location.origin || e.source !== window.parent || !e.data || !e.data.editor) return;
    var d = e.data;
    if (d.editor === "design") { queue = Object.assign({}, d, { top: d.top || (queue && queue.top) }); run(); }
    if (d.editor === "select") select(d.path, false, d.scroll);
    if (d.editor === "dragging") { dragging = d.kind ? { kind: d.kind, path: d.path || null } : null; if (!dragging) show(null); }
    if (d.editor === "mode") { design = d.design; hovered = null; css.disabled = !design; if (!design) { [].forEach.call(document.querySelectorAll('[draggable="true"]'), function (x) { if (!x.closest(".e-bar")) x.removeAttribute("draggable"); }); } }
  });
  post("ready", {});
})();
