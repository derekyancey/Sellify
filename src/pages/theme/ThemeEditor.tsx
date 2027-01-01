import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ChevronDown, ChevronRight, Copy, Eye, EyeOff, GripVertical, Layers, Monitor, MousePointer2, Palette, PanelBottom, PanelTop, Plus, Redo2, Smartphone, Trash2, Undo2 } from "lucide-react";
import { useSite, useStorePath } from "../../context/Site";
import { isDemo } from "../../lib/appwrite";
import { list } from "../../lib/data";
import { editorUrl, loadDesign, publishDesign, saveDrafts, templateName, type Design, type Json, type LoadedDesign, type Template } from "../../lib/themes";
import type { Product } from "../../lib/types";
import { slug } from "../../lib/urls";
import { useAsync } from "../../lib/useAsync";
import { Button, ErrorBox, Loading, cx } from "../../components/ui";
import { BLOCKS, SECTIONS, blockList, branches, change, copyOf, inList, insertAt, makeSection, move, nameOf, nodeAt, removeAt, spotOf, type Branch, type Preset } from "./design";
import { IconBtn, LINKS_ID } from "./fields";
import Inspector, { type InspectorCtx } from "./Inspector";
import { FooterPanel, HeaderPanel, StylePanel } from "./ThemePanels";

/** Online store → Themes → Customize: the store's own design, on the page, with sections and blocks to drag. */
export default function ThemeEditor() {
  const { themeId = "" } = useParams();
  const { site } = useSite(); const s = site!;
  const data = useAsync(async () => {
    const [design, products, collections, articles, pages] = await Promise.all([loadDesign(themeId, s.$id), list("products", s.$id), list("collections", s.$id), list("articles", s.$id).catch(() => []), list("pages", s.$id).catch(() => [])]);
    return { design, products, collections, pages, blogs: [...new Set(articles.map(a => a.blogHandle))] };
  }, [themeId, s.$id]);
  if (data.error) return <div className="p-8"><ErrorBox error={data.error} /></div>;
  if (!data.data) return <div className="p-8"><Loading label="Opening your design…" /></div>;
  const { design, products, collections, pages, blogs } = data.data;
  return <Editor themeId={themeId} loaded={design} products={products} collections={collections.map(c => ({ handle: c.handle, title: c.title }))} pages={pages.map(p => ({ handle: p.handle, title: p.title }))} blogs={blogs.length ? blogs : ["news"]} />;
}

interface Hist { past: Design[]; now: Design; future: Design[] }
interface Dragged { kind: Branch["kind"]; path?: string; preset?: Preset }
type Tab = "page" | "add" | "style";
const DEVICE = { desktop: 1280, mobile: 390 };

function Editor({ themeId, loaded, products, collections, pages, blogs }: { themeId: string; loaded: LoadedDesign; products: Product[]; collections: InspectorCtx["collections"]; pages: { handle: string; title: string }[]; blogs: string[] }) {
  const { site } = useSite(); const s = site!;
  const navigate = useNavigate(), sp = useStorePath();
  const [hist, setHist] = useState<Hist>({ past: [], now: loaded.design, future: [] });
  const [published, setPublished] = useState<Design>(loaded.published);
  const [saved, setSaved] = useState<Design>(loaded.design);
  const [view, setView] = useState<{ name: string | null; path: string }>(() => {   // ?design=product.x&product=handle opens that page, e.g. from a product
    const q = new URLSearchParams(location.search), name = q.get("design"), handle = q.get("product");
    return name && name !== "index" && loaded.design[name] ? { name, path: `/products/${handle || products.find(p => p.status === "active")?.handle || "sample"}` } : { name: "index", path: "/" };
  });
  const [sel, setSel] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("page");
  const [device, setDevice] = useState<keyof typeof DEVICE>("desktop");
  const [trying, setTrying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [drawn, setDrawn] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const ready = useRef(false);
  const dragged = useRef<Dragged | null>(null);
  const lastTag = useRef({ tag: "", at: 0 });

  const design = hist.now, theme = design.theme;
  const template: Template | null = (view.name && design[view.name]) || null;
  const isProduct = !!view.name?.startsWith("product");
  const changed = useMemo(() => Object.keys(design).filter(n => design[n] !== published[n]), [design, published]);
  const unsaved = useMemo(() => Object.keys(design).filter(n => design[n] !== saved[n]), [design, saved]);
  const ctx: InspectorCtx = useMemo(() => ({ siteId: s.$id, theme, products, collections, blogs }), [s.$id, theme, products, collections, blogs]);

  /* ---------- changing the design ---------- */
  /** `tag` groups quick changes to the same thing (typing, dragging a slider) into one undo step. */
  const edit = useCallback((fn: (d: Design) => Design, tag = "") => {
    const now = Date.now(), join = !!tag && tag === lastTag.current.tag && now - lastTag.current.at < 1000;
    lastTag.current = { tag, at: now };
    setHist(h => { const next = fn(h.now); return next === h.now ? h : { past: join ? h.past : [...h.past.slice(-99), h.now], now: next, future: [] }; });
    setMsg(null);
  }, []);
  const undo = useCallback(() => { lastTag.current.tag = ""; setHist(h => h.past.length ? { past: h.past.slice(0, -1), now: h.past[h.past.length - 1], future: [h.now, ...h.future] } : h); }, []);
  const redo = useCallback(() => { lastTag.current.tag = ""; setHist(h => h.future.length ? { past: [...h.past, h.now], now: h.future[0], future: h.future.slice(1) } : h); }, []);
  const editPage = useCallback((fn: (t: Template) => Template, tag?: string) => { const n = view.name; if (n) edit(d => { const t = fn(d[n]); return t === d[n] ? d : { ...d, [n]: t }; }, tag); }, [edit, view.name]);
  const setTheme = useCallback((patch: Json) => edit(d => ({ ...d, theme: { ...d.theme, ...patch } }), "theme:" + Object.keys(patch).join()), [edit]);
  const patchNode = useCallback((path: string, patch: Json) => editPage(t => nodeAt(t, path) ? change(t, path, n => ({ ...n, ...patch })) : t, `${path}:${Object.keys(patch).join()}`), [editPage]);

  const pick = useCallback((path: string | null, scroll = true) => { setSel(path); frame.current?.contentWindow?.postMessage({ editor: "select", path, scroll }, location.origin); }, []);

  const drop = useCallback((where: string, index: number) => {
    const d = dragged.current; dragged.current = null;
    if (!d || !template) return;
    if (d.preset) {
      const node = d.kind === "section" ? makeSection(d.preset) : d.preset.make();
      editPage(t => insertAt(t, where, index, node)); pick(inList(where, index), false); setTab("page");
    } else if (d.path) {
      const r = move(template, d.path, where, index);
      if (r) { editPage(() => r.template); pick(r.path, false); }
    }
  }, [template, editPage, pick]);

  /** Click instead of drag: after what's selected, or in a new section. */
  const addPreset = (p: Preset, kind: "section" | "block") => {
    if (!template) return;
    const secIndex = sel && /^\d/.test(sel) ? Number(sel.split(".")[0]) : template.sections.length - 1;
    if (kind === "section") { editPage(t => insertAt(t, "", secIndex + 1, makeSection(p))); pick(String(secIndex + 1)); setTab("page"); return; }
    let to: { list: string; index: number } | null = null;
    for (let path = sel && /^\d/.test(sel) ? sel : ""; path && !to; path = path.includes(".") ? path.slice(0, path.lastIndexOf(".")) : "") {
      const n = nodeAt(template, path); if (!n || Array.isArray(n)) continue;
      const own = blockList(path, n), spot = spotOf(path);
      if (own) { const l = nodeAt(template, own); to = { list: own, index: Array.isArray(l) ? l.length : 0 }; }
      else if (n.t && spot && /(^|\.)(children|details|items|header)$/.test(spot.list)) to = { list: spot.list, index: spot.index + 1 };
    }
    if (to) { const at = to; editPage(t => insertAt(t, at.list, at.index, p.make())); pick(inList(at.list, at.index)); }
    else {
      const sec = makeSection(SECTIONS.find(x => x.id === "text")!); sec.content.children = [p.make()];
      editPage(t => insertAt(t, "", secIndex + 1, sec)); pick(`${secIndex + 1}.content.children.0`);
    }
    setTab("page");
  };

  const act = useCallback((action: string, path: string | null) => {
    if (action === "undo") return undo();
    if (action === "redo") return redo();
    if (action === "deselect") return pick(null);
    const spot = path && spotOf(path); if (!path || !spot || !template) return;
    const siblings = (nodeAt(template, spot.list) as Json[]).length;
    if (action === "remove") { editPage(t => removeAt(t, path)); pick(null); }
    if (action === "duplicate") { editPage(t => insertAt(t, spot.list, spot.index + 1, copyOf(nodeAt(t, path)))); pick(inList(spot.list, spot.index + 1)); }
    if (action === "up" && spot.index > 0) { const r = move(template, path, spot.list, spot.index - 1); if (r) { editPage(() => r.template); pick(r.path); } }
    if (action === "down" && spot.index < siblings - 1) { const r = move(template, path, spot.list, spot.index + 2); if (r) { editPage(() => r.template); pick(r.path); } }
    if (action === "hide") editPage(t => change(t, path, n => ({ ...n, hidden: n.hidden ? undefined : true })));
  }, [template, editPage, pick, undo, redo]);

  /* ---------- which page ---------- */
  const productTemplates: { suffix: string; label: string; custom?: boolean }[] = theme.productTemplates ?? [];
  const openPage = useCallback((name: string | null, path?: string) => {
    const suffix = name?.startsWith("product") ? name.slice(8) : null;
    const forProduct = () => { const on = products.filter(p => p.status === "active" || p.status === "unlisted"); const p = on.find(x => (x.templateSuffix ?? "") === suffix) ?? on[0]; return `/products/${p ? p.handle || p.$id : "sample"}`; };
    setSel(null); setDrawn(false); setView({ name, path: path ?? (name === "index" ? "/" : forProduct()) });
    frame.current?.contentWindow?.postMessage({ editor: "select", path: null }, location.origin);
  }, [products]);
  useEffect(() => { if (view.name && !design[view.name]) openPage("index"); }, [view.name, design, openPage]);   // undid a new page design
  const goTo = useCallback((path: string) => {
    const h = path.match(/^\/(?:collections\/[^/]+\/)?products\/([^/?#]+)/)?.[1];
    if (path === "/") return openPage("index", "/");
    const p = h && products.find(x => x.handle === h || x.$id === h);
    if (p) { const n = templateName(p.templateSuffix ?? ""); return openPage(design[n] ? n : "product", path); }
    openPage(null, path);
  }, [openPage, products, design]);
  const newTemplate = () => {
    const label = prompt("Name this product page design. It starts as a copy of the one you're looking at.")?.trim(); if (!label || !view.name) return;
    const suffix = slug(label).slice(0, 60); if (!suffix || design[templateName(suffix)]) { setMsg("That name is already used."); return; }
    const from = design[view.name];
    edit(d => ({ ...d, [templateName(suffix)]: structuredClone(from), theme: { ...d.theme, productTemplates: [...productTemplates, { suffix, label, custom: true }] } }));
    setSel(null); setView(v => ({ ...v, name: templateName(suffix) }));
    setMsg(`“${label}” is ready. After publishing, choose it on a product under Page design.`);
  };
  const original = view.name ? loaded.original[view.name] : undefined;
  const restore = () => { if (view.name && original && confirm(`Put this page back to the original ${loaded.original.theme.name} design? You can undo this.`)) { edit(d => ({ ...d, [view.name!]: original })); pick(null); } };

  /* ---------- the canvas ---------- */
  const latest = useRef({ act, drop, pick, goTo, patchNode, template }); latest.current = { act, drop, pick, goTo, patchNode, template };
  const payload = useRef<Json>(null);
  const send = useCallback((top = false) => { if (ready.current) frame.current?.contentWindow?.postMessage({ editor: "design", ...payload.current, top }, location.origin); }, []);
  payload.current = { theme, template, page: view.path, ...(isDemo ? { products: products.filter(p => p.status === "active") } : {}) };
  const shownPath = useRef("");
  useEffect(() => { const key = `${view.name}:${view.path}`, top = key !== shownPath.current; shownPath.current = key; send(top); }, [theme, template, view, send]);
  useEffect(() => { if (sel && /^\d/.test(sel) && template && !nodeAt(template, sel)) pick(null); }, [template, sel, pick]);   // undo took it away
  useEffect(() => { frame.current?.contentWindow?.postMessage({ editor: "mode", design: !trying }, location.origin); if (trying) setSel(null); }, [trying]);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.source !== frame.current?.contentWindow || !e.data?.sellify) return;
      const d = e.data, L = latest.current;
      switch (d.sellify) {
        case "ready": ready.current = true; send(true); break;
        case "painted": setDrawn(true); break;
        case "select": setSel(L.template || d.path?.startsWith("@") ? d.path : null); setTab("page"); break;
        case "action": L.act(d.action, d.path); break;
        case "drag": dragged.current = { kind: d.path.includes(".") ? (L.template && nodeAt(L.template, d.path)?.t ? "block" : "item") : "section", path: d.path }; break;
        case "drop": L.drop(d.list, d.index); break;
        case "dragend": dragged.current = null; break;
        case "text": L.patchNode(d.path, { [d.key]: d.value }); break;
        case "navigate": L.goTo(d.page); break;
        case "note": setMsg(d.text); break;
      }
    };
    addEventListener("message", on); return () => removeEventListener("message", on);
  }, [send]);
  const startDrag = (e: React.DragEvent, d: Dragged) => {
    dragged.current = d; e.dataTransfer.setData("text/plain", "sellify"); e.dataTransfer.effectAllowed = "move";
    frame.current?.contentWindow?.postMessage({ editor: "dragging", kind: d.kind, path: d.path }, location.origin);
  };
  const endDrag = () => {
    const d = dragged.current;   // the page's "drop" message arrives after this event, so what was dragged is kept a moment
    setTimeout(() => { if (dragged.current === d) dragged.current = null; }, 400);
    frame.current?.contentWindow?.postMessage({ editor: "dragging", kind: null }, location.origin);
  };

  const stage = useRef<HTMLDivElement>(null), [box, setBox] = useState({ w: 1000, h: 700 });
  useEffect(() => { const o = new ResizeObserver(([x]) => setBox({ w: x.contentRect.width, h: x.contentRect.height })); if (stage.current) o.observe(stage.current); return () => o.disconnect(); }, []);
  const width = device === "desktop" ? Math.max(DEVICE.desktop, box.w) : Math.min(DEVICE.mobile, box.w), scale = device === "desktop" ? box.w / width : 1;

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement; if (t.closest("input:not([type=range]):not([type=checkbox]), textarea, select, [contenteditable], dialog")) return;
      const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
      const a = mod && k === "z" ? (e.shiftKey ? "redo" : "undo") : mod && k === "y" ? "redo" : mod && k === "d" ? "duplicate" : k === "delete" || k === "backspace" ? "remove" : null;
      if (a) { e.preventDefault(); act(a, sel); }
    };
    addEventListener("keydown", on); return () => removeEventListener("keydown", on);
  }, [act, sel]);

  /* ---------- saving ---------- */
  const saving = useRef<Promise<void>>(Promise.resolve());
  const save = useCallback((d: Design, names: string[]) => {
    saving.current = saving.current.catch(() => {}).then(async () => {
      await saveDrafts(s.$id, themeId, Object.fromEntries(names.map(n => [n, d[n] === published[n] ? null : d[n]])));
      setSaved(x => ({ ...x, ...Object.fromEntries(names.map(n => [n, d[n]])) })); setSaveErr(null);
    }).catch(e => { setSaveErr(e.message); throw e; });
    return saving.current;
  }, [s.$id, themeId, published]);
  useEffect(() => {
    if (!loaded.ready || !unsaved.length || busy) return;
    const t = setTimeout(() => { save(design, unsaved).catch(() => {}); }, 1200);
    return () => clearTimeout(t);
  }, [design, unsaved, save, loaded.ready, busy]);
  useEffect(() => { if (!unsaved.length) return; const on = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener("beforeunload", on); return () => removeEventListener("beforeunload", on); }, [unsaved.length]);

  const publish = async () => {
    setBusy(true); setMsg(null);
    const d = design;
    try {
      await saving.current.catch(() => {});
      await publishDesign(s.$id, themeId, Object.fromEntries(changed.map(n => [n, d[n] === loaded.original[n] ? null : d[n]])));
      setPublished(d); setSaved(d); setSaveErr(null);
      setMsg(s.themeId === themeId ? "Published. Visitors see it within about a minute." : "Published for this theme. It shows once you make this the store's theme.");
    } catch (e: any) { setSaveErr(e.message); } finally { setBusy(false); }
  };
  const discard = async () => {
    if (!confirm("Throw away every change since you last published?")) return;
    edit(() => ({ ...published })); pick(null);
    if (view.name && !published[view.name]) openPage("index");
  };
  const leave = async () => {
    if (unsaved.length && loaded.ready) { try { await save(design, unsaved); } catch { if (!confirm("Your last changes could not be saved. Leave anyway?")) return; } }
    else if (unsaved.length && !confirm("Your changes can't be saved yet. Leave and lose them?")) return;
    navigate(sp("/channels/online-store/themes"));
  };

  /* ---------- screen ---------- */
  const node = sel && /^\d/.test(sel) && template ? nodeAt(template, sel) : null, named = node && nameOf(node);
  const palette = (title: string, items: Preset[], kind: "section" | "block") => (
    <div className="px-3 py-3"><h3 className="mb-2 px-1 text-sm font-semibold">{title}</h3>
      <div className="grid grid-cols-2 gap-2">{items.filter(p => !p.product || isProduct).map(p => (
        <button key={p.id} type="button" draggable onDragStart={e => startDrag(e, { kind, preset: p })} onDragEnd={endDrag} onClick={() => addPreset(p, kind)} data-preset={`${kind}:${p.id}`}
          className="cursor-grab rounded-xl border border-zinc-200 bg-white p-2.5 text-left text-sm hover:border-zinc-900 active:cursor-grabbing"><span className="block font-medium">{p.name}</span>{p.hint && <span className="mt-0.5 block text-xs text-zinc-500">{p.hint}</span>}</button>))}</div></div>);
  const tabs: [Tab, string, React.ReactNode][] = [["page", "Page", <Layers className="size-4" key="l" />], ["add", "Add", <Plus className="size-4" key="p" />], ["style", "Colors & fonts", <Palette className="size-4" key="c" />]];
  const status = saveErr ? <span className="text-red-600">Not saved: {saveErr}</span> : !loaded.ready ? null : unsaved.length ? "Saving…" : changed.length ? "Draft saved" : "Published";

  return (
    <div className="flex h-dvh flex-col bg-zinc-100">
      <header className="flex flex-wrap items-center gap-2 border-b border-zinc-200 bg-white px-3 py-2">
        <IconBtn label="Back to themes" onClick={leave}><ArrowLeft /></IconBtn>
        <select value={view.name ?? "@"} aria-label="Page to edit" onChange={e => e.target.value === "@collection" ? openPage(null, "/collections/all") : openPage(e.target.value)} className="min-w-0 max-w-64 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-sm font-medium">
          <option value="index">Home page</option>
          <optgroup label="Product pages">{productTemplates.map(t => <option key={t.suffix} value={templateName(t.suffix)}>{t.label}</option>)}</optgroup>
          <optgroup label="Header, footer and colors only"><option value="@collection">Collection page</option>{!view.name && <option value="@">{view.path}</option>}</optgroup>
        </select>
        {isProduct && <IconBtn label="New product page design, from this one" onClick={newTemplate}><Plus /></IconBtn>}
        <IconBtn label="Undo" disabled={!hist.past.length} onClick={undo}><Undo2 /></IconBtn><IconBtn label="Redo" disabled={!hist.future.length} onClick={redo}><Redo2 /></IconBtn>
        <span role="status" className="min-w-0 truncate text-xs text-zinc-500">{status}</span>
        <div className="ml-auto flex items-center gap-1">
          <IconBtn label="Computer" on={device === "desktop"} onClick={() => setDevice("desktop")}><Monitor /></IconBtn><IconBtn label="Phone" on={device === "mobile"} onClick={() => setDevice("mobile")}><Smartphone /></IconBtn>
          <Button className="ml-2 !py-1.5" onClick={() => setTrying(t => !t)} aria-pressed={trying}>{trying ? <><MousePointer2 className="size-4" />Back to editing</> : <><Eye className="size-4" />Try it</>}</Button>
          {changed.length > 0 && <Button variant="ghost" className="!py-1.5" onClick={discard}>Discard</Button>}
          <Button variant="primary" className="!py-1.5" loading={busy} disabled={!changed.length || !loaded.ready} onClick={publish}>Publish</Button>
        </div>
      </header>
      {!loaded.ready && <p className="bg-amber-50 px-4 py-2 text-sm text-amber-900">You can try things out, but saving isn't switched on yet: the database needs two new tables (<code>theme_designs</code> and <code>theme_drafts</code>). Run <code>appwrite/setup.py</code> once.</p>}
      {msg && <p role="status" className="flex items-center justify-between bg-sky-50 px-4 py-2 text-sm text-sky-900">{msg}<button className="text-xs underline" onClick={() => setMsg(null)}>Close</button></p>}
      <p className="bg-amber-50 px-4 py-2 text-sm text-amber-900 lg:hidden">Designing needs a bigger screen. Open this on a computer.</p>

      <div className="flex min-h-0 flex-1">
        {!trying && (
          <aside className="hidden w-72 shrink-0 flex-col border-r border-zinc-200 bg-white lg:flex">
            <div role="tablist" className="flex gap-1 border-b border-zinc-200 p-2">{tabs.map(([t, l, i]) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cx("flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-medium", tab === t ? "bg-sage" : "text-zinc-600 hover:bg-zinc-100")}>{i}{l}</button>)}</div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {tab === "page" && <div className="p-2">
                <TreeRow icon={<PanelTop />} label="Header" on={sel === "@header"} onClick={() => pick("@header")} />
                <div className="my-1 border-y border-zinc-200 py-1">
                  {template ? <Outline template={template} sel={sel} onPick={pick} act={act} dragged={dragged} startDrag={startDrag} endDrag={endDrag} drop={drop} />
                    : <p className="px-2 py-3 text-xs text-zinc-500">This page is filled from your store. You can change its header, footer, colors and fonts.</p>}
                  {template && <button type="button" onClick={() => setTab("add")} className="mt-1 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium hover:bg-zinc-100"><Plus className="size-4" />Add a section</button>}
                </div>
                <TreeRow icon={<PanelBottom />} label="Footer" on={sel === "@footer"} onClick={() => pick("@footer")} />
                {template && original && template !== original && <button type="button" onClick={restore} className="mt-3 px-2 text-xs text-zinc-500 underline">Restore this page's original design</button>}
              </div>}
              {tab === "add" && (template ? <><p className="px-4 pt-3 text-xs text-zinc-500">Drag onto the page, or click to add.</p>{palette("Blocks", BLOCKS, "block")}{palette("Sections", SECTIONS, "section")}</> : <p className="p-4 text-sm text-zinc-500">Open the home page or a product page to add things.</p>)}
              {tab === "style" && <StylePanel theme={theme} set={setTheme} ctx={ctx} />}
            </div>
          </aside>
        )}

        <main ref={stage} className="relative min-w-0 flex-1 overflow-hidden">
          {!drawn && <div className="absolute inset-x-0 top-0 z-10 flex justify-center"><span className="mt-3 rounded-full bg-zinc-900 px-3 py-1 text-xs text-white">Loading page…</span></div>}
          <iframe ref={frame} title="Your store" src={editorUrl(themeId, s)} className="mx-auto block origin-top-left bg-white" style={{ width, height: box.h / scale, transform: scale === 1 ? undefined : `scale(${scale})` }} />
        </main>

        {!trying && (sel === "@header" || sel === "@footer" || node) && (
          <aside className="hidden w-80 shrink-0 flex-col border-l border-zinc-200 bg-white lg:flex" aria-label="Settings">
            <div className="flex items-center gap-1 border-b border-zinc-200 px-4 py-2.5">
              <div className="min-w-0 flex-1"><div className="text-sm font-semibold">{sel === "@header" ? "Header" : sel === "@footer" ? "Footer" : named!.kind}</div>{named?.detail && <div className="truncate text-xs text-zinc-500">{named.detail}</div>}</div>
              {node && spotOf(sel!) && <><IconBtn label="Duplicate" onClick={() => act("duplicate", sel)}><Copy /></IconBtn><IconBtn label="Delete" onClick={() => act("remove", sel)}><Trash2 /></IconBtn></>}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {sel === "@header" ? <HeaderPanel theme={theme} set={setTheme} ctx={ctx} /> : sel === "@footer" ? <FooterPanel theme={theme} set={setTheme} ctx={ctx} />
                : <Inspector key={`${view.name}:${sel}`} node={node} set={patch => patchNode(sel!, patch)} ctx={ctx} />}
            </div>
          </aside>
        )}
      </div>
      <datalist id={LINKS_ID}><option value="/">Home page</option><option value="/collections/all">All products</option><option value="/collections/sale">On sale</option><option value="/collections/free">Free</option>
        {collections.map(c => <option key={"c" + c.handle} value={`/collections/${c.handle}`}>{c.title}</option>)}{pages.map(p => <option key={"g" + p.handle} value={`/pages/${p.handle}`}>{p.title}</option>)}
        {products.filter(p => p.handle).map(p => <option key={p.$id} value={`/products/${p.handle}`}>{p.title}</option>)}{blogs.map(b => <option key={"b" + b} value={`/blogs/${b}`}>Blog: {b}</option>)}</datalist>
    </div>
  );
}

const TreeRow = ({ icon, label, on, onClick }: { icon: React.ReactNode; label: string; on: boolean; onClick(): void }) => (
  <button type="button" onClick={onClick} className={cx("flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-sm [&_svg]:size-4", on ? "bg-sage font-medium" : "hover:bg-zinc-100")}>{icon}{label}</button>);

/** The page as a list: click to select, drag to reorder, eye to hide. */
function Outline({ template, sel, onPick, act, dragged, startDrag, endDrag, drop }: {
  template: Template; sel: string | null; onPick(path: string): void; act(action: string, path: string): void; dragged: React.RefObject<Dragged | null>;
  startDrag(e: React.DragEvent, d: Dragged): void; endDrag(): void; drop(list: string, index: number): void;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [over, setOver] = useState<{ path: string; where: "before" | "after" | "into" } | null>(null);
  const row = (b: Branch, depth: number): React.ReactNode => {
    const kids = branches(b.path, b.node), into = blockList(b.path, b.node), isOpen = open[b.path] ?? !!sel?.startsWith(b.path + "."), { kind, detail } = nameOf(b.node), movable = !!spotOf(b.path);
    const where = (e: React.DragEvent) => {
      const d = dragged.current; if (!d || d.path === b.path || (d.path && b.path.startsWith(d.path + "."))) return null;
      const r = e.currentTarget.getBoundingClientRect(), y = (e.clientY - r.top) / r.height;
      const same = movable && d.kind === b.kind && (d.kind !== "item" || spotOf(d.path!)?.list === b.list);
      if (d.kind === "block" && into && (!same || (y > 0.3 && y < 0.7))) return "into" as const;
      return same ? (y < 0.5 ? "before" as const : "after" as const) : null;
    };
    return (
      <div key={b.path}>
        <div draggable={movable} data-row={b.path} onDragStart={e => { e.stopPropagation(); startDrag(e, { kind: b.kind, path: b.path }); }} onDragEnd={() => { setOver(null); endDrag(); }}
          onDragOver={e => { const w = where(e); if (w) { e.preventDefault(); if (over?.path !== b.path || over.where !== w) setOver({ path: b.path, where: w }); } else if (over) setOver(null); }}
          onDrop={e => { e.preventDefault(); const w = where(e), at = spotOf(b.path); setOver(null); if (w === "into") { const l = nodeAt(template, into!); drop(into!, Array.isArray(l) ? l.length : 0); } else if (w && at) drop(at.list, at.index + (w === "after" ? 1 : 0)); }}
          className={cx("group relative flex items-center gap-1 rounded-lg pr-1 text-sm", sel === b.path ? "bg-sage" : "hover:bg-zinc-100", b.node.hidden && "opacity-50", over?.path === b.path && over.where === "into" && "ring-2 ring-brand-500")} style={{ paddingLeft: 2 + depth * 12 }}>
          {over?.path === b.path && over.where !== "into" && <span className={cx("absolute inset-x-1 h-0.5 rounded bg-brand-500", over.where === "before" ? "-top-px" : "-bottom-px")} />}
          {kids.length ? <button type="button" aria-label={isOpen ? "Close" : "Open"} aria-expanded={isOpen} onClick={() => setOpen(o => ({ ...o, [b.path]: !isOpen }))} className="grid size-5 shrink-0 place-items-center text-zinc-400">{isOpen ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}</button> : <span className="size-5 shrink-0" />}
          <button type="button" onClick={() => onPick(b.path)} className="min-w-0 flex-1 truncate py-1.5 text-left"><span className={depth ? "" : "font-medium"}>{kind}</span>{detail && <span className="text-zinc-500"> · {detail}</span>}</button>
          {movable && <span className={cx("flex items-center", !b.node.hidden && "opacity-0 focus-within:opacity-100 group-hover:opacity-100")}>{(b.node.t || b.node.type) && <IconBtn label={b.node.hidden ? "Show" : "Hide"} onClick={() => act("hide", b.path)}>{b.node.hidden ? <EyeOff /> : <Eye />}</IconBtn>}<GripVertical className="size-4 cursor-grab text-zinc-400" /></span>}
        </div>
        {isOpen && kids.map(k => row(k, depth + 1))}
      </div>
    );
  };
  if (!template.sections.length) return <p className="px-2 py-3 text-xs text-zinc-500">This page is empty. Add a section to start.</p>;
  return <>{template.sections.map((node, i) => row({ path: String(i), node, list: "", kind: "section" }, 0))}</>;
}
