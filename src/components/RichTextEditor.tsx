import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  AlignCenter, AlignLeft, AlignRight, Bold, ChevronDown, Code, Columns2, Film, Image as ImageIcon, Italic, Link as LinkIcon, List, ListOrdered,
  MessageSquareQuote, Minus, MousePointerClick, Plus, Redo2, RemoveFormatting, Table as TableIcon, Trash2, Underline, Undo2, ListCollapse,
} from "lucide-react";
import { uploadFile } from "../lib/files";
import { MediaPicker, type MediaKind } from "./MediaPicker";
import { Button, Input, Textarea, cx } from "./ui";

/**
 * Write like in a document, get HTML. Used for product and collection descriptions, pages, blog posts and the theme
 * editor's text.
 *
 * The page being written lives in its own frame: a description's own <style> can't restyle the dashboard, and the
 * frame's content policy keeps scripts in imported HTML from running here. Markup the toolbar doesn't know about is
 * kept as it is, and nothing is rewritten until you type.
 */
const FRAME = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"><style>
html{height:100%}body{margin:0;padding:14px 16px;min-height:calc(100% - 28px);font:15px/1.65 "Instrument Sans Variable",ui-sans-serif,system-ui,sans-serif;color:#151418;outline:none;overflow-wrap:break-word}
body>:first-child{margin-top:0}p{margin:0 0 .8em}h1,h2,h3,h4{line-height:1.25;margin:1.1em 0 .4em}h2{font-size:24px}h3{font-size:19px}h4{font-size:16px}
ul,ol{margin:0 0 .8em;padding-left:1.5em}a{color:#1e5134}img,video{max-width:100%;height:auto;display:block}
blockquote{margin:1em 0;padding-left:14px;border-left:3px solid #cfd4d1;color:#4c4e52}hr{border:0;border-top:1px solid #cfd4d1;margin:1.2em 0;padding:4px 0}
.btn{display:inline-block;background:#151418;color:#fff;text-decoration:none;border-radius:48px;padding:12px 22px}.btn--secondary{background:#fff;color:#151418;border:1px solid}
.rte-cols{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:16px;margin:1em 0}.rte-cols>div{outline:1px dashed #cfd4d1;outline-offset:4px;border-radius:2px}
.rte-note{margin:1em 0;padding:14px 18px;border-radius:10px;background:#eff2f0}.rte-note>:last-child{margin-bottom:0}
.rte-table,table{width:100%;border-collapse:collapse;margin:1em 0}th,td{border:1px solid #cfd4d1;padding:6px 10px;text-align:left;vertical-align:top}
details{border-block:1px solid #cfd4d1;padding:10px 0;margin:1em 0}summary{font-weight:700;cursor:text}
.rte-video{position:relative;aspect-ratio:16/9;margin:1em 0;cursor:pointer}.rte-video iframe,.rte-video video{position:absolute;inset:0;width:100%;height:100%;border:0;pointer-events:none}
[data-rte-on]{outline:3px solid #2f7d4f!important;outline-offset:2px}
body[data-blank]::before{content:attr(data-placeholder);color:#8d9390;position:absolute;pointer-events:none}
</style></head><body></body></html>`;

const OBJECT = "img, hr, .rte-video, video, iframe";
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
/** A link as typed: adds https:// to a bare domain and mailto: to an email; refuses script links. */
export function cleanLink(v: string): string {
  const s = v.trim();
  if (!s || /^(javascript|data|vbscript):/i.test(s)) return "";
  if (/^[^\s@/]+@[^\s@/]+\.\w+$/.test(s)) return "mailto:" + s;
  if (/^(https?:|mailto:|tel:|\/|#)/i.test(s)) return s;
  return /^[\w-]+(\.[\w-]+)+/.test(s) ? "https://" + s : "/" + s;
}
function videoHtml(url: string): string | null {
  const yt = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{6,})/), vm = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
  const src = yt ? `https://www.youtube-nocookie.com/embed/${yt[1]}` : vm ? `https://player.vimeo.com/video/${vm[1]}` : null;
  if (src) return `<div class="rte-video"><iframe src="${src}" title="Video" loading="lazy" allowfullscreen></iframe></div>`;
  return /^(https?:\/\/|\/|data:video)\S+/.test(url) ? `<div class="rte-video"><video src="${esc(url)}" controls playsinline preload="metadata"></video></div>` : null;
}
/** Pasted from Word, Google Docs or a web page: keep the structure, drop their styling. */
function cleanPaste(html: string): string {
  const d = new DOMParser().parseFromString(html, "text/html");
  d.querySelectorAll("script,style,meta,link,title,iframe,object,embed,form,input,button,svg,noscript").forEach(n => n.remove());
  const keep: Record<string, string[]> = { A: ["href"], IMG: ["src", "alt"], TD: ["colspan", "rowspan"], TH: ["colspan", "rowspan"] };
  for (const el of Array.from(d.body.querySelectorAll<HTMLElement>("*")).reverse()) {
    const bold = /^(bold|[6-9]00)$/.test(el.style.fontWeight), italic = el.style.fontStyle === "italic";
    for (const a of Array.from(el.attributes)) if (!(keep[el.tagName] ?? []).includes(a.name)) el.removeAttribute(a.name);
    if (el.tagName === "A") { const h = cleanLink(el.getAttribute("href") ?? ""); if (h) el.setAttribute("href", h); else el.replaceWith(...el.childNodes); }
    else if (el.tagName === "TABLE") el.className = "rte-table";
    else if (el.tagName === "IMG" && !/^https?:/.test(el.getAttribute("src") ?? "")) el.remove();
    else if (el.tagName === "H1") { const h = d.createElement("h2"); h.append(...el.childNodes); el.replaceWith(h); }
    else if (/^(SPAN|FONT|B|O:P)$/.test(el.tagName)) {   // Google Docs wraps everything in a plain <b>
      if (bold || (el.tagName === "B" && !el.querySelector("p,ul,ol,h2,h3,table"))) { const s = d.createElement("strong"); s.append(...el.childNodes); el.replaceWith(s); }
      else if (italic) { const s = d.createElement("em"); s.append(...el.childNodes); el.replaceWith(s); }
      else el.replaceWith(...el.childNodes);
    }
  }
  return d.body.innerHTML;
}

/* The caret as child positions from <body>, so it survives undo. */
type Spot = { path: number[]; offset: number } | null;
const spotOf = (body: HTMLElement): Spot => {
  const s = body.ownerDocument.getSelection(); if (!s?.anchorNode || !body.contains(s.anchorNode)) return null;
  const path: number[] = [];
  for (let n: Node = s.anchorNode; n !== body; n = n.parentNode!) path.unshift(Array.prototype.indexOf.call(n.parentNode!.childNodes, n));
  return { path, offset: s.anchorOffset };
};
const toSpot = (body: HTMLElement, spot: Spot) => {
  let n: Node = body; for (const i of spot?.path ?? []) { const c: Node | undefined = n.childNodes[i]; if (!c) break; n = c; }
  const max = n.nodeType === 3 ? n.nodeValue!.length : n.childNodes.length;
  body.ownerDocument.getSelection()?.collapse(n, Math.min(spot?.offset ?? max, max));
};

const BLOCKS = [["p", "Paragraph"], ["h2", "Large heading"], ["h3", "Medium heading"], ["h4", "Small heading"], ["blockquote", "Quote"]] as const;
interface Active { block: string; bold: boolean; italic: boolean; underline: boolean; ul: boolean; ol: boolean; align: string; link: boolean; cell: boolean }
const IDLE: Active = { block: "p", bold: false, italic: false, underline: false, ul: false, ol: false, align: "left", link: false, cell: false };

export default function RichTextEditor({ value, onChange, siteId, label, placeholder = "Write here…", minHeight = 220, maxHeight = 560, compact }: {
  value: string; onChange(html: string): void; siteId: string; label: string; placeholder?: string; minHeight?: number; maxHeight?: number; compact?: boolean;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const range = useRef<Range | null>(null);
  const emitted = useRef<string | null>(null);      // the value this editor last produced or was given
  const history = useRef<{ html: string; spot: Spot }[]>([]);
  const at = useRef(0);
  const latest = useRef({ onChange, value }); latest.current = { onChange, value };
  const [ready, setReady] = useState(false);
  const [active, setActive] = useState<Active>(IDLE);
  const [object, setObject] = useState<HTMLElement | null>(null);   // the selected image, video or divider
  const [code, setCode] = useState(false);
  const [menu, setMenu] = useState(false);
  const [pick, setPick] = useState<MediaKind | null>(null);
  const [form, setForm] = useState<{ kind: "link" | "button" | "video"; url: string; text: string; tab: boolean } | null>(null);
  const [height, setHeight] = useState(minHeight);
  const [note, setNote] = useState<string | null>(null);
  const [color, setColor] = useState("#000000");

  const body = () => frame.current?.contentDocument?.body ?? null;
  const doc = () => frame.current?.contentDocument ?? null;
  const blank = (b: HTMLElement) => !b.textContent?.trim() && !b.querySelector(OBJECT + ", table, .rte-cols, details, style");
  const measure = useCallback(() => {
    const b = frame.current?.contentDocument?.body; if (!b) return;
    const last = b.lastElementChild as HTMLElement | null;
    setHeight(Math.max(minHeight, Math.min(maxHeight, last ? last.offsetTop + last.offsetHeight + 40 : 0)));
    b.toggleAttribute("data-blank", blank(b) && !b.querySelector("ul,ol,h2,h3,h4,blockquote"));
  }, [minHeight, maxHeight]);

  /** The HTML to save: what's on the page without the editor's own marks. */
  const read = useCallback(() => {
    const b = frame.current?.contentDocument?.body; if (!b) return "";
    if (blank(b)) return "";
    const c = b.cloneNode(true) as HTMLElement;
    c.querySelectorAll("[data-rte-on]").forEach(x => x.removeAttribute("data-rte-on"));
    c.querySelectorAll("details").forEach(x => { if (x.hasAttribute("data-rte-open")) x.removeAttribute("data-rte-open"); else x.removeAttribute("open"); });
    while (c.lastElementChild?.tagName === "P" && !c.lastElementChild.textContent?.trim() && !c.lastElementChild.querySelector("img,iframe,video") && c.lastChild === c.lastElementChild) c.lastElementChild.remove();
    return c.innerHTML;
  }, []);
  const write = useCallback((html: string) => {
    const b = frame.current?.contentDocument?.body; if (!b) return;
    b.innerHTML = html.trim() ? html : "<p><br></p>";
    b.querySelectorAll("details").forEach(x => { if (x.open) x.setAttribute("data-rte-open", ""); x.open = true; });   // answers stay visible while editing
    setObject(null); range.current = null; measure();
  }, [measure]);

  const snap = useCallback((fresh?: boolean) => {
    const b = frame.current?.contentDocument?.body; if (!b) return;
    const html = read(), h = history.current;
    if (fresh) { history.current = [{ html, spot: null }]; at.current = 0; return; }
    if (h[at.current]?.html === html) return;
    history.current = [...h.slice(0, at.current + 1), { html, spot: spotOf(b) }].slice(-100);
    at.current = history.current.length - 1;
  }, [read]);
  const timer = useRef(0);
  const emit = useCallback(() => {
    const html = read(); emitted.current = html; measure();
    clearTimeout(timer.current); timer.current = window.setTimeout(() => snap(), 350);
    if (html !== latest.current.value) latest.current.onChange(html);
  }, [read, measure, snap]);
  const travel = useCallback((by: -1 | 1) => {
    clearTimeout(timer.current); snap();
    const next = history.current[at.current + by]; if (!next) return;
    at.current += by; write(next.html);
    const b = frame.current!.contentDocument!.body; b.focus(); toSpot(b, next.spot);
    emitted.current = next.html; latest.current.onChange(next.html);
  }, [snap, write]);

  const look = useCallback(() => {
    const d = frame.current?.contentDocument, sel = d?.getSelection(); if (!d || !sel?.rangeCount || !d.body.contains(sel.anchorNode)) return;
    range.current = sel.getRangeAt(0).cloneRange();
    const n = sel.anchorNode!, el = (n.nodeType === 1 ? n : n.parentElement) as HTMLElement;
    const on = (c: string) => { try { return d.queryCommandState(c); } catch { return false; } };
    const block = el.closest("p,h1,h2,h3,h4,h5,h6,blockquote")?.tagName.toLowerCase() ?? "p";
    setActive({ block: block === "h1" ? "h2" : /h[56]/.test(block) ? "h4" : el.closest("blockquote") ? "blockquote" : block, bold: on("bold"), italic: on("italic"), underline: on("underline"),
      ul: on("insertUnorderedList"), ol: on("insertOrderedList"), align: on("justifyCenter") ? "center" : on("justifyRight") ? "right" : "left", link: !!el.closest("a"), cell: !!el.closest("td,th") });
  }, []);

  const upload = useCallback(async (files: File[]) => {
    setNote("Uploading…");
    try { for (const f of files) { const up = await uploadFile(siteId, f); insertBlock(`<p><img src="${esc(up.url)}" alt=""></p>`); } setNote(null); }
    catch (e: any) { setNote(`Upload failed: ${e.message}`); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteId]);

  /** Runs once per frame document. */
  const setup = () => {
    const d = frame.current?.contentDocument; if (!d?.body || d.body.isContentEditable) return;
    const b = d.body;
    b.contentEditable = "true"; b.setAttribute("data-placeholder", placeholder); b.setAttribute("role", "textbox"); b.setAttribute("aria-multiline", "true"); b.setAttribute("aria-label", label);
    d.execCommand("defaultParagraphSeparator", false, "p");
    write(latest.current.value); emitted.current = latest.current.value; snap(true);
    b.addEventListener("input", emit);
    d.addEventListener("selectionchange", look);
    b.addEventListener("load", measure, true);
    d.addEventListener("click", e => {
      const t = e.target as HTMLElement;
      if (t.closest("a, summary")) e.preventDefault();
      const o = t.closest<HTMLElement>(".rte-video") ?? t.closest<HTMLElement>(OBJECT);
      b.querySelectorAll("[data-rte-on]").forEach(x => x.removeAttribute("data-rte-on"));
      o?.setAttribute("data-rte-on", ""); setObject(o); setMenu(false);
      // clicking under a table, video or box at the very end gives you a line to type on
      if ((t === b || t === d.documentElement) && b.lastElementChild && !/^(P|H\d|UL|OL)$/.test(b.lastElementChild.tagName)) { b.insertAdjacentHTML("beforeend", "<p><br></p>"); d.getSelection()?.collapse(b.lastElementChild!, 0); }
    });
    d.addEventListener("keydown", e => {
      const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase(), chosen = b.querySelector<HTMLElement>("[data-rte-on]");
      if (k === "escape") setMenu(false);
      if (mod && k === "z") { e.preventDefault(); travel(e.shiftKey ? 1 : -1); return; }
      if (mod && k === "y") { e.preventDefault(); travel(1); return; }
      if (mod && k === "k") { e.preventDefault(); openLink(); return; }
      if (chosen && (e.key === "Delete" || e.key === "Backspace")) { e.preventDefault(); dropObject(chosen); return; }
      if (chosen && !mod && e.key !== "Shift") { chosen.removeAttribute("data-rte-on"); setObject(null); }
      const sum = (d.getSelection()?.anchorNode as Node | null)?.parentElement?.closest("summary") ?? null;
      if (sum && e.key === " ") { e.preventDefault(); d.execCommand("insertText", false, " "); }
      if (sum && e.key === "Enter") { e.preventDefault(); if (!sum.nextElementSibling) sum.insertAdjacentHTML("afterend", "<p><br></p>"); d.getSelection()?.collapse(sum.nextElementSibling!, 0); }
    });
    b.addEventListener("keyup", e => { if (e.key === " " && (e.target as HTMLElement).closest?.("summary")) e.preventDefault(); });
    b.addEventListener("paste", e => {
      const cd = e.clipboardData; if (!cd) return;
      const html = cd.getData("text/html"), imgs = Array.from(cd.files).filter(f => f.type.startsWith("image/"));
      if (html) { e.preventDefault(); d.execCommand("insertHTML", false, cleanPaste(html)); b.querySelectorAll('span[style="font-weight: normal;"]').forEach(x => x.replaceWith(...x.childNodes)); emit(); }
      else if (imgs.length) { e.preventDefault(); upload(imgs); }
    });
    b.addEventListener("dragover", e => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); });
    b.addEventListener("drop", e => { const imgs = Array.from(e.dataTransfer?.files ?? []).filter(f => f.type.startsWith("image/")); if (imgs.length) { e.preventDefault(); upload(imgs); } });
    setReady(true);
  };
  // The value changed from outside (undo in the theme editor, another product): show it.
  useEffect(() => { if (ready && !code && value !== emitted.current) { write(value); emitted.current = value; snap(true); } }, [value, ready, code, write, snap]);
  useEffect(() => () => clearTimeout(timer.current), []);

  /* ---------- commands ---------- */
  const focus = () => {
    const d = doc(), b = body(); if (!d || !b) return null;
    b.focus(); const s = d.getSelection();
    if (range.current && b.contains(range.current.startContainer)) { s?.removeAllRanges(); s?.addRange(range.current); }
    else if (!s?.rangeCount || !b.contains(s.anchorNode)) toSpot(b, { path: [Math.max(0, b.childNodes.length - 1)], offset: 9999 });
    return d;
  };
  const run = (cmd: string, arg?: string, css = false) => { const d = focus(); if (!d) return; clearTimeout(timer.current); snap();   // each button press is its own undo step
     d.execCommand("styleWithCSS", false, String(css)); d.execCommand(cmd, false, arg); if (/List$/.test(cmd)) tidyLists(d); emit(); snap(); look(); };
  /** Browsers put a new list inside the paragraph it came from, which isn't valid HTML: take it out. */
  const tidyLists = (d: Document) => {
    const sel = d.getSelection(), from = sel && [sel.anchorNode, sel.anchorOffset, sel.focusNode, sel.focusOffset] as const;
    const bad = Array.from(d.body.querySelectorAll("p > ul, p > ol")).map(l => l.parentElement!);
    const loose = Array.from(d.body.childNodes).filter(n => n.nodeType === 3 ? n.nodeValue?.trim() : /^(A|B|BR|EM|FONT|I|S|SPAN|STRONG|U)$/.test(n.nodeName));
    if (!bad.length && !loose.length) return;
    new Set(bad).forEach(p => p.replaceWith(...Array.from(p.childNodes).filter(n => !(n.nodeName === "BR" || (n.nodeType === 3 && !n.nodeValue?.trim())))));
    for (const n of loose) {   // leaving a list can drop its text straight onto the page: give it a paragraph
      if (n.previousSibling && (n.previousSibling as HTMLElement).dataset?.rteWrap) n.previousSibling.appendChild(n);
      else { const w = d.createElement("p"); w.dataset.rteWrap = "1"; n.parentNode!.insertBefore(w, n); w.appendChild(n); }
    }
    d.querySelectorAll("[data-rte-wrap]").forEach(x => x.removeAttribute("data-rte-wrap"));
    if (from?.[0] && from[2]) sel!.setBaseAndExtent(from[0], from[1], from[2], from[3]);
  };
  function insertBlock(html: string) {
    const d = focus(), b = body(); if (!d || !b) return;
    clearTimeout(timer.current); snap();
    let n: Node | null = d.getSelection()?.anchorNode ?? null;
    // Stay inside a column, box or answer; otherwise go after the current top-level block.
    const home = ((n?.nodeType === 1 ? n as Element : n?.parentElement)?.closest(".rte-cols > div, .rte-note, td, th") as HTMLElement | null) ?? b;
    while (n && n !== home && n.parentNode !== home) n = n.parentNode;
    const here = n && n !== home ? n as HTMLElement : null, tpl = d.createElement("template"); tpl.innerHTML = html;
    const first = tpl.content.firstElementChild as HTMLElement;
    if (here) here.after(tpl.content); else home.append(tpl.content);
    if (here?.nodeType === 1 && here.tagName === "P" && !here.textContent?.trim() && !here.querySelector("img,video,iframe")) here.remove();
    const last = home.lastElementChild!;
    if (last === first || first.contains(last)) last.insertAdjacentHTML("afterend", "<p><br></p>");
    const into = first.querySelector("summary, .rte-cols > div > p, td, th, p") ?? (first.matches(".rte-cols") ? first.querySelector("p") : null);
    d.getSelection()?.collapse(into && !into.querySelector("img") ? into : first.nextElementSibling ?? first, 0);
    emit(); look(); first.scrollIntoView({ block: "nearest" });
  }
  function dropObject(o: HTMLElement) {
    const p = o.parentElement; o.remove(); if (p && p.tagName === "P" && !p.childNodes.length) p.innerHTML = "<br>";
    setObject(null); emit();
  }
  const linkAt = () => { const n = range.current?.startContainer; return ((n?.nodeType === 1 ? n as Element : n?.parentElement)?.closest("a") ?? null) as HTMLAnchorElement | null; };
  function openLink() { const a = linkAt(); setForm({ kind: "link", url: a?.getAttribute("href") ?? "", text: a?.textContent ?? range.current?.toString() ?? "", tab: a?.target === "_blank" }); }
  const applyForm = () => {
    if (!form) return;
    if (form.kind === "video") { const html = videoHtml(form.url.trim()); if (!html) { setNote("Paste a YouTube, Vimeo or MP4 link."); return; } insertBlock(html); }
    else {
      const url = cleanLink(form.url); if (!url) { setNote("Enter a web address or a page on your store, like /collections/all."); return; }
      const attrs = ` href="${esc(url)}"${form.tab ? ' target="_blank" rel="noopener"' : ""}`, text = form.text.trim();
      if (form.kind === "button") insertBlock(`<p><a class="btn btn--primary"${attrs}>${esc(text || "Shop now")}</a></p>`);
      else {
        const a = linkAt();
        if (a) { a.setAttribute("href", url); if (form.tab) { a.target = "_blank"; a.rel = "noopener"; } else { a.removeAttribute("target"); a.removeAttribute("rel"); } if (text && text !== a.textContent) a.textContent = text; emit(); }
        else if (range.current && !range.current.collapsed && text === range.current.toString().trim()) {
          run("createLink", url); if (form.tab) { look(); const n = linkAt(); if (n) { n.target = "_blank"; n.rel = "noopener"; emit(); } }
        } else run("insertHTML", `<a${attrs}>${esc(text || url)}</a>&nbsp;`);
      }
    }
    setForm(null); setNote(null);
  };
  const table = (act: "row" | "col" | "-row" | "-col" | "del") => {
    const n = range.current?.startContainer, cell = (n?.nodeType === 1 ? n as Element : n?.parentElement)?.closest("td,th") as HTMLTableCellElement | null, t = cell?.closest("table"); if (!cell || !t) return;
    const row = cell.parentElement as HTMLTableRowElement, i = cell.cellIndex;
    if (act === "row") { const r = doc()!.createElement("tr"); r.innerHTML = "<td><br></td>".repeat(row.cells.length); (row.closest("thead") ? t.tBodies[0] ?? t : row).insertAdjacentElement(row.closest("thead") ? "afterbegin" : "afterend", r); }
    if (act === "col") Array.from(t.rows).forEach(r => { const c = doc()!.createElement(r.cells[0]?.tagName ?? "td"); c.innerHTML = "<br>"; (r.cells[i] ?? r.lastElementChild)?.after(c); });
    if (act === "-row") { if (t.rows.length > 1) row.remove(); else t.remove(); }
    if (act === "-col") { if (row.cells.length > 1) Array.from(t.rows).forEach(r => r.cells[i]?.remove()); else t.remove(); }
    if (act === "del") t.remove();
    range.current = null; emit();
  };
  const styleObject = (patch: Partial<CSSStyleDeclaration>) => { if (object) { Object.assign(object.style, patch); emit(); } };

  const tool = (title: string, icon: ReactNode, fn: () => void, on = false) => (
    <button type="button" title={title} aria-label={title} aria-pressed={on} disabled={code} onMouseDown={e => e.preventDefault()} onClick={fn}
      className={cx("grid size-8 shrink-0 place-items-center rounded-md [&_svg]:size-4 disabled:opacity-40", on ? "bg-zinc-900 text-white" : "text-zinc-700 hover:bg-zinc-200")}>{icon}</button>);
  const sep = <span className="mx-0.5 h-5 w-px shrink-0 bg-zinc-300" />;
  const item = (icon: ReactNode, name: string, text: string, fn: () => void) => (
    <button type="button" key={name} role="menuitem" onMouseDown={e => e.preventDefault()} onClick={() => { setMenu(false); fn(); }} className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-zinc-100 [&_svg]:size-4">
      <span className="grid size-8 shrink-0 place-items-center rounded-md border border-zinc-200">{icon}</span><span><span className="block text-sm font-medium">{name}</span><span className="block text-xs text-zinc-500">{text}</span></span></button>);

  return (
    <div className="rounded-xl border border-zinc-200 bg-white focus-within:border-zinc-900">
      <div role="toolbar" aria-label={`${label} formatting`} className="relative flex flex-wrap items-center gap-0.5 rounded-t-xl border-b border-zinc-200 bg-zinc-50 p-1">
        <select value={active.block} disabled={code} onChange={e => run("formatBlock", `<${e.target.value}>`)} aria-label="Paragraph style" className="h-8 rounded-md bg-transparent px-1.5 text-sm hover:bg-zinc-200">
          {BLOCKS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        {sep}
        {tool("Bold", <Bold />, () => run("bold"), active.bold)}{tool("Italic", <Italic />, () => run("italic"), active.italic)}{tool("Underline", <Underline />, () => run("underline"), active.underline)}
        
        <label title="Text color" className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-md hover:bg-zinc-200"><span className="text-sm font-semibold leading-none">A<span className="mt-0.5 block h-1 rounded-sm" style={{ background: color }} /></span>
          <input type="color" aria-label="Text color" disabled={code} value={color} onChange={e => { setColor(e.target.value); run("foreColor", e.target.value, true); }} className="sr-only" /></label>
        {tool("Link (Ctrl+K)", <LinkIcon />, openLink, active.link)}
        {sep}
        {tool("Align left", <AlignLeft />, () => run("justifyLeft", undefined, true), active.align === "left")}{tool("Center", <AlignCenter />, () => run("justifyCenter", undefined, true), active.align === "center")}{tool("Align right", <AlignRight />, () => run("justifyRight", undefined, true), active.align === "right")}
        {sep}
        {tool("Bulleted list", <List />, () => run("insertUnorderedList"), active.ul)}{tool("Numbered list", <ListOrdered />, () => run("insertOrderedList"), active.ol)}
        {sep}
        {tool("Clear formatting", <RemoveFormatting />, () => { run("removeFormat"); })}{tool("Undo", <Undo2 />, () => travel(-1))}{tool("Redo", <Redo2 />, () => travel(1))}
        <div onKeyDown={e => { if (menu && e.key === "Escape") { e.stopPropagation(); setMenu(false); } }}>
          <button type="button" disabled={code} aria-haspopup="menu" aria-expanded={menu} onMouseDown={e => e.preventDefault()} onClick={() => setMenu(m => !m)} className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-sm font-medium hover:bg-zinc-200 disabled:opacity-40"><Plus className="size-4" />Insert<ChevronDown className="size-3.5" /></button>
          {menu && <><div className="fixed inset-0 z-30" onClick={() => setMenu(false)} />
            <div role="menu" className={cx("absolute right-1 top-full z-40 mt-1 grid max-h-[60vh] w-64 max-w-[calc(100%-0.5rem)] gap-0.5 overflow-y-auto rounded-xl border border-zinc-200 bg-white p-1.5 shadow-xl", !compact && "sm:w-[30rem] sm:grid-cols-2")}>
              {item(<ImageIcon />, "Image", "Upload or pick from Files", () => setPick("image"))}
              {item(<Film />, "Video", "YouTube, Vimeo or a link", () => setForm({ kind: "video", url: "", text: "", tab: false }))}
              {item(<Film />, "Uploaded video", "MP4 from your Files", () => setPick("video"))}
              {item(<MousePointerClick />, "Button", "A link that stands out", () => setForm({ kind: "button", url: "", text: "Shop now", tab: false }))}
              {item(<Columns2 />, "Two columns", "Side by side, stacked on phones", () => insertBlock('<div class="rte-cols"><div><p>First column</p></div><div><p>Second column</p></div></div>'))}
              {item(<ListCollapse />, "Question & answer", "Opens when it's clicked", () => insertBlock('<details class="rte-faq" open><summary>Question</summary><p>Answer</p></details>'))}
              {item(<MessageSquareQuote />, "Highlighted box", "For a tip or a note", () => insertBlock('<div class="rte-note"><p>Good to know: </p></div>'))}
              {item(<TableIcon />, "Table", "Specs, sizes, what's included", () => insertBlock(`<table class="rte-table"><thead><tr><th>Heading</th><th>Heading</th></tr></thead><tbody>${"<tr><td><br></td><td><br></td></tr>".repeat(2)}</tbody></table>`))}
              {item(<Minus />, "Divider", "A line between parts", () => insertBlock("<hr>"))}
            </div></>}
        </div>
        <button type="button" onClick={() => { if (code) { setCode(false); } else { setObject(null); setForm(null); setCode(true); } }} aria-pressed={code} title={code ? undefined : "HTML: for code you've been given to paste in"} aria-label={code ? undefined : "HTML"} className={cx("ml-auto inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs", code ? "bg-zinc-900 text-white" : "text-zinc-500 hover:bg-zinc-200")}><Code className="size-3.5" />{code && "Back to editor"}</button>
      </div>

      {form && (
        <form className="flex flex-wrap items-center gap-2 border-b border-zinc-200 bg-white p-2" onSubmit={e => { e.preventDefault(); e.stopPropagation(); applyForm(); }}>
          {form.kind !== "video" && <Input value={form.text} onChange={e => setForm({ ...form, text: e.target.value })} placeholder="Text" aria-label="Text" className="w-36" />}
          <Input autoFocus value={form.url} onChange={e => setForm({ ...form, url: e.target.value })} placeholder={form.kind === "video" ? "YouTube, Vimeo or MP4 link" : "Link, e.g. /collections/all"} aria-label="Link" className="min-w-40 flex-1" />
          {form.kind !== "video" && <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={form.tab} onChange={e => setForm({ ...form, tab: e.target.checked })} />New tab</label>}
          <Button type="submit" variant="primary" className="!py-1.5">{form.kind === "link" ? "Apply" : "Insert"}</Button>
          {form.kind === "link" && active.link && <Button type="button" variant="ghost" className="!py-1.5" onClick={() => { const a = linkAt(); if (a) { a.replaceWith(...Array.from(a.childNodes)); range.current = null; emit(); } setForm(null); }}>Remove link</Button>}
          <Button type="button" variant="ghost" className="!py-1.5" onClick={() => { setForm(null); setNote(null); }}>Cancel</Button>
        </form>
      )}
      {note && <p role="status" className="border-b border-zinc-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">{note}</p>}
      {object && !code && (
        <div className="flex flex-wrap items-center gap-2 border-b border-zinc-200 bg-zinc-50 px-2 py-1.5 text-xs">
          {object.tagName === "IMG" && <>
            <Input key={object.getAttribute("src")} defaultValue={object.getAttribute("alt") ?? ""} onChange={e => { object.setAttribute("alt", e.target.value); emit(); }} placeholder="Describe the image (for search and screen readers)" aria-label="Image description" className="min-w-40 flex-1 !py-1 !text-xs" />
          </>}
          {object.tagName !== "HR" && <>
            <span className="text-zinc-500">Size</span>{["25%", "50%", "75%", "100%"].map(w => <button type="button" key={w} className="rounded px-1.5 py-1 hover:bg-zinc-200" onClick={() => styleObject({ width: w })}>{w}</button>)}
            <button type="button" title="Left" className="rounded p-1 hover:bg-zinc-200" onClick={() => styleObject({ marginLeft: "0", marginRight: "auto" })}><AlignLeft className="size-4" /></button>
            <button type="button" title="Center" className="rounded p-1 hover:bg-zinc-200" onClick={() => styleObject({ marginLeft: "auto", marginRight: "auto" })}><AlignCenter className="size-4" /></button>
            <button type="button" title="Right" className="rounded p-1 hover:bg-zinc-200" onClick={() => styleObject({ marginLeft: "auto", marginRight: "0" })}><AlignRight className="size-4" /></button>
          </>}
          <button type="button" className="ml-auto inline-flex items-center gap-1 rounded px-1.5 py-1 text-red-600 hover:bg-red-50" onClick={() => dropObject(object)}><Trash2 className="size-3.5" />Remove</button>
        </div>
      )}
      {active.cell && !object && !code && (
        <div className="flex flex-wrap items-center gap-1 border-b border-zinc-200 bg-zinc-50 px-2 py-1.5 text-xs">
          <span className="mr-1 text-zinc-500">Table</span>
          {([["row", "Add row"], ["col", "Add column"], ["-row", "Delete row"], ["-col", "Delete column"], ["del", "Delete table"]] as const).map(([a, l]) =>
            <button type="button" key={a} onMouseDown={e => e.preventDefault()} onClick={() => table(a)} className="rounded px-1.5 py-1 hover:bg-zinc-200">{l}</button>)}
        </div>
      )}

      <iframe ref={frame} title={label} srcDoc={FRAME} onLoad={setup} className={cx("block w-full rounded-b-xl", code && "hidden")} style={{ height }} />
      {code && <Textarea rows={compact ? 8 : 14} value={value} onChange={e => onChange(e.target.value)} aria-label={`${label} HTML`} spellCheck={false} className="!rounded-t-none !border-0 font-mono text-xs" />}
      {pick && <MediaPicker siteId={siteId} kind={pick} onClose={() => setPick(null)}
        onPick={(url, name) => { setPick(null); insertBlock(pick === "image" ? `<p><img src="${esc(url)}" alt="${esc(name.replace(/\.\w+$/, "").replace(/[-_]+/g, " "))}"></p>` : videoHtml(url) ?? ""); }} />}
    </div>
  );
}
