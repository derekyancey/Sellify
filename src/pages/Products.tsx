import { useRef, useState, type ReactNode } from "react";
import { Check, FileArchive, ImageOff, Infinity as InfinityIcon, Layers, Package, Plus, Search, Trash2, Upload, X, Zap } from "lucide-react";
import { useSort } from "../lib/useSort";
import { Link } from "react-router-dom";
import { storeSlug, useSite, useStorePath } from "../context/Site";
import { create, list, remove, update } from "../lib/data";
import { uploadDeliverable, uploadFile } from "../lib/files";
import { useAsync } from "../lib/useAsync";
import { loadTheme } from "../lib/themes";
import { money } from "../lib/format";
import { fullTitle, isBundle, missingDeliverable, type Collection, type Product, type ProductImage, type Site, type Variant } from "../lib/types";
import { isSmart, matchesRules, syncCollections } from "../lib/collections";
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Modal, PageHeader, Select, Table, Td, Textarea } from "../components/ui";
import { downloadCsv } from "./Orders";
import { BulkActions } from "./products/BulkActions";
import { redirectMoved } from "../lib/redirects";
import { productPath, slug, storeUrl, uniqueHandle } from "../lib/urls";

type Draft = Omit<Product, "$id" | "$createdAt" | "siteId"> & { $id?: string };
const newVariant = (): Variant => ({ id: "v" + Math.random().toString(36).slice(2, 12), title: "Default Title", price: 0, inventory: 0 });
/** Stores that sell only digital downloads (MoonBear): new products default to not tracking stock. */
export const isDigitalStore = (s: Site) => /moonbear/i.test(`${s.domain ?? ""} ${s.name}`);
const blank = (s: Site): Draft => ({ title: "", description: "", price: 0, inventory: 0, status: "draft", sku: "", imageUrl: "", tracksInventory: !isDigitalStore(s), variants: [newVariant()], images: [] });
const statusTone = (s: string) => s === "active" ? "green" : s === "draft" ? "blue" : s === "unlisted" ? "yellow" : "gray";

const variantsOf = (p: Product): Variant[] => p.variants?.length ? p.variants
  : [{ id: "default", title: "Default Title", price: p.price, compareAtPrice: p.compareAtPrice, sku: p.sku, inventory: p.inventory }];
const priceLabel = (p: Product, currency: string) => {
  const ps = variantsOf(p).map(v => v.price); const lo = Math.min(...ps), hi = Math.max(...ps);
  return lo === hi ? money(lo, currency) : `${money(lo, currency)}–${money(hi, currency)}`;
};

export default function Products() {
  const { site } = useSite(); const s = site!;
  const sp = useStorePath();
  const { data, loading, error, reload } = useAsync(() => list("products", s.$id), [s.$id]);
  const cols = useAsync(() => list("collections", s.$id), [s.$id]);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const noFile = (data ?? []).filter(missingDeliverable);
  const rows = (data ?? []).filter(p => (status === "all" || (status === "nofile" ? missingDeliverable(p) : p.status === status))
    && (!q || `${p.title} ${p.subtitle ?? ""} ${p.sku ?? ""} ${p.vendor ?? ""} ${(p.tags ?? []).join(" ")} ${variantsOf(p).map(v => v.sku).join(" ")}`.toLowerCase().includes(q.toLowerCase())));
  const sort = useSort(rows, {
    title: p => p.title, status: p => p.status, type: p => p.productType, price: p => Math.min(...variantsOf(p).map(v => v.price)),
    // untracked products (digital) have no stock count; they sort after tracked ones
    inventory: p => (p.tracksInventory === false ? null : p.inventory),
  }, { id: "products" });

  // Ticked products stay ticked while searching or filtering, so a selection can be built up over several searches.
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const lastPick = useRef<string | null>(null);
  const selected = (data ?? []).filter(p => picked.has(p.$id));
  const shownPicked = rows.filter(p => picked.has(p.$id)).length;
  const allShown = rows.length > 0 && shownPicked === rows.length;
  const pick = (ids: string[], on: boolean) => setPicked(prev => { const n = new Set(prev); for (const id of ids) on ? n.add(id) : n.delete(id); return n; });
  /** Tick one row; with Shift, every row from the last one ticked to this one. */
  const pickRow = (id: string, on: boolean, range: boolean) => {
    const order = sort.rows.map(p => p.$id), from = lastPick.current ? order.indexOf(lastPick.current) : -1, to = order.indexOf(id);
    pick(range && from >= 0 ? order.slice(Math.min(from, to), Math.max(from, to) + 1) : [id], on);
    lastPick.current = id;
  };

  return (
    <>
      <PageHeader title="Products" subtitle={`${data?.length ?? 0} products`} actions={<>
        <Link to={sp("/import")} className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-zinc-50"><Upload className="size-4" />Import</Link>
        <Button onClick={() => downloadCsv(`${storeSlug(s)}-products.csv`, (selected.length ? selected : rows).flatMap(p => variantsOf(p).map(v => ({
          handle: p.handle ?? "", title: p.title, subtitle: p.subtitle ?? "", status: p.status, vendor: p.vendor ?? "", type: p.productType ?? "", tags: (p.tags ?? []).join(", "),
          variant: v.title, sku: v.sku ?? "", downloadFile: v.deliverableName || p.deliverableName || "", price: v.price, compareAtPrice: v.compareAtPrice ?? "", inventory: p.tracksInventory === false ? "not tracked" : v.inventory, image: p.imageUrl ?? "" }))))}>{selected.length ? `Export ${selected.length} selected` : "Export"}</Button>
        <Button variant="primary" onClick={() => setEditing(blank(s))}><Plus className="size-4" />Add product</Button>
      </>} />
      <Card>
        <div className="mb-3 flex flex-wrap gap-2">
          <Input placeholder="Search title, SKU, vendor, tag" value={q} onChange={e => setQ(e.target.value)} className="min-w-0 flex-1 sm:max-w-xs" />
          <Select value={status} onChange={e => setStatus(e.target.value)} className="w-40">
            {["all", "active", "unlisted", "draft", "archived"].map(x => <option key={x} value={x}>{x === "all" ? "All statuses" : x[0].toUpperCase() + x.slice(1)}</option>)}
            <option value="nofile">No download file ({noFile.length})</option>
          </Select>
        </div>
        {!loading && noFile.length > 0 && status !== "nofile" && (
          <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {noFile.length} of {data?.length} products have no download file yet. <button className="underline" onClick={() => setStatus("nofile")}>Show them</button>
          </p>
        )}
        {error && <ErrorBox error={error} />}
        <BulkActions key={s.$id} siteId={s.$id} selected={selected} hidden={selected.length - shownPicked} products={data ?? []} collections={cols.data ?? []} disabled={loading}
          onSelect={ids => setPicked(new Set(ids))} onChanged={() => { reload(); cols.reload(); }} />
        {loading ? <Loading /> : (
          <Table head={[<input type="checkbox" className="block size-4 cursor-pointer" aria-label="Select all shown products" checked={allShown} disabled={!rows.length}
            ref={el => { if (el) el.indeterminate = shownPicked > 0 && !allShown; }} onChange={() => pick(rows.map(p => p.$id), !allShown)} />, "", sort.th("Product", "title"), sort.th("Status", "status"), "Download", sort.th("Inventory", "inventory"), sort.th("Type", "type"), sort.th("Price", "price")]} empty={!rows.length}>
            {sort.rows.map(p => {
              const vs = variantsOf(p);
              return (
                <tr key={p.$id} onClick={() => setEditing({ ...p, variants: vs.map(v => ({ ...v })), images: p.images ?? (p.imageUrl ? [{ src: p.imageUrl }] : []) })} className={`cursor-pointer ${picked.has(p.$id) ? "bg-sky-50/60 hover:bg-sky-50" : "hover:bg-zinc-50"}`}>
                  {/* the whole cell ticks the box, so a near miss doesn't open the editor */}
                  <td className="w-10 p-0" onClick={e => e.stopPropagation()}>
                    <label className="flex cursor-pointer select-none items-center px-4 py-5">
                      <input type="checkbox" className="size-4 cursor-pointer" aria-label={`Select ${fullTitle(p)}`} checked={picked.has(p.$id)}
                        onChange={e => pickRow(p.$id, e.target.checked, (e.nativeEvent as MouseEvent).shiftKey)} />
                    </label>
                  </td>
                  <Td className="w-12">{p.imageUrl ? <img src={p.imageUrl} alt="" loading="lazy" className="size-9 rounded-md object-cover" /> : <div className="grid size-9 place-items-center rounded-md bg-zinc-100 text-zinc-400"><ImageOff className="size-4" /></div>}</Td>
                  <Td><div className="font-medium">{p.title}</div>{p.subtitle && <div className="text-xs text-zinc-500">{p.subtitle}</div>}{vs.length > 1 && <div className="text-xs text-zinc-500">{vs.length} variants</div>}</Td>
                  <Td><Badge tone={statusTone(p.status)}>{p.status}</Badge></Td>
                  <Td>{p.bundleAll ? <span className="inline-flex items-center gap-1 text-zinc-600"><InfinityIcon className="size-4 shrink-0" />All access</span>
                    : isBundle(p) ? <span className="inline-flex items-center gap-1 text-zinc-600"><Layers className="size-4 shrink-0" />Bundle · {p.bundleProductIds!.length} products</span>
                    : missingDeliverable(p) ? <Badge tone="yellow">No download file</Badge>
                    : <span className="inline-flex max-w-48 items-center gap-1 truncate text-zinc-600" title={p.deliverableName ?? ""}><FileArchive className="size-4 shrink-0" />{p.deliverableName || (vs.length > 1 ? "Per variant" : "File attached")}</span>}</Td>
                  <Td>{p.tracksInventory === false ? <span className="text-zinc-500">Not tracked</span>
                    : <span className={p.inventory < 10 ? "font-medium text-red-600" : ""}>{p.inventory} in stock</span>}</Td>
                  <Td className="text-zinc-500">{p.productType || "–"}</Td>
                  <Td className="whitespace-nowrap tabular-nums">{priceLabel(p, s.currency)}</Td>
                </tr>
              );
            })}
          </Table>
        )}
      </Card>
      {editing && <ProductForm initial={editing} collections={cols.data ?? []} products={data ?? []} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); cols.reload(); }} />}
    </>
  );
}

function ProductForm({ initial, collections, products, onClose, onSaved }: { initial: Draft; collections: Collection[]; products: Product[]; onClose(): void; onSaved(): void }) {
  const { site } = useSite(); const s = site!;
  const [p, setP] = useState<Draft>(initial);
  const manual = collections.filter(c => !isSmart(c));
  const [inManual, setInManual] = useState<Set<string>>(() => new Set(initial.$id ? manual.filter(c => (c.productIds ?? []).includes(initial.$id!)).map(c => c.$id) : []));
  const theme = useAsync(() => s.themeId ? loadTheme(s.themeId) : Promise.resolve(null), [s.themeId]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [handleTouched, setHandleTouched] = useState(!!initial.handle);
  const [keepOldUrl, setKeepOldUrl] = useState(true);
  const [bundleMode, setBundleMode] = useState<BundleMode>(initial.bundleAll ? "all" : initial.bundleProductIds?.length ? "list" : "none");
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setP(x => ({ ...x, [k]: v }));
  const otherHandles = products.filter(x => x.$id !== p.$id).map(x => x.handle).filter(Boolean) as string[];
  const handle = slug(p.handle || "") || uniqueHandle(p.title, otherHandles);
  const handleChanged = !!initial.handle && handle !== initial.handle;
  const vs = p.variants ?? [];
  const setV = (i: number, patch: Partial<Variant>) => set("variants", vs.map((v, j) => j === i ? { ...v, ...patch } : v));
  const imgs = p.images ?? [];
  const optionName = vs.find(v => v.options)?.options ? Object.keys(vs.find(v => v.options)!.options!)[0] : "Option";

  const addImages = async (files: FileList | null) => {
    if (!files) return;
    try { for (const f of Array.from(files)) { const up = await uploadFile(s.$id, f); set("images", [...(p.images ?? []), { src: up.url, alt: fullTitle(p) }]); } }
    catch (e: any) { setErr(e.message); }
  };

  const [uploading, setUploading] = useState<string | null>(null); // "product" or a variant id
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

  const save = async () => {
    if (!p.title.trim()) { setErr("Title is required"); return; }
    if (!vs.length || vs.some(v => !(v.price >= 0) || !v.title.trim())) { setErr("Every variant needs a name and a price."); return; }
    if (otherHandles.includes(handle)) { setErr(`Another product already uses the URL /products/${handle}.`); return; }
    if (bundleMode === "list" && !(p.bundleProductIds ?? []).length) { setErr("Choose the products in this bundle, or set Bundle to “Not a bundle”."); return; }
    setBusy(true);
    const cheapest = vs.reduce((a, b) => (b.price < a.price ? b : a));
    const tracked = p.tracksInventory !== false;
    const data: any = {
      title: p.title.trim(), subtitle: p.subtitle?.trim() || null, description: p.description, status: p.status, vendor: p.vendor || undefined, productType: p.productType || undefined,
      tags: p.tags ?? [], seoTitle: p.seoTitle || undefined, seoDescription: p.seoDescription || undefined, handle,
      images: imgs, imageUrl: imgs[0]?.src ?? (p.imageUrl || undefined), variants: vs, tracksInventory: tracked, templateSuffix: p.templateSuffix ?? "",
      price: cheapest.price, compareAtPrice: cheapest.compareAtPrice ?? undefined, sku: vs[0].sku || undefined,
      inventory: tracked ? vs.reduce((t, v) => t + Math.max(0, v.inventory || 0), 0) : 0,
      // file ID in the private deliverables bucket only; null clears it
      deliverableFileId: p.deliverableFileId || null, deliverableName: p.deliverableFileId ? (p.deliverableName || null) : null,
      // bundles: what buying this product delivers besides its own file
      bundleAll: bundleMode === "all", bundleProductIds: bundleMode === "list" ? (p.bundleProductIds ?? []) : [],
    };
    try {
      const id = p.$id ? (await update("products", p.$id, data), p.$id) : (await create("products", { ...data, siteId: s.$id })).$id;
      if (handleChanged && keepOldUrl) await redirectMoved(s.$id, `/products/${initial.handle}`, `/products/${handle}`);
      for (const c of manual) {
        const ids = c.productIds ?? [], want = inManual.has(c.$id);
        if (want !== ids.includes(id)) await update("collections", c.$id, { productIds: want ? [...ids, id] : ids.filter(x => x !== id) });
      }
      await syncCollections(s.$id);
      onSaved();
    } catch (e: any) { setErr(e.message); setBusy(false); }
  };
  const del = async () => { if (p.$id && confirm(`Delete "${p.title}"?`)) { await remove("products", p.$id); await syncCollections(s.$id).catch(() => {}); onSaved(); } };
  const asProduct = { ...p, $id: p.$id ?? "", $createdAt: "", siteId: s.$id, price: Math.min(...vs.map(v => v.price)),
    inventory: vs.reduce((t, v) => t + Math.max(0, v.inventory || 0), 0) } as Product;
  const smartIn = collections.filter(c => isSmart(c) && matchesRules(asProduct, c.rules));

  return (
    <Modal full open title={p.$id ? "Edit product" : "Add product"} onClose={onClose}
      footer={<>{p.$id && <Button variant="ghost" className="mr-auto text-red-600" onClick={del}>Delete</Button>}<Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={save}>Save</Button></>}>
      {err && <ErrorBox error={err} />}
      {p.source === "shopify" && <p className="rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-900">Imported from Shopify (handle <code>{p.handle}</code>). Re-importing a newer export overwrites these fields, except a title you've split into title and subtitle.</p>}
      <div className="grid gap-3 sm:grid-cols-5">
        <div className="sm:col-span-3"><Field label="Title"><Input value={p.title} onChange={e => setP(x => ({ ...x, title: e.target.value, handle: handleTouched ? x.handle : "" }))} placeholder="e.g. Replica 3" /></Field></div>
        <div className="sm:col-span-2"><Field label="Subtitle" hint="Shown under the title in small type."><Input value={p.subtitle ?? ""} onChange={e => set("subtitle", e.target.value)} placeholder="e.g. Title Presets" /></Field></div>
      </div>
      <Field label="Description" hint="HTML is kept as-is."><Textarea rows={14} className="font-mono text-xs" value={p.description ?? ""} onChange={e => set("description", e.target.value)} /></Field>

      <div>
        <div className="mb-1 flex items-center justify-between text-sm font-medium"><span>Images</span>
          <label className="cursor-pointer text-xs underline">Add<input type="file" accept="image/*" multiple hidden onChange={e => addImages(e.target.files)} /></label></div>
        {imgs.length ? (
          <div className="flex flex-wrap gap-2">
            {imgs.map((im: ProductImage, i) => (
              <div key={im.src + i} className="group relative">
                <img src={im.src} alt={im.alt ?? ""} className={"size-16 rounded-md object-cover " + (i === 0 ? "ring-2 ring-zinc-900" : "")} />
                <div className="absolute inset-x-0 bottom-0 hidden justify-between rounded-b-md bg-black/60 px-1 text-[10px] text-white group-hover:flex">
                  {i > 0 ? <button onClick={() => set("images", [im, ...imgs.filter((_, j) => j !== i)])}>main</button> : <span>main</span>}
                  <button onClick={() => set("images", imgs.filter((_, j) => j !== i))} aria-label="Remove image">✕</button>
                </div>
              </div>
            ))}
          </div>
        ) : <p className="text-xs text-zinc-500">No images.</p>}
        {imgs.some(i => i.src.includes("cdn.shopify.com")) && <p className="mt-1 text-xs text-amber-700">Some images are still on Shopify. Copy them on the Import page before closing Shopify.</p>}
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between text-sm font-medium"><span>{vs.length > 1 ? `Variants (${optionName})` : "Price & stock"}</span>
          <button className="text-xs underline" onClick={() => set("variants", [...vs.map(v => v.title === "Default Title" ? { ...v, title: "Option 1" } : v), { ...newVariant(), title: `Option ${vs.length + 1}` }])}>Add variant</button></div>
        <div className="space-y-2">
          {vs.map((v, i) => (
            <div key={v.id} className="grid grid-cols-2 gap-2 rounded-lg border border-zinc-200 p-2 sm:grid-cols-6">
              {vs.length > 1 && <Input className="col-span-2" value={v.title} onChange={e => setV(i, { title: e.target.value })} placeholder="Name, e.g. Mac" aria-label="Variant name" />}
              <Input type="number" step="0.01" min={0} value={v.price} onChange={e => setV(i, { price: +e.target.value })} aria-label="Price" title="Price" />
              <Input type="number" step="0.01" min={0} value={v.compareAtPrice ?? ""} placeholder="Compare at" onChange={e => setV(i, { compareAtPrice: e.target.value ? +e.target.value : null })} aria-label="Compare-at price" />
              <Input value={v.sku ?? ""} placeholder="SKU" onChange={e => setV(i, { sku: e.target.value })} aria-label="SKU" />
              <div className="flex gap-1">
                <Input type="number" value={p.tracksInventory === false ? "" : v.inventory} disabled={p.tracksInventory === false} placeholder="–" onChange={e => setV(i, { inventory: +e.target.value })} aria-label="Stock" title="Stock" />
                {vs.length > 1 && <button onClick={() => set("variants", vs.filter((_, j) => j !== i))} className="p-1 text-zinc-400 hover:text-red-600" aria-label="Remove variant"><Trash2 className="size-4" /></button>}
              </div>
            </div>
          ))}
        </div>
        <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={p.tracksInventory !== false} onChange={e => set("tracksInventory", e.target.checked)} />Track stock (turn off for digital products)</label>
      </div>

      <BundleSection self={p.$id} mode={bundleMode} ids={p.bundleProductIds ?? []} products={products}
        onMode={setBundleMode} onIds={ids => set("bundleProductIds", ids)} />

      <div>
        <div className="mb-1 text-sm font-medium">Download file{bundleMode !== "none" && <span className="font-normal text-zinc-500"> (optional for a bundle)</span>}</div>
        <p className="mb-2 text-xs text-zinc-500">{bundleMode !== "none" ? "Buyers get the bundle's products either way. A file here is delivered too, e.g. a bonus or one zip of everything. " : ""}Stored in private storage. Buyers get a signed link that expires, never a public URL.</p>
        <DeliverableRow label={vs.length > 1 ? "All variants" : "File"} name={p.deliverableFileId ? p.deliverableName || "File attached" : null}
          busy={uploading === "product"} onPick={f => attach("product", f)} onClear={() => setP(x => ({ ...x, deliverableFileId: undefined, deliverableName: undefined }))} />
        {vs.length > 1 && <div className="mt-2 space-y-1">
          <p className="text-xs text-zinc-500">A variant with its own file delivers that file instead.</p>
          {vs.map((v, i) => <DeliverableRow key={v.id} label={v.title} name={v.deliverableFileId ? v.deliverableName || "File attached" : null}
            fallback={p.deliverableFileId ? "Uses the file above" : undefined} busy={uploading === v.id}
            onPick={f => attach(i, f)} onClear={() => setV(i, { deliverableFileId: null, deliverableName: null })} />)}
        </div>}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Status">
          <Select value={p.status} onChange={e => set("status", e.target.value as Product["status"])}>
            <option value="active">Active: visible and for sale</option><option value="unlisted">Unlisted: for sale by link only</option>
            <option value="draft">Draft</option><option value="archived">Archived</option>
          </Select>
        </Field>
        <Field label="Product type"><Input value={p.productType ?? ""} onChange={e => set("productType", e.target.value)} /></Field>
        <Field label="Vendor"><Input value={p.vendor ?? ""} onChange={e => set("vendor", e.target.value)} /></Field>
        <Field label="Tags" hint="Comma separated"><Input value={(p.tags ?? []).join(", ")} onChange={e => set("tags", e.target.value.split(",").map(t => t.trim()).filter(Boolean))} /></Field>
      </div>
      {collections.length > 0 && (
        <div className="text-sm">
          <div className="mb-1 font-medium">Collections</div>
          {manual.length > 0 && <div className="flex flex-wrap gap-x-4 gap-y-1">{manual.map(c => (
            <label key={c.$id} className="flex items-center gap-1.5"><input type="checkbox" checked={inManual.has(c.$id)}
              onChange={() => setInManual(x => { const n = new Set(x); if (n.has(c.$id)) n.delete(c.$id); else n.add(c.$id); return n; })} />{c.title}</label>))}</div>}
          {smartIn.length > 0 && <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-zinc-600"><Zap className="size-3.5 text-amber-500" />Automatically in:
            {smartIn.map(c => <Badge key={c.$id}>{c.title}</Badge>)}</div>}
          {!manual.length && !smartIn.length && <p className="text-xs text-zinc-500">Not in any smart collection. Change its type or tags to match one.</p>}
        </div>
      )}
      {theme.data && (
        <Field label="Theme template" hint={`Which ${theme.data.name} product page design this product uses.`}>
          <Select value={p.templateSuffix ?? ""} onChange={e => set("templateSuffix", e.target.value)}>
            {theme.data.productTemplates.map(t => <option key={t.suffix} value={t.suffix}>{t.label}</option>)}
            {p.templateSuffix && !theme.data.productTemplates.some(t => t.suffix === p.templateSuffix) && <option value={p.templateSuffix}>{p.templateSuffix} (not in this theme: uses the default)</option>}
          </Select>
        </Field>
      )}
      <details className="text-sm" open={handleChanged || undefined}><summary className="cursor-pointer font-medium">Search engine listing</summary>
        <div className="mt-2 space-y-2">
          <Field label="URL handle" hint={<>{storeUrl(s, productPath({ $id: "", title: p.title, handle }))} — the same path as on Shopify.</>}>
            <div className="flex items-center gap-1"><span className="font-mono text-xs text-zinc-500">/products/</span>
              <Input className="flex-1 font-mono" value={p.handle ?? ""} placeholder={handle}
                onChange={e => { setHandleTouched(true); set("handle", e.target.value); }} onBlur={() => p.handle && set("handle", slug(p.handle))} /></div>
          </Field>
          {handleChanged && <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={keepOldUrl} onChange={e => setKeepOldUrl(e.target.checked)} />
            Redirect <code>/products/{initial.handle}</code> to the new URL (keeps links and search rankings)</label>}
          <Field label="SEO title"><Input value={p.seoTitle ?? ""} onChange={e => set("seoTitle", e.target.value)} placeholder={fullTitle(p)} /></Field>
          <Field label="SEO description"><Textarea rows={2} value={p.seoDescription ?? ""} onChange={e => set("seoDescription", e.target.value)} /></Field>
        </div>
      </details>
    </Modal>
  );
}

function DeliverableRow({ label, name, fallback, busy, onPick, onClear }: {
  label: string; name: string | null; fallback?: string; busy: boolean; onPick(f: File | undefined): void; onClear(): void;
}) {
  return (
    <div className="flex items-center gap-2 rounded-lg border border-zinc-200 px-2 py-1.5 text-sm">
      <span className="w-28 shrink-0 truncate text-zinc-500" title={label}>{label}</span>
      {name ? <span className="flex min-w-0 flex-1 items-center gap-1 truncate"><FileArchive className="size-4 shrink-0 text-zinc-500" />{name}</span>
        : fallback ? <span className="flex-1 text-xs text-zinc-500">{fallback}</span>
        : <span className="flex-1"><Badge tone="yellow">No download file</Badge></span>}
      <label className={"cursor-pointer text-xs underline " + (busy ? "pointer-events-none opacity-50" : "")}>
        {busy ? "Uploading…" : name ? "Replace" : "Upload"}
        <input type="file" hidden accept=".zip,.rar,.7z,.pdf,.epub,.mp3,.wav,.mp4,.mov,.png,.jpg,.jpeg,.psd,.ai,.svg,.ttf,.otf,.csv,.txt,.xlsx,.docx,.pptx,.procreate,.brushset,.abr,.cube,.xmp,.dng"
          onChange={e => { onPick(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
      {name && <button className="text-xs text-zinc-400 hover:text-red-600" onClick={onClear}>Remove</button>}
    </div>
  );
}

type BundleMode = "none" | "list" | "all";
const hasFile = (x: Product) => !!x.deliverableFileId || !!x.variants?.some(v => v.deliverableFileId);

/** Bundle: pick any number of products (search, add, remove), or "All access" to every product, now and later. */
function BundleSection({ self, mode, ids, products, onMode, onIds }: {
  self?: string; mode: BundleMode; ids: string[]; products: Product[]; onMode(m: BundleMode): void; onIds(ids: string[]): void;
}) {
  const [q, setQ] = useState("");
  const byId = new Map(products.map(x => [x.$id, x]));
  const chosen = ids.map(id => byId.get(id)).filter(Boolean) as Product[];
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (x: Product) => words.every(w => `${x.title} ${x.subtitle ?? ""} ${x.productType ?? ""} ${(x.tags ?? []).join(" ")}`.toLowerCase().includes(w));
  const byTitle = (a: Product, b: Product) => a.title.localeCompare(b.title);
  const candidates = products.filter(x => x.$id !== self && !ids.includes(x.$id) && x.status !== "archived" && matches(x)).sort(byTitle);
  const allAccess = products.filter(x => x.$id !== self && (x.status === "active" || x.status === "unlisted") && !isBundle(x) && hasFile(x)).sort(byTitle);
  const ready = chosen.filter(x => isBundle(x) || hasFile(x)).length;
  const options: { m: BundleMode; icon: ReactNode; title: string; text: string }[] = [
    { m: "none", icon: <Package className="size-4" />, title: "Not a bundle", text: "Delivers its own download file." },
    { m: "list", icon: <Layers className="size-4" />, title: "Choose products", text: "Buyers get a download for every product you pick." },
    { m: "all", icon: <InfinityIcon className="size-4" />, title: "All access", text: "Every product in the store, including ones you add later. Forever." },
  ];
  const thumb = (x: Product) => x.imageUrl ? <img src={x.imageUrl} alt="" loading="lazy" className="size-8 shrink-0 rounded object-cover" />
    : <div className="grid size-8 shrink-0 place-items-center rounded bg-zinc-100 text-zinc-400"><ImageOff className="size-3.5" /></div>;
  const name = (x: Product) => <span className="min-w-0 flex-1 truncate">{x.title}{x.subtitle && <span className="text-zinc-500"> · {x.subtitle}</span>}</span>;
  const fileNote = (x: Product) => isBundle(x) ? <Badge>Bundle</Badge> : !hasFile(x) ? <Badge tone="yellow">No file yet</Badge>
    : x.status !== "active" && x.status !== "unlisted" ? <Badge>{x.status}</Badge> : null;

  return (
    <div>
      <div className="mb-1 text-sm font-medium">Bundle</div>
      <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Bundle">
        {options.map(o => (
          <button key={o.m} type="button" role="radio" aria-checked={mode === o.m} onClick={() => onMode(o.m)}
            className={"rounded-lg border p-3 text-left text-sm transition " + (mode === o.m ? "border-zinc-900 ring-1 ring-zinc-900" : "border-zinc-200 hover:border-zinc-400")}>
            <div className="flex items-center gap-1.5 font-medium">{o.icon}{o.title}{mode === o.m && <Check className="ml-auto size-4" />}</div>
            <div className="mt-0.5 text-xs text-zinc-500">{o.text}</div>
          </button>
        ))}
      </div>

      {mode === "list" && (
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <div className="rounded-lg border border-zinc-200">
            <div className="flex items-center justify-between border-b border-zinc-200 px-3 py-2 text-sm">
              <span className="font-medium">In this bundle ({chosen.length})</span>
              {chosen.length > 0 && <button type="button" className="text-xs text-zinc-500 underline hover:text-red-600" onClick={() => onIds([])}>Remove all</button>}
            </div>
            {chosen.length ? (
              <ul className="max-h-80 divide-y divide-zinc-100 overflow-y-auto">
                {chosen.map(x => (
                  <li key={x.$id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                    {thumb(x)}{name(x)}{fileNote(x)}
                    <button type="button" onClick={() => onIds(ids.filter(id => id !== x.$id))} className="p-1 text-zinc-400 hover:text-red-600" aria-label={`Remove ${x.title}`}><X className="size-4" /></button>
                  </li>
                ))}
              </ul>
            ) : <p className="px-3 py-6 text-center text-xs text-zinc-500">Nothing yet. Add products from the list.</p>}
            {chosen.length > 0 && <p className="border-t border-zinc-200 px-3 py-2 text-xs text-zinc-500">
              {ready === chosen.length ? `All ${chosen.length} have a download file.` : `${ready} of ${chosen.length} have a download file; the rest show as “coming soon” until you upload one.`}</p>}
          </div>
          <div className="rounded-lg border border-zinc-200">
            <div className="flex items-center gap-2 border-b border-zinc-200 px-3 py-2">
              <Search className="size-4 shrink-0 text-zinc-400" />
              <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search products, types, tags" className="min-w-0 flex-1 bg-transparent text-sm outline-none" aria-label="Search products to add" />
              {candidates.length > 0 && <button type="button" className="shrink-0 text-xs underline" onClick={() => onIds([...ids, ...candidates.map(x => x.$id)])}>
                Add {q ? "these" : "all"} {candidates.length}</button>}
            </div>
            {candidates.length ? (
              <ul className="max-h-80 divide-y divide-zinc-100 overflow-y-auto">
                {candidates.map(x => (
                  <li key={x.$id}>
                    <button type="button" onClick={() => onIds([...ids, x.$id])} className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-zinc-50">
                      {thumb(x)}{name(x)}{fileNote(x)}<Plus className="size-4 shrink-0 text-zinc-500" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : <p className="px-3 py-6 text-center text-xs text-zinc-500">{q ? "No products match." : "Every product is already in this bundle."}</p>}
          </div>
        </div>
      )}

      {mode === "all" && (
        <div className="mt-3 rounded-lg bg-zinc-50 px-3 py-2.5 text-sm">
          <p>Buyers get a download for every active or unlisted product that has a download file: <strong>{allAccess.length} products</strong> today.
            Products you add or give a file later show up in their account automatically, for as long as they own it. Other bundles aren’t repeated.</p>
          <details className="mt-1.5 text-xs text-zinc-600"><summary className="cursor-pointer">See the {allAccess.length} products included today</summary>
            <p className="mt-1.5 leading-relaxed">{allAccess.map(x => x.title).join(" · ")}</p></details>
        </div>
      )}
    </div>
  );
}
