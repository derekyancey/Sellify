import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  Archive, ArchiveRestore, ChevronDown, ChevronLeft, ChevronUp, Copy, Eye, FileArchive, Globe, ImagePlus, Link2, Mail, Monitor,
  Pencil, Plus, Smartphone, Store, Tag, Trash2, X, Zap,
} from "lucide-react";
import { useSite, useStorePath } from "../../context/Site";
import { create, list, remove, update } from "../../lib/data";
import { uploadDeliverable, uploadFile } from "../../lib/files";
import { useAsync } from "../../lib/useAsync";
import { loadTheme, previewUrl } from "../../lib/themes";
import { money } from "../../lib/format";
import { fullTitle, orderDate, type Collection, type Order, type Product, type ProductStatus, type Site, type Variant } from "../../lib/types";
import { isSmart, matchesRules, syncCollections } from "../../lib/collections";
import { redirectMoved } from "../../lib/redirects";
import { productPath, slug, storeUrl, uniqueHandle } from "../../lib/urls";
import { Badge, Button, Card, ChipInput, ErrorBox, Input, Loading, Menu, Select, Textarea, buttonClass, cx } from "../../components/ui";
import RichText from "../../components/RichText";

export type Draft = Omit<Product, "$id" | "$createdAt" | "siteId"> & { $id?: string };
export const newVariant = (): Variant => ({ id: "v" + Math.random().toString(36).slice(2, 12), title: "Default Title", price: 0, inventory: 0 });
/** Stores that sell only digital downloads (MoonBear): new products default to not tracking stock. */
export const isDigitalStore = (s: Site) => /moonbear/i.test(`${s.domain ?? ""} ${s.name}`);
const blank = (s: Site): Draft => ({ title: "", description: "", price: 0, inventory: 0, status: "draft", sku: "", imageUrl: "", tracksInventory: !isDigitalStore(s), variants: [newVariant()], images: [], tags: [] });
export const variantsOf = (p: Product): Variant[] => p.variants?.length ? p.variants
  : [{ id: "default", title: "Default Title", price: p.price, compareAtPrice: p.compareAtPrice, sku: p.sku, inventory: p.inventory }];
const toDraft = (p: Product): Draft => ({ ...p, variants: variantsOf(p).map(v => ({ ...v })), images: p.images ?? (p.imageUrl ? [{ src: p.imageUrl }] : []), tags: p.tags ?? [] });
export const statusTone = (s: string) => s === "active" ? "green" : s === "draft" ? "blue" : s === "unlisted" ? "yellow" : "gray";
const STATUS: Record<ProductStatus, string> = { active: "Active", unlisted: "Unlisted", draft: "Draft", archived: "Archived" };

/** Where the list was when a product was opened: its order drives the ↑ ↓ buttons. */
interface NavState { ids?: string[]; copy?: Draft }

export default function ProductEditorPage() {
  const { id = "new" } = useParams();
  const { site } = useSite(); const s = site!;
  const state = (useLocation().state ?? {}) as NavState;
  const { data, loading, error, reload } = useAsync(async () => {
    const [products, collections] = await Promise.all([list("products", s.$id), list("collections", s.$id)]);
    return { products, collections };
  }, [s.$id]);
  // Sales are a nice-to-have: a failure here shouldn't stop editing.
  const orders = useAsync(() => list("orders", s.$id).catch(() => [] as Order[]), [s.$id]);
  if (error) return <ErrorBox error={error} />;
  if (!data) return loading ? <Loading /> : null;
  const existing = id !== "new" ? data.products.find(p => p.$id === id) : undefined;
  if (id !== "new" && !existing) return <ErrorBox error="This product doesn't exist anymore." hint={<Link className="underline" to="..">Back to products</Link>} />;
  const initial = existing ? toDraft(existing) : state.copy ?? blank(s);
  return <Editor key={id + (state.copy ? ":copy" : "")} initial={initial} products={data.products} collections={data.collections}
    orders={orders.data ?? null} ids={state.ids ?? data.products.map(p => p.$id)} reload={reload} />;
}

function Editor({ initial, products, collections, orders, ids, reload }: {
  initial: Draft; products: Product[]; collections: Collection[]; orders: Order[] | null; ids: string[]; reload(): Promise<void>;
}) {
  const { site } = useSite(); const s = site!;
  const sp = useStorePath(); const nav = useNavigate();
  const manual = collections.filter(c => !isSmart(c));
  const inManualAt = (d: Draft) => d.$id ? manual.filter(c => (c.productIds ?? []).includes(d.$id!)).map(c => c.$id).sort() : [];
  const [saved, setSaved] = useState<{ p: Draft; inManual: string[] }>(() => ({ p: initial, inManual: inManualAt(initial) }));
  const [p, setP] = useState<Draft>(initial);
  const [inManual, setInManual] = useState<string[]>(saved.inManual);
  const theme = useAsync(() => s.themeId ? loadTheme(s.themeId) : Promise.resolve(null), [s.themeId]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [handleTouched, setHandleTouched] = useState(!!initial.handle);
  const [keepOldUrl, setKeepOldUrl] = useState(true);
  const [preview, setPreview] = useState<"desktop" | "mobile" | null>(null);
  const isNew = !p.$id;

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setP(x => ({ ...x, [k]: v }));
  const otherHandles = products.filter(x => x.$id !== p.$id).map(x => x.handle).filter(Boolean) as string[];
  const handle = slug(p.handle || "") || uniqueHandle(p.title, otherHandles);
  const handleChanged = !!saved.p.handle && handle !== saved.p.handle;
  const vs = p.variants ?? [];
  const setV = (i: number, patch: Partial<Variant>) => set("variants", vs.map((v, j) => j === i ? { ...v, ...patch } : v));
  const imgs = p.images ?? [];
  const tracked = p.tracksInventory !== false;
  const dirty = isNew || JSON.stringify(p) !== JSON.stringify(saved.p) || inManual.join() !== saved.inManual.join();
  const url = s.domain && !isNew ? storeUrl(s, productPath({ $id: p.$id!, title: p.title, handle: saved.p.handle || handle })) : null;

  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 2600); return () => clearTimeout(t); }, [toast]);
  useEffect(() => {
    if (!dirty || isNew && !p.title) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    addEventListener("beforeunload", warn); return () => removeEventListener("beforeunload", warn);
  }, [dirty, isNew, p.title]);

  const leave = (to: string, state?: NavState) => {
    if (dirty && (!isNew || p.title) && !confirm("Leave this page? Your unsaved changes will be lost.")) return;
    nav(to, { state });
  };
  const back = () => leave(sp("/products"));
  const pos = p.$id ? ids.indexOf(p.$id) : -1;
  const prevId = pos > 0 ? ids[pos - 1] : null, nextId = pos >= 0 && pos < ids.length - 1 ? ids[pos + 1] : null;

  const [uploading, setUploading] = useState<string | null>(null); // "media", "product" or a variant id
  const addImages = async (files: FileList | File[] | null) => {
    if (!files?.length) return;
    setErr(null); setUploading("media");
    try { for (const f of Array.from(files)) { const up = await uploadFile(s.$id, f); setP(x => ({ ...x, images: [...(x.images ?? []), { src: up.url, alt: fullTitle(x) }] })); } }
    catch (e: any) { setErr(e.message); }
    finally { setUploading(null); }
  };
  const attach = async (target: "product" | number, file: File | undefined) => {
    if (!file) return;
    setErr(null); setUploading(target === "product" ? "product" : vs[target].id);
    try {
      const up = await uploadDeliverable(s.$id, file);
      if (target === "product") setP(x => ({ ...x, deliverableFileId: up.id, deliverableName: up.name }));
      else setV(target, { deliverableFileId: up.id, deliverableName: up.name });
    } catch (e: any) { setErr(`Upload failed: ${e.message}`); }
    finally { setUploading(null); }
  };

  const save = async (override?: Partial<Draft>) => {
    const d = { ...p, ...override };
    const dv = d.variants ?? [];
    if (!d.title.trim()) { setErr("Title is required."); return; }
    if (!dv.length || dv.some(v => !(v.price >= 0) || !v.title.trim())) { setErr("Every variant needs a name and a price."); return; }
    if (otherHandles.includes(handle)) { setErr(`Another product already uses the URL /products/${handle}.`); return; }
    setBusy(true); setErr(null);
    const cheapest = dv.reduce((a, b) => (b.price < a.price ? b : a));
    const tr = d.tracksInventory !== false;
    const di = d.images ?? [];
    const data: any = {
      title: d.title.trim(), subtitle: d.subtitle?.trim() || null, description: d.description, status: d.status, vendor: d.vendor || undefined, productType: d.productType || undefined,
      tags: d.tags ?? [], seoTitle: d.seoTitle || undefined, seoDescription: d.seoDescription || undefined, handle,
      images: di, imageUrl: di[0]?.src ?? null, variants: dv, tracksInventory: tr, templateSuffix: d.templateSuffix ?? "",
      price: cheapest.price, compareAtPrice: cheapest.compareAtPrice ?? undefined, sku: dv[0].sku || undefined,
      inventory: tr ? dv.reduce((t, v) => t + Math.max(0, v.inventory || 0), 0) : 0,
      // file ID in the private deliverables bucket only; null clears it
      deliverableFileId: d.deliverableFileId || null, deliverableName: d.deliverableFileId ? (d.deliverableName || null) : null,
    };
    try {
      const id = d.$id ? (await update("products", d.$id, data), d.$id) : (await create("products", { ...data, siteId: s.$id })).$id;
      if (handleChanged && keepOldUrl) await redirectMoved(s.$id, `/products/${saved.p.handle}`, `/products/${handle}`);
      for (const c of manual) {
        const cur = c.productIds ?? [], want = inManual.includes(c.$id);
        if (want !== cur.includes(id)) await update("collections", c.$id, { productIds: want ? [...cur, id] : cur.filter(x => x !== id) });
      }
      await syncCollections(s.$id);
      const next = { ...d, handle, $id: id };
      setP(next); setSaved({ p: next, inManual: [...inManual].sort() }); setInManual(x => [...x].sort());
      setToast(d.$id ? "Product saved" : "Product created");
      await reload();
      if (!d.$id) nav(sp(`/products/${id}`), { replace: true, state: { ids: [id, ...ids] } });
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };
  const discard = () => { if (isNew) { nav(sp("/products")); return; } setP(saved.p); setInManual(saved.inManual); setErr(null); };
  const del = async () => {
    if (!p.$id || !confirm(`Delete "${p.title}"? This can't be undone.`)) return;
    await remove("products", p.$id); await syncCollections(s.$id).catch(() => {});
    nav(sp("/products"));
  };
  const duplicate = () => {
    const { $id: _id, handle: _h, externalId: _e, source: _s, ...rest } = p;
    leave(sp("/products/new"), { ids, copy: { ...rest, title: `Copy of ${p.title}`, status: "draft", variants: vs.map(v => ({ ...v, id: newVariant().id })) } });
  };
  const copy = async (text: string, msg: string) => { try { await navigator.clipboard.writeText(text); setToast(msg); } catch { prompt("Copy this:", text); } };

  const asProduct = { ...p, $id: p.$id ?? "", $createdAt: "", siteId: s.$id, price: Math.min(...vs.map(v => v.price)),
    inventory: vs.reduce((t, v) => t + Math.max(0, v.inventory || 0), 0) } as Product;
  const smartIn = collections.filter(c => isSmart(c) && matchesRules(asProduct, c.rules));
  const opts = useMemo(() => {
    const uniq = (xs: (string | undefined)[]) => [...new Set(xs.filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b));
    return { types: uniq(products.map(x => x.productType)), vendors: uniq(products.map(x => x.vendor)), tags: uniq(products.flatMap(x => x.tags ?? [])) };
  }, [products]);

  const shareItems = [
    { label: "Copy link", icon: <Link2 />, onClick: () => url && copy(url, "Link copied"), disabled: !url },
    { label: "Email", icon: <Mail />, href: url ? `mailto:?subject=${encodeURIComponent(fullTitle(p))}&body=${encodeURIComponent(url)}` : undefined, disabled: !url },
    { label: "Post on X", icon: <ShareGlyph>𝕏</ShareGlyph>, href: url ? `https://x.com/intent/post?url=${encodeURIComponent(url)}&text=${encodeURIComponent(fullTitle(p))}` : undefined, disabled: !url },
    { label: "Share on Facebook", icon: <ShareGlyph>f</ShareGlyph>, href: url ? `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}` : undefined, disabled: !url },
    { label: "Pin on Pinterest", icon: <ShareGlyph>P</ShareGlyph>, disabled: !url,
      href: url ? `https://pinterest.com/pin/create/button/?url=${encodeURIComponent(url)}&media=${encodeURIComponent(imgs[0]?.src ?? "")}&description=${encodeURIComponent(fullTitle(p))}` : undefined },
  ];
  const noUrlHint = isNew ? "Save the product first" : !s.domain ? "Add a URL in store settings first" : undefined;

  return (
    <div className="mx-auto max-w-[1000px] pb-10">
      {/* Contextual save bar, like Shopify's */}
      {dirty && (
        <div className="sticky top-14 z-30 mb-4 flex items-center gap-3 rounded-2xl bg-zinc-900 py-2 pl-4 pr-2 text-white shadow-lg ring-1 ring-black/10 lg:top-3">
          <span className="flex items-center gap-2 text-sm font-medium"><span className="size-2 rounded-full bg-amber-400" />{isNew ? "Unsaved product" : "Unsaved changes"}</span>
          <div className="ml-auto flex gap-2">
            <button onClick={discard} className="rounded-full px-3.5 py-1.5 text-sm font-medium text-zinc-200 ring-1 ring-white/20 hover:bg-white/10">Discard</button>
            <button onClick={() => save()} disabled={busy} className="rounded-full bg-white px-4 py-1.5 text-sm font-semibold text-zinc-900 shadow hover:bg-zinc-100 disabled:opacity-60">{busy ? "Saving…" : "Save"}</button>
          </div>
        </div>
      )}

      {/* Breadcrumb + actions */}
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={back} className="grid size-8 place-items-center rounded-full border border-zinc-200 bg-white text-zinc-700 shadow-[0_1px_1px_rgba(0,0,0,0.05)] hover:bg-zinc-50" aria-label="Back to products"><ChevronLeft className="size-4" /></button>
        <button onClick={back} className="flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-sm font-medium text-zinc-600 hover:bg-zinc-200/60 hover:text-zinc-900"><Tag className="size-4" />Products</button>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Menu label="View as" icon={<Eye className="size-4" />} chevron={false} items={s.themeId ? [
            { label: "Desktop preview", icon: <Monitor />, onClick: () => setPreview("desktop"), disabled: isNew, hint: isNew ? "Save the product first" : theme.data?.name ? `${theme.data.name} theme` : undefined },
            { label: "Mobile preview", icon: <Smartphone />, onClick: () => setPreview("mobile"), disabled: isNew },
            { label: "Shopper on your store", icon: <Globe />, href: url ?? undefined, disabled: !url, hint: noUrlHint },
          ] : [
            { label: "Shopper on your store", icon: <Globe />, href: url ?? undefined, disabled: !url, hint: noUrlHint },
            { label: "Theme preview", icon: <Monitor />, disabled: true, hint: "Pick a theme under Online store → Themes" },
          ]} />
          {url ? <a href={url} target="_blank" rel="noreferrer" className={buttonClass()} title={p.status === "draft" || p.status === "archived" ? "Shoppers can't see this product until it's Active or Unlisted" : url}>View</a>
            : <button disabled className={buttonClass()} title={noUrlHint}>View</button>}
          <Menu label="Share" items={shareItems} />
          <Menu label="More actions" items={[
            { label: "Duplicate", icon: <Copy />, onClick: duplicate, disabled: isNew },
            p.status === "archived"
              ? { label: "Unarchive", icon: <ArchiveRestore />, onClick: () => save({ status: "draft" }), disabled: isNew, hint: "Moves it back to Draft" }
              : { label: "Archive product", icon: <Archive />, onClick: () => save({ status: "archived" }), disabled: isNew, hint: "Hides it everywhere, keeps its history" },
            { label: "Copy product ID", icon: <Copy />, onClick: () => p.$id && copy(p.$id, "Product ID copied"), disabled: isNew },
            { label: "Delete product", icon: <Trash2 />, onClick: del, danger: true, disabled: isNew },
          ]} />
          <div className="flex overflow-hidden rounded-full border border-zinc-200 bg-white shadow-[0_1px_1px_rgba(0,0,0,0.05)]">
            <button disabled={!prevId} onClick={() => prevId && leave(sp(`/products/${prevId}`), { ids })} className="grid h-8 w-8 place-items-center text-zinc-700 hover:bg-zinc-50 disabled:text-zinc-300 disabled:hover:bg-transparent" aria-label="Previous product" title="Previous product"><ChevronUp className="size-4" /></button>
            <button disabled={!nextId} onClick={() => nextId && leave(sp(`/products/${nextId}`), { ids })} className="grid h-8 w-8 place-items-center border-l border-zinc-200 text-zinc-700 hover:bg-zinc-50 disabled:text-zinc-300 disabled:hover:bg-transparent" aria-label="Next product" title="Next product"><ChevronDown className="size-4" /></button>
          </div>
        </div>
      </div>
      <div className="mb-5 mt-3 flex flex-wrap items-center gap-2.5">
        <h1 className="text-2xl font-bold tracking-tight text-zinc-900">{isNew ? (p.title || "Add product") : saved.p.title}</h1>
        {!isNew && <Badge tone={statusTone(saved.p.status)}>{STATUS[saved.p.status]}</Badge>}
      </div>

      {err && <div className="mb-4"><ErrorBox error={err} /></div>}
      {p.source === "shopify" && <p className="mb-4 rounded-xl bg-sky-50 px-3 py-2 text-xs text-sky-900 ring-1 ring-sky-100">Imported from Shopify (handle <code>{saved.p.handle}</code>). Re-importing a newer export overwrites these fields, except a title you've split into title and subtitle.</p>}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        {/* ------------------------------------------------------------ main column */}
        <div className="min-w-0 space-y-4">
          <Card>
            <div className="space-y-4">
              <Label text="Title"><Input value={p.title} onChange={e => setP(x => ({ ...x, title: e.target.value, handle: handleTouched ? x.handle : "" }))} placeholder="Short sleeve t-shirt" autoFocus={isNew} /></Label>
              <Label text="Subtitle" hint="Shown under the title in small type."><Input value={p.subtitle ?? ""} onChange={e => set("subtitle", e.target.value)} placeholder="e.g. Title Presets" /></Label>
              <div>
                <div className="mb-1.5 text-sm font-medium text-zinc-800">Description</div>
                <RichText value={p.description ?? ""} onChange={html => set("description", html)} placeholder="Describe the product…"
                  onUploadImage={async f => (await uploadFile(s.$id, f)).url} />
              </div>
            </div>
          </Card>

          <Media imgs={imgs} busy={uploading === "media"} onAdd={addImages} onChange={v => set("images", v)} title={fullTitle(p)} />

          {vs.length === 1 && (
            <Card title="Pricing">
              <div className="grid gap-3 sm:grid-cols-2">
                <Label text="Price"><MoneyInput currency={s.currency} value={vs[0].price} onChange={v => setV(0, { price: v ?? 0 })} /></Label>
                <Label text="Compare-at price" hint="The original price, shown crossed out."><MoneyInput currency={s.currency} value={vs[0].compareAtPrice ?? null} onChange={v => setV(0, { compareAtPrice: v })} /></Label>
              </div>
              <div className="mt-4 grid gap-3 border-t border-zinc-100 pt-4 sm:grid-cols-3">
                <Label text="Cost per item" hint="Customers won't see this."><MoneyInput currency={s.currency} value={vs[0].costPerItem ?? null} onChange={v => setV(0, { costPerItem: v })} /></Label>
                <Profit price={vs[0].price} cost={vs[0].costPerItem} currency={s.currency} />
              </div>
            </Card>
          )}

          <Card title="Inventory" actions={<Toggle checked={tracked} onChange={v => set("tracksInventory", v)} label="Track quantity" />}>
            {!tracked && <p className="text-sm text-zinc-500">Stock isn't tracked, so this product never sells out. Good for digital downloads.</p>}
            {vs.length === 1 && (
              <div className={cx("grid gap-3 sm:grid-cols-3", !tracked && "mt-3")}>
                {tracked && <Label text="Quantity"><Input type="number" value={vs[0].inventory} onChange={e => setV(0, { inventory: +e.target.value })} /></Label>}
                <Label text="SKU (stock keeping unit)"><Input value={vs[0].sku ?? ""} onChange={e => setV(0, { sku: e.target.value })} /></Label>
                <Label text="Barcode (ISBN, UPC, GTIN…)"><Input value={vs[0].barcode ?? ""} onChange={e => setV(0, { barcode: e.target.value })} /></Label>
              </div>
            )}
            {vs.length > 1 && tracked && <p className="text-sm text-zinc-500">Set each variant's quantity below. Total: <b className="tabular-nums text-zinc-800">{asProduct.inventory}</b> in stock.</p>}
          </Card>

          <Card title="Variants" actions={vs.length > 1 && <Button className="!px-3 !py-1 text-[13px]" onClick={() => set("variants", [...vs, { ...newVariant(), title: `Option ${vs.length + 1}` }])}><Plus className="size-3.5" />Add variant</Button>}>
            {vs.length === 1 ? (
              <button className="flex items-center gap-1.5 rounded-lg text-sm font-medium text-sky-700 hover:underline"
                onClick={() => set("variants", [{ ...vs[0], title: "Option 1" }, { ...newVariant(), title: "Option 2", price: vs[0].price }])}>
                <Plus className="size-4" />Add options like size, color or license
              </button>
            ) : (
              <div className="-mx-4 overflow-x-auto">
                <table className="w-full min-w-[620px] text-sm">
                  <thead className="border-y border-zinc-200 bg-zinc-50 text-left text-xs text-zinc-600">
                    <tr><th className="px-4 py-2 font-medium">Variant</th><th className="px-2 py-2 font-medium">Price</th><th className="px-2 py-2 font-medium">Compare at</th><th className="px-2 py-2 font-medium">SKU</th><th className="px-2 py-2 font-medium">{tracked ? "Available" : ""}</th><th className="w-10" /></tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {vs.map((v, i) => (
                      <tr key={v.id}>
                        <td className="py-2 pl-4 pr-2"><Input value={v.title} onChange={e => setV(i, { title: e.target.value })} placeholder="Name, e.g. Mac" aria-label="Variant name" /></td>
                        <td className="w-32 p-2"><MoneyInput currency={s.currency} value={v.price} onChange={x => setV(i, { price: x ?? 0 })} /></td>
                        <td className="w-32 p-2"><MoneyInput currency={s.currency} value={v.compareAtPrice ?? null} onChange={x => setV(i, { compareAtPrice: x })} /></td>
                        <td className="w-32 p-2"><Input value={v.sku ?? ""} onChange={e => setV(i, { sku: e.target.value })} aria-label="SKU" /></td>
                        <td className="w-24 p-2">{tracked && <Input type="number" value={v.inventory} onChange={e => setV(i, { inventory: +e.target.value })} aria-label="Available" />}</td>
                        <td className="pr-3"><button onClick={() => set("variants", vs.length === 2 ? [{ ...vs[1 - i], title: "Default Title" }] : vs.filter((_, j) => j !== i))}
                          className="rounded-lg p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600" aria-label={`Remove ${v.title}`}><Trash2 className="size-4" /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title="Digital download">
            <p className="mb-3 text-xs text-zinc-500">Stored in private storage. Buyers get a signed link that expires, never a public URL.</p>
            <div className="space-y-2">
              <DeliverableRow label={vs.length > 1 ? "All variants" : "File"} name={p.deliverableFileId ? p.deliverableName || "File attached" : null}
                busy={uploading === "product"} onPick={f => attach("product", f)} onClear={() => setP(x => ({ ...x, deliverableFileId: undefined, deliverableName: undefined }))} />
              {vs.length > 1 && <>
                <p className="pt-1 text-xs text-zinc-500">A variant with its own file delivers that file instead.</p>
                {vs.map((v, i) => <DeliverableRow key={v.id} label={v.title} name={v.deliverableFileId ? v.deliverableName || "File attached" : null}
                  fallback={p.deliverableFileId ? "Uses the file above" : undefined} busy={uploading === v.id}
                  onPick={f => attach(i, f)} onClear={() => setV(i, { deliverableFileId: null, deliverableName: null })} />)}
              </>}
            </div>
          </Card>

          <SeoCard p={p} s={s} handle={handle} forceOpen={handleChanged}
            onHandle={v => { setHandleTouched(true); set("handle", v); }} onSeo={(k, v) => set(k, v)}>
            {handleChanged && <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={keepOldUrl} onChange={e => setKeepOldUrl(e.target.checked)} />
              Redirect <code>/products/{saved.p.handle}</code> to the new URL (keeps links and search rankings)</label>}
          </SeoCard>
        </div>

        {/* ------------------------------------------------------------ sidebar */}
        <aside className="space-y-4 lg:sticky lg:top-20">
          <Card className="overflow-hidden">
            <div className="-m-4 divide-y divide-zinc-100">
              <Section title="Status">
                <Select value={p.status} onChange={e => set("status", e.target.value as ProductStatus)}>
                  <option value="active">Active</option><option value="unlisted">Unlisted</option><option value="draft">Draft</option><option value="archived">Archived</option>
                </Select>
                <p className="mt-1.5 text-xs text-zinc-500">{{ active: "Visible in your store and for sale.", unlisted: "For sale by direct link only: hidden from collections, search and feeds.",
                  draft: "Hidden from shoppers while you work on it.", archived: "Hidden everywhere. Kept for your records." }[p.status]}</p>
              </Section>
              <Section title="Publishing">
                <ul className="space-y-1.5 text-sm">
                  <Channel icon={<Store className="size-4" />} name="Online Store" on={p.status === "active" || p.status === "unlisted"} note={p.status === "unlisted" ? "Link only" : undefined} />
                  <Channel icon={<Globe className="size-4" />} name="Google & YouTube" on={p.status === "active" && imgs.length > 0} note={p.status === "active" && !imgs.length ? "Needs an image" : undefined} />
                  <Channel icon={<Globe className="size-4" />} name="TikTok" on={p.status === "active" && imgs.length > 0} />
                </ul>
              </Section>
              {!isNew && <Sales productId={p.$id!} orders={orders} currency={s.currency} />}
              <Section title="Product organization">
                <div className="space-y-3">
                  <Label text="Type"><Input list="product-types" value={p.productType ?? ""} onChange={e => set("productType", e.target.value)} placeholder="e.g. Presets" /></Label>
                  <Label text="Vendor"><Input list="product-vendors" value={p.vendor ?? ""} onChange={e => set("vendor", e.target.value)} placeholder={s.name} /></Label>
                  <datalist id="product-types">{opts.types.map(t => <option key={t} value={t} />)}</datalist>
                  <datalist id="product-vendors">{opts.vendors.map(t => <option key={t} value={t} />)}</datalist>
                  <div>
                    <div className="mb-1.5 flex items-center justify-between text-sm font-medium text-zinc-800">Collections
                      {manual.some(c => !inManual.includes(c.$id)) && (
                        <label className="relative grid size-6 cursor-pointer place-items-center rounded-full text-zinc-600 hover:bg-zinc-100" title="Add to a collection">
                          <Plus className="size-4" />
                          <select value="" aria-label="Add to a collection" className="absolute inset-0 cursor-pointer opacity-0"
                            onChange={e => e.target.value && setInManual(x => [...x, e.target.value])}>
                            <option value="">Add to a collection…</option>
                            {manual.filter(c => !inManual.includes(c.$id)).map(c => <option key={c.$id} value={c.$id}>{c.title}</option>)}
                          </select>
                        </label>
                      )}
                    </div>
                    <div className="flex min-h-9 flex-wrap gap-1.5 rounded-xl border border-zinc-300 p-1.5">
                      {manual.filter(c => inManual.includes(c.$id)).map(c => (
                        <span key={c.$id} className="inline-flex items-center gap-1 rounded-lg bg-zinc-100 py-0.5 pl-2 pr-1 text-[13px] font-medium text-zinc-800">{c.title}
                          <button onClick={() => setInManual(x => x.filter(y => y !== c.$id))} className="rounded-md p-0.5 text-zinc-500 hover:bg-zinc-200" aria-label={`Remove from ${c.title}`}><X className="size-3" /></button></span>
                      ))}
                      {smartIn.map(c => <span key={c.$id} title="Smart collection: added automatically by its conditions" className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-0.5 text-[13px] font-medium text-amber-900"><Zap className="size-3 text-amber-500" />{c.title}</span>)}
                      {!inManual.length && !smartIn.length && <span className="px-1 py-0.5 text-[13px] text-zinc-400">{collections.length ? "Not in any collection" : "No collections yet"}</span>}
                    </div>
                  </div>
                  <div>
                    <div className="mb-1.5 text-sm font-medium text-zinc-800">Tags</div>
                    <ChipInput className="" values={p.tags ?? []} onChange={v => set("tags", v)} options={opts.tags} placeholder="Add tags" />
                  </div>
                </div>
              </Section>
              {theme.data && (
                <Section title="Theme template">
                  <Select value={p.templateSuffix ?? ""} onChange={e => set("templateSuffix", e.target.value)}>
                    {theme.data.productTemplates.map(t => <option key={t.suffix} value={t.suffix}>{t.label}</option>)}
                    {p.templateSuffix && !theme.data.productTemplates.some(t => t.suffix === p.templateSuffix) && <option value={p.templateSuffix}>{p.templateSuffix} (not in this theme: uses the default)</option>}
                  </Select>
                  <p className="mt-1.5 text-xs text-zinc-500">Which {theme.data.name} product page design this product uses.</p>
                </Section>
              )}
            </div>
          </Card>
        </aside>
      </div>

      <div className="mt-6 flex items-center gap-2 border-t border-zinc-200 pt-5">
        {!isNew && <Button className="text-red-600 hover:!border-red-200 hover:!bg-red-50" onClick={del}><Trash2 className="size-4" />Delete product</Button>}
        <Button variant="primary" className="ml-auto" loading={busy} disabled={!dirty} onClick={() => save()}>Save</Button>
      </div>

      {preview && s.themeId && p.$id && (
        <PreviewFrame mode={preview} setMode={setPreview} src={previewUrl(s.themeId, s, productPath({ $id: p.$id, title: saved.p.title, handle: saved.p.handle || handle }), saved.p.templateSuffix ?? "")}
          dirty={dirty} />
      )}
      {toast && <div role="status" className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white shadow-xl">{toast}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ pieces */

function Label({ text, hint, children }: { text: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1.5 block font-medium text-zinc-800">{text}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-zinc-500">{hint}</span>}
    </label>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="p-4"><h3 className="mb-2.5 text-sm font-semibold text-zinc-900">{title}</h3>{children}</section>;
}

function ShareGlyph({ children }: { children: ReactNode }) {
  return <span className="grid size-4 place-items-center text-[12px] font-bold leading-none">{children}</span>;
}

function Channel({ icon, name, on, note }: { icon: ReactNode; name: string; on: boolean; note?: string }) {
  return (
    <li className="flex items-center gap-2">
      <span className="text-zinc-500">{icon}</span><span className="flex-1 text-zinc-800">{name}</span>
      {note && <span className="text-xs text-zinc-500">{note}</span>}
      <span className={cx("size-2 rounded-full", on ? "bg-emerald-500" : "bg-zinc-300")} title={on ? "Published" : "Not published"} />
    </li>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange(v: boolean): void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-[13px] font-medium text-zinc-700">
      {label}
      <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
        className={cx("relative h-5 w-9 rounded-full transition", checked ? "bg-zinc-900" : "bg-zinc-300")}>
        <span className={cx("absolute top-0.5 size-4 rounded-full bg-white shadow transition-all", checked ? "left-[18px]" : "left-0.5")} />
      </button>
    </label>
  );
}

const symbol = (currency: string) => {
  try { return new Intl.NumberFormat(undefined, { style: "currency", currency }).formatToParts(0).find(x => x.type === "currency")?.value ?? "$"; } catch { return "$"; }
};
function MoneyInput({ value, onChange, currency }: { value: number | null; onChange(v: number | null): void; currency: string }) {
  const sym = symbol(currency);
  return (
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-zinc-500">{sym}</span>
      <Input type="number" step="0.01" min={0} value={value ?? ""} placeholder="0.00" className="w-full tabular-nums" style={{ paddingLeft: `${0.75 + sym.length * 0.5}rem` }}
        onChange={e => onChange(e.target.value === "" ? null : +e.target.value)} />
    </div>
  );
}

function Profit({ price, cost, currency }: { price: number; cost?: number | null; currency: string }) {
  const has = cost != null && price > 0;
  const profit = has ? price - cost! : null;
  return <>
    <div className="text-sm"><div className="mb-1.5 font-medium text-zinc-800">Profit</div><div className="py-[7px] tabular-nums text-zinc-600">{profit == null ? "--" : money(profit, currency)}</div></div>
    <div className="text-sm"><div className="mb-1.5 font-medium text-zinc-800">Margin</div><div className="py-[7px] tabular-nums text-zinc-600">{profit == null ? "--" : `${((profit / price) * 100).toFixed(1)}%`}</div></div>
  </>;
}

function Media({ imgs, busy, onAdd, onChange, title }: { imgs: { src: string; alt?: string | null }[]; busy: boolean; onAdd(f: FileList | File[]): void; onChange(v: typeof imgs): void; title: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState(false);
  const move = (from: number, to: number) => { const next = imgs.slice(); const [m] = next.splice(from, 1); next.splice(to, 0, m); onChange(next); };
  const addUrl = () => { const u = prompt("Image URL", "https://")?.trim(); if (u && /^https?:\/\//i.test(u)) onChange([...imgs, { src: u, alt: title }]); };
  const dropFiles = (e: React.DragEvent) => {
    if (!e.dataTransfer.files.length) return;
    e.preventDefault(); setOver(false); onAdd(Array.from(e.dataTransfer.files).filter(f => f.type.startsWith("image/")));
  };
  return (
    <Card title="Media" actions={<button onClick={addUrl} className="text-[13px] font-medium text-sky-700 hover:underline">Add from URL</button>}>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={e => { onAdd(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      {imgs.length ? (
        <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5" onDragOver={e => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)} onDrop={dropFiles}>
          {imgs.map((im, i) => (
            <div key={im.src + i} draggable onDragStart={() => setDrag(i)} onDragEnd={() => setDrag(null)}
              onDragOver={e => { if (drag !== null) e.preventDefault(); }} onDrop={e => { if (drag !== null && drag !== i) { e.preventDefault(); e.stopPropagation(); move(drag, i); } setDrag(null); }}
              className={cx("group relative aspect-square cursor-grab overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50", i === 0 && "col-span-2 row-span-2", drag === i && "opacity-40")}>
              <img src={im.src} alt={im.alt ?? ""} className="size-full object-cover" draggable={false} />
              <div className="absolute inset-0 bg-black/0 transition group-hover:bg-black/25" />
              <div className="absolute right-1.5 top-1.5 flex gap-1 opacity-0 transition group-hover:opacity-100">
                {i > 0 && <button onClick={() => move(i, 0)} className="rounded-lg bg-white/95 px-2 py-1 text-[11px] font-medium text-zinc-800 shadow hover:bg-white">Make main</button>}
                <button onClick={() => onChange(imgs.filter((_, j) => j !== i))} className="grid size-6 place-items-center rounded-lg bg-white/95 text-zinc-700 shadow hover:bg-white hover:text-red-600" aria-label="Remove image"><Trash2 className="size-3.5" /></button>
              </div>
              {i === 0 && <span className="absolute bottom-1.5 left-1.5 rounded-md bg-white/95 px-1.5 py-0.5 text-[11px] font-medium text-zinc-700 shadow">Main</span>}
            </div>
          ))}
          <button onClick={() => input.current?.click()} disabled={busy}
            className={cx("grid aspect-square place-items-center rounded-xl border-2 border-dashed text-zinc-500 transition hover:border-zinc-400 hover:bg-zinc-50 hover:text-zinc-800", over ? "border-zinc-900 bg-zinc-50" : "border-zinc-300")} aria-label="Add images">
            {busy ? <span className="text-xs">Uploading…</span> : <Plus className="size-6" />}
          </button>
        </div>
      ) : (
        <div onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={dropFiles}
          className={cx("flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-10 text-center transition", over ? "border-zinc-900 bg-zinc-50" : "border-zinc-300")}>
          <ImagePlus className="size-7 text-zinc-400" />
          <div className="flex gap-2"><Button onClick={() => input.current?.click()} loading={busy}>Upload new</Button><Button variant="ghost" onClick={addUrl}>Add from URL</Button></div>
          <p className="text-xs text-zinc-500">Accepts images. Drag them here, or drag thumbnails to reorder.</p>
        </div>
      )}
      {imgs.some(i => i.src.includes("cdn.shopify.com")) && <p className="mt-3 text-xs text-amber-700">Some images are still on Shopify. Copy them on the Import page before closing Shopify.</p>}
    </Card>
  );
}

function Sales({ productId, orders, currency }: { productId: string; orders: Order[] | null; currency: string }) {
  const stats = useMemo(() => {
    if (!orders) return null;
    const since = Date.now() - 90 * 864e5;
    let units = 0, net = 0; const buyers = new Set<string>();
    for (const o of orders) {
      if (o.cancelledAt || o.financialStatus === "voided" || new Date(orderDate(o)).getTime() < since) continue;
      for (const li of o.items ?? []) if (li.productId === productId) {
        units += li.quantity || 0; net += (li.price || 0) * (li.quantity || 0) - (li.discount || 0);
        buyers.add(o.customerEmail || o.customerName || o.$id);
      }
    }
    return { units, net, buyers: buyers.size };
  }, [orders, productId]);
  return (
    <Section title="Sales past 90 days">
      {!stats ? <p className="text-sm text-zinc-400">Loading…</p> : !stats.units ? <p className="text-sm text-zinc-500">No sales yet.</p> : (
        <ul className="list-disc space-y-1 pl-5 text-sm text-zinc-800 marker:text-zinc-400">
          <li><span className="tabular-nums">{stats.units}</span> unit{stats.units === 1 ? "" : "s"} sold</li>
          <li><span className="tabular-nums">{stats.buyers}</span> buyer{stats.buyers === 1 ? "" : "s"}</li>
          <li><span className="tabular-nums">{money(stats.net, currency)}</span> in net sales</li>
        </ul>
      )}
    </Section>
  );
}

function SeoCard({ p, s, handle, forceOpen, onHandle, onSeo, children }: {
  p: Draft; s: Site; handle: string; forceOpen: boolean; onHandle(v: string): void; onSeo(k: "seoTitle" | "seoDescription", v: string): void; children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const shown = open || forceOpen;
  const title = p.seoTitle || fullTitle(p) || "Product title";
  const plain = (p.description ?? "").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  const desc = p.seoDescription || plain.slice(0, 160);
  const url = storeUrl(s, productPath({ $id: "", title: p.title, handle }));
  return (
    <Card title="Search engine listing" actions={!shown && <button onClick={() => setOpen(true)} className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100" aria-label="Edit search engine listing"><Pencil className="size-4" /></button>}>
      <div className="rounded-xl bg-zinc-50 p-3">
        <div className="truncate text-xs text-zinc-600">{s.name} · <span className="text-zinc-500">{url}</span></div>
        <div className="mt-0.5 truncate text-[17px] leading-snug text-[#1a0dab]">{title}</div>
        <div className="mt-0.5 line-clamp-2 text-[13px] text-zinc-600">{desc || "Add a description to see how this product might appear in search results."}</div>
      </div>
      {shown && (
        <div className="mt-4 space-y-3">
          <Label text="Page title" hint={`${(p.seoTitle || fullTitle(p)).length} of 70 characters used`}><Input value={p.seoTitle ?? ""} onChange={e => onSeo("seoTitle", e.target.value)} placeholder={fullTitle(p)} /></Label>
          <Label text="Meta description" hint={`${(p.seoDescription ?? "").length} of 160 characters used`}><Textarea rows={3} value={p.seoDescription ?? ""} onChange={e => onSeo("seoDescription", e.target.value)} placeholder={plain.slice(0, 160)} /></Label>
          <Label text="URL handle" hint="The same path as on Shopify.">
            <div className="flex items-center overflow-hidden rounded-xl border border-zinc-300 bg-white focus-within:border-zinc-900 focus-within:ring-1 focus-within:ring-zinc-900">
              <span className="border-r border-zinc-200 bg-zinc-50 px-3 py-[7px] font-mono text-xs text-zinc-500">/products/</span>
              <input className="min-w-0 flex-1 px-3 py-[7px] font-mono text-sm outline-none" value={p.handle ?? ""} placeholder={handle}
                onChange={e => onHandle(e.target.value)} onBlur={() => p.handle && onHandle(slug(p.handle))} />
            </div>
          </Label>
          {children}
        </div>
      )}
    </Card>
  );
}

function PreviewFrame({ mode, setMode, src, dirty }: { mode: "desktop" | "mobile"; setMode(m: "desktop" | "mobile" | null): void; src: string; dirty: boolean }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMode(null); };
    addEventListener("keydown", esc); return () => removeEventListener("keydown", esc);
  }, [setMode]);
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-zinc-900/80 p-3 backdrop-blur-sm sm:p-6" onMouseDown={() => setMode(null)}>
      <div className="mx-auto mb-3 flex w-full max-w-6xl items-center gap-2" onMouseDown={e => e.stopPropagation()}>
        <div className="flex rounded-full bg-white/10 p-1">
          {(["desktop", "mobile"] as const).map(m => (
            <button key={m} onClick={() => setMode(m)} className={cx("flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-medium", mode === m ? "bg-white text-zinc-900" : "text-zinc-200 hover:text-white")}>
              {m === "desktop" ? <Monitor className="size-4" /> : <Smartphone className="size-4" />}{m === "desktop" ? "Desktop" : "Mobile"}
            </button>
          ))}
        </div>
        {dirty && <span className="text-xs text-amber-300">Showing the last saved version</span>}
        <a href={src} target="_blank" rel="noreferrer" className="ml-auto rounded-full px-3 py-1 text-sm font-medium text-zinc-200 ring-1 ring-white/20 hover:bg-white/10">Open in new tab</a>
        <button onClick={() => setMode(null)} className="grid size-8 place-items-center rounded-full bg-white text-zinc-900" aria-label="Close preview"><X className="size-4" /></button>
      </div>
      <div className="mx-auto flex min-h-0 w-full flex-1 justify-center" onMouseDown={e => e.stopPropagation()}>
        <iframe title="Product preview" src={src} className={cx("h-full rounded-2xl bg-white shadow-2xl transition-all", mode === "mobile" ? "w-[390px] max-w-full" : "w-full max-w-6xl")} />
      </div>
    </div>
  );
}

function DeliverableRow({ label, name, fallback, busy, onPick, onClear }: {
  label: string; name: string | null; fallback?: string; busy: boolean; onPick(f: File | undefined): void; onClear(): void;
}) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-zinc-200 px-3 py-2 text-sm">
      <span className="w-28 shrink-0 truncate text-zinc-500" title={label}>{label}</span>
      {name ? <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate font-medium"><FileArchive className="size-4 shrink-0 text-zinc-500" />{name}</span>
        : fallback ? <span className="flex-1 text-xs text-zinc-500">{fallback}</span>
        : <span className="flex-1"><Badge tone="yellow">No download file</Badge></span>}
      <label className={buttonClass("secondary", cx("cursor-pointer !px-3 !py-1 text-[13px]", busy && "pointer-events-none opacity-50"))}>
        {busy ? "Uploading…" : name ? "Replace" : "Upload"}
        <input type="file" hidden accept=".zip,.rar,.7z,.pdf,.epub,.mp3,.wav,.mp4,.mov,.png,.jpg,.jpeg,.psd,.ai,.svg,.ttf,.otf,.csv,.txt,.xlsx,.docx,.pptx,.procreate,.brushset,.abr,.cube,.xmp,.dng"
          onChange={e => { onPick(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
      {name && <button className="rounded-lg p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600" onClick={onClear} aria-label="Remove file"><Trash2 className="size-4" /></button>}
    </div>
  );
}
