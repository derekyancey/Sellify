import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ExternalLink, FileArchive, ImageOff, Infinity as InfinityIcon, Layers, Loader2, Package, Plus, Search, Trash2, Upload, X, Zap } from "lucide-react";
import { useSite, useStorePath } from "../../context/Site";
import { create, remove, update } from "../../lib/data";
import { uploadDeliverable, uploadFile } from "../../lib/files";
import { useAsync } from "../../lib/useAsync";
import { loadTheme, templateName } from "../../lib/themes";
import { money } from "../../lib/format";
import { fullTitle, isBundle, type Collection, type Product, type ProductImage, type Variant } from "../../lib/types";
import { isSmart, matchesRules, syncCollections } from "../../lib/collections";
import { MediaPicker } from "../../components/MediaPicker";
import RichTextEditor from "../../components/RichTextEditor";
import { PriceInput, SearchPreview, TagsInput, plainText } from "../../components/forms";
import { Badge, Button, ErrorBox, Field, Input, Modal, Select, Textarea, cx } from "../../components/ui";
import { redirectMoved } from "../../lib/redirects";
import { productPath, slug, storeUrl, uniqueHandle } from "../../lib/urls";

export type Draft = Omit<Product, "$id" | "$createdAt" | "siteId"> & { $id?: string };
export const newVariant = (): Variant => ({ id: "v" + Math.random().toString(36).slice(2, 12), title: "Default Title", price: 0, inventory: 0 });

/** Add or edit a product: what shoppers see on the left, how it's organised on the right. */
export default function ProductForm({ initial, collections, products, onClose, onSaved }: { initial: Draft; collections: Collection[]; products: Product[]; onClose(): void; onSaved(): void }) {
  const { site } = useSite(); const s = site!;
  const sp = useStorePath();
  const [p, setP] = useState<Draft>(initial);
  const manual = collections.filter(c => !isSmart(c));
  const [inManual, setInManual] = useState<Set<string>>(() => new Set(initial.$id ? manual.filter(c => (c.productIds ?? []).includes(initial.$id!)).map(c => c.$id) : []));
  const theme = useAsync(() => s.themeId ? loadTheme(s.themeId, s.$id) : Promise.resolve(null), [s.themeId]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const topRef = useRef<HTMLDivElement>(null);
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

  const setImages = (fn: (x: ProductImage[]) => ProductImage[]) => setP(x => ({ ...x, images: fn(x.images ?? []) }));

  // Closing with unsaved changes asks first. Compared with what was opened, so undoing a change by hand counts as no change.
  const now = JSON.stringify([p, [...inManual].sort(), bundleMode]);
  const [opened] = useState(now);
  const dirty = now !== opened;
  const close = () => { if (!busy && (!dirty || confirm("Close without saving? Your changes to this product will be lost."))) onClose(); };
  useEffect(() => {
    if (!dirty) return;
    const on = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", on); return () => removeEventListener("beforeunload", on);
  }, [dirty]);

  const [uploading, setUploading] = useState<string | null>(null); // "product" or a variant id
  const attach = async (target: "product" | number, file: File | undefined) => {
    if (!file) return;
    setErr(null); setUploading(target === "product" ? "product" : vs[target].id);
    try {
      const up = await uploadDeliverable(s.$id, file);
      if (target === "product") setP(x => ({ ...x, deliverableFileId: up.id, deliverableName: up.name }));
      else setV(target, { deliverableFileId: up.id, deliverableName: up.name });
    } catch (e: any) { fail(`Upload failed: ${e.message}`); }
    finally { setUploading(null); }
  };

  const fail = (m: string) => { setErr(m); topRef.current?.scrollIntoView({ block: "center" }); };
  const save = async () => {
    if (!p.title.trim()) { fail("Give the product a title."); return; }
    if (!vs.length || vs.some(v => !(v.price >= 0) || !v.title.trim())) { fail(vs.length > 1 ? "Every option needs a name and a price." : "Add a price. Use 0 if it's free."); return; }
    if (otherHandles.includes(handle)) { fail(`Another product already uses the URL /products/${handle}.`); return; }
    if (bundleMode === "list" && !(p.bundleProductIds ?? []).length) { fail("Choose the products in this bundle, or choose “Not a bundle”."); return; }
    setBusy(true);
    const cheapest = vs.reduce((a, b) => (b.price < a.price ? b : a));
    const tracked = p.tracksInventory !== false;
    const data: any = {
      title: p.title.trim(), subtitle: p.subtitle?.trim() || null, description: p.description, status: p.status, vendor: p.vendor || null, productType: p.productType || null,
      tags: p.tags ?? [], seoTitle: p.seoTitle || null, seoDescription: p.seoDescription || null, handle,
      images: imgs, imageUrl: imgs[0]?.src ?? null, variants: vs, tracksInventory: tracked, templateSuffix: p.templateSuffix ?? "",
      price: cheapest.price, compareAtPrice: cheapest.compareAtPrice ?? null, sku: vs[0].sku || null,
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
    } catch (e: any) { fail(e.message); setBusy(false); }
  };
  const del = async () => { if (p.$id && confirm(`Delete "${p.title}"?`)) { await remove("products", p.$id); await syncCollections(s.$id).catch(() => {}); onSaved(); } };
  const asProduct = { ...p, $id: p.$id ?? "", $createdAt: "", siteId: s.$id, price: Math.min(...vs.map(v => v.price)),
    inventory: vs.reduce((t, v) => t + Math.max(0, v.inventory || 0), 0) } as Product;
  const smartIn = collections.filter(c => isSmart(c) && matchesRules(asProduct, c.rules));

  const multi = vs.length > 1;
  const onStore = initial.$id && initial.handle && (initial.status === "active" || initial.status === "unlisted") && s.domain ? storeUrl(s, `/products/${initial.handle}`) : null;
  const allTags = [...new Set(products.flatMap(x => x.tags ?? []))].sort();
  const known = (f: (x: Product) => string | null | undefined) => [...new Set(products.map(f).filter(Boolean) as string[])].sort();
  const designs = theme.data?.productTemplates ?? [];

  return (
    <Modal full open title={initial.$id ? fullTitle(initial as Product) || "Edit product" : "Add product"} onClose={close}
      footer={<>{p.$id && <Button variant="ghost" className="!text-red-600" onClick={del}>Delete</Button>}
        <span className="mr-auto self-center text-sm text-zinc-500" role="status">{dirty ? "Unsaved changes" : ""}</span>
        {onStore && <a href={onStore} target="_blank" rel="noreferrer" className="hidden items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium text-zinc-600 hover:bg-zinc-100 sm:inline-flex"><ExternalLink className="size-4" />View on store</a>}
        <Button onClick={close}>Cancel</Button><Button variant="primary" loading={busy} onClick={save}>Save</Button></>}>
      <div ref={topRef}>{err && <ErrorBox error={err} />}</div>
      {p.source === "shopify" && <p className="rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-900">Imported from Shopify. Importing a newer export overwrites these fields, except a title you've split into title and subtitle.</p>}

      <div className="grid gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-7">
          <div className="grid gap-3 sm:grid-cols-5">
            <div className="sm:col-span-3"><Field label="Title"><Input value={p.title} onChange={e => setP(x => ({ ...x, title: e.target.value, handle: handleTouched ? x.handle : "" }))} placeholder="e.g. Replica 3" /></Field></div>
            <div className="sm:col-span-2"><Field label="Subtitle" hint="Small text under the title."><Input value={p.subtitle ?? ""} onChange={e => set("subtitle", e.target.value)} placeholder="e.g. Title Presets" /></Field></div>
          </div>

          <Part title="Description">
            <RichTextEditor siteId={s.$id} label="Description" value={p.description ?? ""} onChange={html => set("description", html)} placeholder="Tell shoppers what this is and why they'll want it." minHeight={260} />
          </Part>

          <Images siteId={s.$id} title={fullTitle(p)} images={imgs} onChange={setImages} onError={setErr} />

          <Part title={multi ? `Options and prices${optionName !== "Option" ? ` (${optionName})` : ""}` : "Price"}
            action={<button type="button" className="text-sm underline" onClick={() => set("variants", [...vs.map(v => v.title === "Default Title" ? { ...v, title: "Option 1" } : v), { ...newVariant(), price: vs[0]?.price ?? 0, title: `Option ${vs.length + 1}` }])}>{multi ? "Add another option" : "Sell in several options"}</button>}>
            <div className="space-y-3">
              {vs.map((v, i) => (
                <div key={v.id} className={multi ? "rounded-xl border border-zinc-200 p-3" : ""}>
                  {multi && <div className="mb-3 flex items-end gap-2">
                    <div className="flex-1"><Field label="Option name"><Input value={v.title} onChange={e => setV(i, { title: e.target.value })} placeholder="e.g. Mac" /></Field></div>
                    <button type="button" onClick={() => set("variants", vs.filter((_, j) => j !== i))} className="rounded-lg p-2.5 text-zinc-500 hover:bg-red-50 hover:text-red-600" aria-label={`Remove ${v.title}`}><Trash2 className="size-4" /></button>
                  </div>}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <Field label="Price"><PriceInput label="Price" currency={s.currency} value={v.price} onChange={n => setV(i, { price: n ?? NaN })} /></Field>
                    <Field label="Before sale"><PriceInput label="Price before the sale" optional currency={s.currency} value={v.compareAtPrice} placeholder="None" onChange={n => setV(i, { compareAtPrice: n })} /></Field>
                    <Field label="SKU"><Input value={v.sku ?? ""} placeholder="Optional" onChange={e => setV(i, { sku: e.target.value })} /></Field>
                    {p.tracksInventory !== false && <Field label="In stock"><Input type="number" value={v.inventory} onFocus={e => e.target.select()} onChange={e => setV(i, { inventory: +e.target.value })} /></Field>}
                  </div>
                  {!!v.compareAtPrice && v.price >= 0 && <p className="mt-1.5 text-xs text-zinc-500">{v.compareAtPrice > v.price
                    ? <>Shoppers see {money(v.price, s.currency)} with <s>{money(v.compareAtPrice, s.currency)}</s> crossed out: {Math.round((1 - v.price / v.compareAtPrice) * 100)}% off.</>
                    : "No sale is shown: the price before the sale has to be higher than the price."}</p>}
                </div>
              ))}
            </div>
            <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={p.tracksInventory !== false} onChange={e => set("tracksInventory", e.target.checked)} />Count stock <span className="text-zinc-500">(leave off for digital products)</span></label>
          </Part>

          <Part title={bundleMode !== "none" ? "Download file (optional for a bundle)" : "Download file"}
            hint={`${bundleMode !== "none" ? "Buyers get the bundle's products either way. A file here is delivered too, e.g. a bonus or one zip of everything. " : ""}Kept private. Buyers get their own link that expires.`}>
            <DeliverableRow label={multi ? "All options" : "File"} name={p.deliverableFileId ? p.deliverableName || "File attached" : null}
              busy={uploading === "product"} onPick={f => attach("product", f)} onClear={() => setP(x => ({ ...x, deliverableFileId: undefined, deliverableName: undefined }))} />
            {multi && <div className="mt-2 space-y-1">
              <p className="text-xs text-zinc-500">An option with its own file delivers that file instead.</p>
              {vs.map((v, i) => <DeliverableRow key={v.id} label={v.title} name={v.deliverableFileId ? v.deliverableName || "File attached" : null}
                fallback={p.deliverableFileId ? "Uses the file above" : undefined} busy={uploading === v.id}
                onPick={f => attach(i, f)} onClear={() => setV(i, { deliverableFileId: null, deliverableName: null })} />)}
            </div>}
          </Part>

          <BundleSection self={p.$id} mode={bundleMode} ids={p.bundleProductIds ?? []} products={products}
            onMode={setBundleMode} onIds={ids => set("bundleProductIds", ids)} />
        </div>

        <div className="min-w-0 space-y-6 lg:border-l lg:border-zinc-200 lg:pl-8">
          <Field label="Status" hint={STATUS[p.status]}>
            <Select value={p.status} onChange={e => set("status", e.target.value as Product["status"])}>
              <option value="active">Active</option><option value="unlisted">Unlisted</option><option value="draft">Draft</option><option value="archived">Archived</option>
            </Select>
          </Field>

          {theme.data && (
            <div>
              <Field label="Page design" hint="How this product's page is laid out.">
                <Select value={p.templateSuffix ?? ""} onChange={e => set("templateSuffix", e.target.value)}>
                  {designs.map(t => <option key={t.suffix} value={t.suffix}>{t.label}</option>)}
                  {p.templateSuffix && !designs.some(t => t.suffix === p.templateSuffix) && <option value={p.templateSuffix}>{p.templateSuffix} (missing: uses the default)</option>}
                </Select>
              </Field>
              <a className="mt-1.5 inline-flex items-center gap-1 text-sm underline" target="_blank" rel="noreferrer"
                href={sp(`/channels/online-store/themes/${s.themeId}/edit?design=${encodeURIComponent(templateName(designs.some(t => t.suffix === p.templateSuffix) ? p.templateSuffix! : ""))}${initial.handle ? `&product=${initial.handle}` : ""}`)}>Edit this design<ExternalLink className="size-3.5" /></a>
            </div>
          )}

          <Part title="Organize">
            <div className="space-y-3">
              <Field label="Product type"><Input list="product-types" value={p.productType ?? ""} placeholder="e.g. LUTs" onChange={e => set("productType", e.target.value)} /></Field>
              <Field label="Brand"><Input list="product-brands" value={p.vendor ?? ""} onChange={e => set("vendor", e.target.value)} /></Field>
              <datalist id="product-types">{known(x => x.productType).map(x => <option key={x} value={x} />)}</datalist>
              <datalist id="product-brands">{known(x => x.vendor).map(x => <option key={x} value={x} />)}</datalist>
              <div className="text-sm"><div className="mb-1 font-medium text-zinc-700">Tags</div><TagsInput value={p.tags ?? []} suggestions={allTags} onChange={t => set("tags", t)} /></div>
            </div>
          </Part>

          {collections.length > 0 && (
            <Part title="Collections">
              {manual.length > 0 && <div className="max-h-52 space-y-1.5 overflow-y-auto text-sm">{manual.map(c => (
                <label key={c.$id} className="flex items-center gap-2"><input type="checkbox" checked={inManual.has(c.$id)}
                  onChange={() => setInManual(x => { const n = new Set(x); if (n.has(c.$id)) n.delete(c.$id); else n.add(c.$id); return n; })} />{c.title}</label>))}</div>}
              {smartIn.length > 0 && <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-zinc-600"><Zap className="size-3.5 text-amber-500" />Added automatically:
                {smartIn.map(c => <Badge key={c.$id}>{c.title}</Badge>)}</div>}
              {!manual.length && !smartIn.length && <p className="text-xs text-zinc-500">Not in any automatic collection. Change its type or tags to match one.</p>}
            </Part>
          )}

          <Part title="On Google">
            <SearchPreview url={storeUrl(s, productPath({ $id: "", title: p.title, handle }))} title={p.seoTitle || fullTitle(p)} description={p.seoDescription || plainText(p.description ?? "")} />
            <details className="mt-2 text-sm" open={handleChanged || undefined}><summary className="cursor-pointer underline">Edit title, text and link</summary>
              <div className="mt-3 space-y-3">
                <Field label="Title" hint={`${(p.seoTitle || fullTitle(p)).length}/70 characters`}><Input value={p.seoTitle ?? ""} onChange={e => set("seoTitle", e.target.value)} placeholder={fullTitle(p)} /></Field>
                <Field label="Text" hint={`${(p.seoDescription ?? "").length}/160 characters`}><Textarea rows={3} value={p.seoDescription ?? ""} onChange={e => set("seoDescription", e.target.value)} /></Field>
                <Field label="Link">
                  <div className="flex items-center gap-1"><span className="text-xs text-zinc-500">/products/</span>
                    <Input className="min-w-0 flex-1" value={p.handle ?? ""} placeholder={handle}
                      onChange={e => { setHandleTouched(true); set("handle", e.target.value); }} onBlur={() => p.handle && set("handle", slug(p.handle))} /></div>
                </Field>
                {handleChanged && <label className="flex items-start gap-2 text-xs"><input type="checkbox" className="mt-0.5" checked={keepOldUrl} onChange={e => setKeepOldUrl(e.target.checked)} />
                  Send visitors from the old link (/products/{initial.handle}) to the new one</label>}
              </div>
            </details>
          </Part>
        </div>
      </div>
    </Modal>
  );
}

const STATUS: Record<Product["status"], string> = {
  active: "Visible in your store and for sale.", unlisted: "For sale, but only to people with the link.", draft: "Hidden while you work on it.", archived: "Hidden and no longer for sale.",
};

function Part({ title, hint, action, children }: { title: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-3"><h4 className="text-sm font-medium text-zinc-700">{title}</h4>{action}</div>
      {hint && <p className="-mt-1 mb-2 text-xs text-zinc-500">{hint}</p>}
      {children}
    </section>
  );
}

/** Product pictures: drop files in, drag to reorder; the first one is the main picture. */
function Images({ siteId, title, images, onChange, onError }: { siteId: string; title: string; images: ProductImage[]; onChange(fn: (x: ProductImage[]) => ProductImage[]): void; onError(m: string): void }) {
  const [busy, setBusy] = useState(0);
  const [picking, setPicking] = useState(false);
  const [sel, setSel] = useState<number | null>(null);
  const [from, setFrom] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [files, setFiles] = useState(false);   // files from the computer are being held over the box
  const upload = async (list: File[]) => {
    const pics = list.filter(f => f.type.startsWith("image/"));
    if (pics.length < list.length) onError("Only pictures can be added here.");
    setBusy(n => n + pics.length);
    for (const f of pics) {
      try { const up = await uploadFile(siteId, f); onChange(x => [...x, { src: up.url, alt: title }]); }
      catch (e: any) { onError(`${f.name} didn't upload: ${e.message}`); }
      finally { setBusy(n => n - 1); }
    }
  };
  const move = (a: number, b: number) => { if (a === b || b < 0 || b >= images.length) return; onChange(x => { const n = [...x]; n.splice(b, 0, ...n.splice(a, 1)); return n; }); setSel(b); };
  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes("Files");
  const chosen = sel !== null ? images[sel] : undefined;
  const tool = "rounded-full border border-zinc-200 px-3 py-1 text-sm hover:border-zinc-900 disabled:opacity-40";
  return (
    <Part title="Pictures" hint={images.length > 1 ? "Drag to change the order. The first one is the main picture." : undefined}>
      <div className={cx("grid grid-cols-3 gap-2 rounded-xl sm:grid-cols-5 xl:grid-cols-6", files && "outline-2 outline-offset-4 outline-dashed outline-brand-500")}
        onDragOver={e => { if (from === null && hasFiles(e)) { e.preventDefault(); setFiles(true); } }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setFiles(false); }}
        onDrop={e => { if (from === null && hasFiles(e)) { e.preventDefault(); setFiles(false); upload(Array.from(e.dataTransfer.files)); } }}>
        {images.map((im, i) => (
          <button type="button" key={im.src + i} draggable aria-pressed={sel === i} aria-label={`Picture ${i + 1}${im.alt ? `: ${im.alt}` : ""}`} onClick={() => setSel(sel === i ? null : i)}
            onDragStart={e => { setFrom(i); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", "picture"); }} onDragEnd={() => { setFrom(null); setOver(null); }}
            onDragOver={e => { if (from !== null) { e.preventDefault(); setOver(i); } }} onDrop={e => { if (from !== null) { e.preventDefault(); move(from, i); setFrom(null); setOver(null); } }}
            className={cx("relative aspect-square cursor-grab overflow-hidden rounded-xl border bg-zinc-50", sel === i ? "border-zinc-900 ring-2 ring-zinc-900" : over === i && from !== i ? "border-brand-500 ring-2 ring-brand-500" : "border-zinc-200", from === i && "opacity-40")}>
            <img src={im.src} alt="" loading="lazy" draggable={false} className="size-full object-cover" />
            {i === 0 && <span className="absolute left-1.5 top-1.5 rounded-full bg-zinc-900 px-2 py-0.5 text-[11px] font-medium text-white">Main</span>}
          </button>
        ))}
        {Array.from({ length: busy }, (_, i) => <div key={"u" + i} className="grid aspect-square place-items-center rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-500"><Loader2 className="size-5 animate-spin" aria-label="Uploading" /></div>)}
        <label className="grid aspect-square cursor-pointer place-items-center rounded-xl border-2 border-dashed border-zinc-300 p-2 text-center text-xs text-zinc-600 focus-within:border-zinc-900 hover:border-zinc-500">
          <span><Upload className="mx-auto mb-1 size-5" />Add or drop pictures</span>
          <input type="file" accept="image/*" multiple className="sr-only" onChange={e => { upload(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
        </label>
      </div>
      <button type="button" className="mt-2 text-sm underline" onClick={() => setPicking(true)}>Choose from your files</button>
      {chosen && sel !== null && (
        <div className="mt-3 space-y-3 rounded-xl border border-zinc-200 p-3">
          <Field label="What's in the picture" hint="Read aloud to blind shoppers, and used by Google."><Input value={chosen.alt ?? ""} onChange={e => onChange(x => x.map((y, j) => j === sel ? { ...y, alt: e.target.value } : y))} /></Field>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={tool} disabled={sel === 0} onClick={() => move(sel, 0)}>Make main</button>
            <button type="button" className={tool} disabled={sel === 0} onClick={() => move(sel, sel - 1)}>Move earlier</button>
            <button type="button" className={tool} disabled={sel === images.length - 1} onClick={() => move(sel, sel + 1)}>Move later</button>
            <button type="button" className={cx(tool, "text-red-600")} onClick={() => { onChange(x => x.filter((_, j) => j !== sel)); setSel(null); }}>Remove</button>
          </div>
        </div>
      )}
      {images.some(i => i.src.includes("cdn.shopify.com")) && <p className="mt-2 text-xs text-amber-700">Some pictures are still on Shopify. Copy them on the Import page before closing Shopify.</p>}
      {picking && <MediaPicker siteId={siteId} kind="image" onPick={url => { onChange(x => [...x, { src: url, alt: title }]); setPicking(false); }} onClose={() => setPicking(false)} />}
    </Part>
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
      <div className="mb-2 text-sm font-medium text-zinc-700">Bundle</div>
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
