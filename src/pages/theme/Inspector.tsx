import { AlignCenter, AlignLeft, AlignRight, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart, ArrowDown, ArrowUp, Columns3, Plus, Rows3, X } from "lucide-react";
import { useState } from "react";
import RichTextEditor from "../../components/RichTextEditor";
import { Input, Textarea } from "../../components/ui";
import type { Json } from "../../lib/themes";
import { fullTitle, type Product } from "../../lib/types";
import { gapOf, px, space, text } from "./design";
import { Choice, ColorRow, Group, IconBtn, LinkRow, ListEditor, MediaRow, Row, SelectRow, Slider, TextRow, Toggle } from "./fields";

export interface InspectorCtx { siteId: string; theme: Json; products: Product[]; collections: { handle: string; title: string }[]; blogs: string[] }
type Set = (patch: Json) => void;
interface Props { node: Json; set: Set; ctx: InspectorCtx }

const HEIGHTS = [["auto", "Fit the content"], ["var(--section-height-small)", "Small"], ["var(--section-height-medium)", "Medium"], ["var(--section-height-large)", "Large"], ["90svh", "Almost full screen"], ["100svh", "Full screen"]] as const;
const SIZES = [["h1", "Extra large heading"], ["h2", "Large heading"], ["h3", "Medium heading"], ["h4", "Small heading"], ["h5", "Label"], ["h6", "Small label"], ["rte", "Body text"], ["custom", "Custom size"]] as const;
const RATIOS = [["auto", "Original shape"], ["16 / 9", "Wide (16:9)"], ["4 / 3", "Landscape (4:3)"], ["1", "Square"], ["4 / 5", "Portrait (4:5)"], ["9 / 16", "Tall (9:16)"]] as const;
export const schemeName = (id: string, i: number) => `Color set ${i + 1}` + (id === "scheme-1" ? " (main)" : "");

const styled = (n: Json, set: Set) => ({ s: (n.style ?? {}) as Json, put: (patch: Json) => set({ style: { ...n.style, ...patch } }) });

export default function Inspector({ node, set, ctx }: Props) {
  return node.type ? <SectionPanel node={node} set={set} ctx={ctx} /> : node.t ? <BlockPanel node={node} set={set} ctx={ctx} /> : <ItemPanel node={node} set={set} ctx={ctx} />;
}

/* ---------- shared groups ---------- */
function Scheme({ node, set, ctx, optional }: Props & { optional?: boolean }) {
  const ids = Object.keys(ctx.theme.schemes ?? {});
  return (
    <div className="text-sm"><span className="mb-1.5 block text-zinc-600">Colors</span>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Color set">
        {optional && <button type="button" role="radio" aria-checked={!node.scheme} title="Same as the section" onClick={() => set({ scheme: undefined })} className={"rounded-lg border px-2 text-xs " + (!node.scheme ? "border-zinc-900 ring-1 ring-zinc-900" : "border-zinc-300")}>Same</button>}
        {ids.map((id, i) => { const c = ctx.theme.schemes[id]; return (
          <button key={id} type="button" role="radio" aria-checked={(node.scheme ?? (optional ? "" : "scheme-1")) === id} title={schemeName(id, i) + (c.background === "transparent" ? ", see-through" : "")} aria-label={schemeName(id, i)} onClick={() => set({ scheme: id })}
            className={"grid size-9 place-items-center rounded-lg border text-xs font-semibold " + ((node.scheme ?? (optional ? "" : "scheme-1")) === id ? "border-zinc-900 ring-2 ring-zinc-900 ring-offset-1" : "border-zinc-300")}
            style={{ background: c.background === "transparent" ? "repeating-conic-gradient(#8d9390 0 25%, #b6bbb8 0 50%) 0 0/10px 10px" : c.background, color: c.heading ?? c.foreground }}>Aa</button>); })}
      </div></div>
  );
}
function Padding({ node, set, sides }: { node: Json; set: Set; sides?: boolean }) {
  const { s, put } = styled(node, set);
  return (
    <Group title="Spacing">
      <Slider label="Space above" value={px(s["--padding-block-start"])} onChange={v => put({ "--padding-block-start": space(v) })} />
      <Slider label="Space below" value={px(s["--padding-block-end"])} onChange={v => put({ "--padding-block-end": space(v) })} />
      {sides && <Slider label="Space at the sides" max={120} value={px(s["--padding-inline-start"])} onChange={v => put({ "--padding-inline-start": space(v), "--padding-inline-end": space(v) })} />}
    </Group>
  );
}
function Layout({ node, set }: { node: Json; set: Set }) {
  const { s, put } = styled(node, set), row = String(s["--flex-direction"] ?? "column").startsWith("row");
  return (
    <Group title="Layout">
      <Choice label="Arrange" value={row ? "row" : "column"} onChange={v => put({ "--flex-direction": v })} options={[["column", <><Rows3 />&nbsp;Stacked</>], ["row", <><Columns3 />&nbsp;Side by side</>]]} />
      {row && <Toggle label="Stack on phones" value={!!node.mobileColumn} onChange={v => set({ mobileColumn: v })} />}
      <Choice label="Across" value={s["--horizontal-alignment"]} onChange={v => put({ "--horizontal-alignment": v })}
        options={[["flex-start", <AlignLeft />, "Left"], ["center", <AlignCenter />, "Center"], ["flex-end", <AlignRight />, "Right"], ...(row ? [["space-between", "Spread", "Spread out"] as const] : [])]} />
      <Choice label="Up and down" value={s["--vertical-alignment"]} onChange={v => put({ "--vertical-alignment": v, "--vertical-alignment-mobile": v })}
        options={[["flex-start", <AlignVerticalJustifyStart />, "Top"], ["center", <AlignVerticalJustifyCenter />, "Middle"], ["flex-end", <AlignVerticalJustifyEnd />, "Bottom"]]} />
      <Slider label="Space between" max={100} value={px(s["--gap"])} onChange={v => put({ "--gap": gapOf(v) })} />
    </Group>
  );
}
function Width({ node, set }: { node: Json; set: Set }) {
  const { s } = styled(node, set), sizes: string[] = node.sizes ?? [], w = String(s["--size-style-width"] ?? "100%");
  const now = sizes.includes("width-fit-content") || w === "fit-content" ? "fit" : sizes.includes("width-custom") || !/^(100%|fill)$/.test(w) ? "custom" : "fill";
  const pick = (v: string, pct = "50%") => {
    const width = v === "fit" ? "fit-content" : v === "fill" ? "100%" : pct;
    set({ sizes: [...sizes.filter(x => !x.startsWith("width-")), v === "fit" ? "width-fit-content" : v === "fill" ? "width-fill" : "width-custom"],
      style: { ...node.style, "--size-style-width": width, ...(v === "fit" ? { "--size-style-width-mobile": "fit-content" } : s["--size-style-width-mobile"] === "fit-content" ? { "--size-style-width-mobile": "100%" } : {}) } });
  };
  return <>
    <Choice label="Width" value={now} onChange={v => pick(v)} options={[["fill", "Full"], ["fit", "Fit"], ["custom", "Custom"]]} />
    {now === "custom" && <Slider label="Width on computers" min={5} max={100} unit="%" value={parseFloat(w) || 50} onChange={v => pick("custom", `${v}%`)} />}
  </>;
}
const Corners = ({ node, set }: { node: Json; set: Set }) => { const { s, put } = styled(node, set); return <Slider label="Rounded corners" max={60} value={px(s["--border-radius"])} onChange={v => put({ "--border-radius": `${v}px` })} />; };
function Border({ node, set }: { node: Json; set: Set }) {
  const { s, put } = styled(node, set), on = !!s["--border-style"] && s["--border-style"] !== "none";
  return <><Toggle label="Border" value={on} onChange={v => put({ "--border-style": v ? "solid" : "none", ...(v && !px(s["--border-width"]) ? { "--border-width": "1px" } : {}), ...(v && !s["--border-color"] ? { "--border-color": "rgb(var(--color-foreground-rgb) / .2)" } : {}) })} />
    {on && <><Slider label="Border thickness" max={10} value={px(s["--border-width"])} onChange={v => put({ "--border-width": `${v}px` })} /><ColorRow label="Border color" value={s["--border-color"]} none="rgb(var(--color-border-rgb) / 1.0)" onChange={v => put({ "--border-color": v })} /></>}</>;
}
function Overlay({ value, onChange }: { value: Json; onChange(v: Json): void }) {
  return <>
    <ColorRow label="Shade over the picture" alpha noneLabel="None" value={value?.["--overlay-color"]} none="transparent" onChange={v => onChange({ kind: "solid", ...value, "--overlay-color": v })} />
    {value && <Toggle label="Fade the shade out" value={value.kind === "gradient"} onChange={v => onChange({ ...value, kind: v ? "gradient" : "solid", ...(v && !value["--overlay-direction"] ? { "--overlay-direction": "to top" } : {}) })} />}
  </>;
}
/** One picture or video slot: { image | video, poster }. */
function MediaSlot({ value, onChange, ctx, label = "Background" }: { value: Json; onChange(v: Json): void; ctx: InspectorCtx; label?: string }) {
  const [kind, setKind] = useState<"image" | "video">(value?.video ? "video" : "image");
  return <>
    <Choice label={label} value={kind} onChange={v => setKind(v as "image" | "video")} options={[["image", "Picture"], ["video", "Video"]]} />
    {kind === "image" ? <MediaRow label="Picture" kind="image" siteId={ctx.siteId} url={value?.image} onChange={url => { onChange(url ? { ...value, video: undefined, poster: undefined, image: url } : null); }} />
      : <><MediaRow label="Video (MP4)" kind="video" siteId={ctx.siteId} url={value?.video} onChange={url => { onChange(url ? { ...value, image: undefined, video: url } : null); }} />
        {value?.video && <MediaRow label="Picture while it loads" kind="image" siteId={ctx.siteId} url={value.poster} onChange={url => onChange({ ...value, poster: url })} />}</>}
  </>;
}
const Columns = ({ node, set }: { node: Json; set: Set }) => {
  const { s, put } = styled(node, set), count = (v: unknown, d: number) => Number(String(v ?? "").match(/repeat\((\d+)/)?.[1] ?? d);
  return <><Slider label="Columns on computers" unit="" min={1} max={8} value={count(s["--resource-list-columns"], 4)} onChange={v => put({ "--resource-list-columns": `repeat(${v || 1}, 1fr)` })} />
    <Slider label="Columns on phones" unit="" min={1} max={4} value={count(s["--resource-list-columns-mobile"], 2)} onChange={v => put({ "--resource-list-columns-mobile": `repeat(${v || 1}, 1fr)` })} /></>;
};
const CollectionSelect = ({ value, onChange, ctx }: { value: string; onChange(v: string): void; ctx: InspectorCtx }) => (
  <SelectRow label="Collection" value={value} onChange={onChange} options={[["all", "All products"], ...[...new Map([...Object.entries(ctx.theme.collections ?? {}).map(([h, c]: [string, Json]) => [h, c.title ?? h] as const), ...ctx.collections.map(c => [c.handle, c.title] as const)])].sort((a, b) => a[1].localeCompare(b[1]))]} />);

function ProductPicker({ handles, onChange, ctx }: { handles: string[]; onChange(v: string[]): void; ctx: InspectorCtx }) {
  const [q, setQ] = useState("");
  const key = (p: Product) => p.handle || p.$id, by = new Map(ctx.products.map(p => [key(p), p]));
  const hits = ctx.products.filter(p => (p.status === "active" || p.status === "unlisted") && !handles.includes(key(p)) && fullTitle(p).toLowerCase().includes(q.toLowerCase())).slice(0, 30);
  const swap = (i: number, j: number) => { const a = [...handles]; [a[i], a[j]] = [a[j], a[i]]; onChange(a); };
  return (
    <div className="space-y-2 text-sm">
      <ul className="space-y-1">{handles.map((h, i) => { const p = by.get(h); return (
        <li key={h} className="flex items-center gap-1 rounded-lg border border-zinc-200 p-1.5">{p?.imageUrl && <img src={p.imageUrl} alt="" className="size-7 rounded object-cover" />}
          <span className="min-w-0 flex-1 truncate">{p ? fullTitle(p) : <span className="text-amber-700">{h} (not found)</span>}</span>
          <IconBtn label="Move up" disabled={!i} onClick={() => swap(i, i - 1)}><ArrowUp /></IconBtn><IconBtn label="Move down" disabled={i === handles.length - 1} onClick={() => swap(i, i + 1)}><ArrowDown /></IconBtn><IconBtn label="Remove" onClick={() => onChange(handles.filter(x => x !== h))}><X /></IconBtn></li>); })}</ul>
      <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Search products to add" aria-label="Search products to add" />
      <ul className="max-h-48 overflow-y-auto">{hits.map(p => <li key={p.$id}><button type="button" onClick={() => onChange([...handles, key(p)])} className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-zinc-100"><Plus className="size-3.5 shrink-0" /><span className="truncate">{fullTitle(p)}</span></button></li>)}</ul>
    </div>
  );
}
const CodeRow = ({ label, value, onChange }: { label: string; value: string; onChange(v: string): void }) => <Row label={label}><Textarea rows={12} spellCheck={false} className="font-mono !text-xs" value={value} onChange={e => onChange(e.target.value)} /></Row>;
const Note = ({ children }: { children: React.ReactNode }) => <p className="rounded-lg bg-zinc-100 px-3 py-2 text-xs text-zinc-600">{children}</p>;

/* ---------- sections ---------- */
function SectionPanel({ node: n, set, ctx }: Props) {
  const { s, put } = styled(n, set), look = n.type !== "custom" && <Scheme node={n} set={set} ctx={ctx} />;
  const content = n.content ? { node: n.content, set: (patch: Json) => set({ content: { ...n.content, ...patch } }) } : null;
  const header = Array.isArray(n.header) ? n.header : n.header ? [n.header] : [];
  const heading = !header.length && <button type="button" className="text-sm underline" onClick={() => set({ header: [text("<h3>New heading</h3>", "h3", { "--padding-block-end": "20px" })] })}>Add a heading</button>;
  switch (n.type) {
    case "hero": return <>
      <Group title="Picture or video">
        <ListEditor<Json> items={n.media ?? []} onChange={media => set({ media })} add={() => ({ image: "", alt: "", desktop: true, mobile: true })} addLabel="Add another" name={m => `${m.video ? "Video" : "Picture"} · ${m.desktop && m.mobile ? "all screens" : m.desktop ? "computers only" : m.mobile ? "phones only" : "all screens"}`}
          render={(m, put2) => <><MediaSlot ctx={ctx} label="Show" value={m} onChange={v => put2(v ?? { image: "", video: undefined, poster: undefined })} />
            <TextRow label="Describe it" value={m.alt} onChange={alt => put2({ alt })} />
            <SelectRow label="Show on" value={m.desktop && !m.mobile ? "desktop" : m.mobile && !m.desktop ? "mobile" : "both"} options={[["both", "All screens"], ["desktop", "Computers only"], ["mobile", "Phones only"]]} onChange={v => put2({ desktop: v !== "mobile", mobile: v !== "desktop" })} /></>} />
        <Overlay value={n.overlay} onChange={overlay => set({ overlay })} />
      </Group>
      <Group title="Style"><SelectRow label="Height" value={s["--hero-min-height"] ?? "var(--section-height-medium)"} options={HEIGHTS} onChange={v => put({ "--hero-min-height": v })} />{look}<LinkRow label="Link for the whole banner" value={n.href} onChange={v => set({ href: v || null })} /></Group>
      {content && <Layout {...content} />}<Padding node={n} set={set} /></>;
    case "section": return <>
      <Group title="Style">{look}<Toggle label="Edge to edge" value={!!n.full} onChange={full => set({ full })} />
        <SelectRow label="Height" value={s["--section-min-height"] ?? "auto"} options={HEIGHTS} onChange={v => put({ "--section-min-height": v })} /></Group>
      {content && <Layout {...content} />}
      <Group title="Background"><MediaSlot ctx={ctx} label="Behind the content" value={n.bg} onChange={bg => set({ bg: bg ? { ...bg, overlay: n.bg?.overlay } : undefined })} />{n.bg && <Overlay value={n.bg.overlay} onChange={overlay => set({ bg: { ...n.bg, overlay } })} />}</Group>
      {content && <Padding {...content} />}</>;
    case "marquee": return <><Group title="Style">{look}<Choice label="Direction" value={s["--marquee-direction"] === "reverse" ? "reverse" : "normal"} onChange={v => put({ "--marquee-direction": v })} options={[["normal", "Left"], ["reverse", "Right"]]} />
      <Slider label="Space between" value={px(s["--marquee-gap"])} onChange={v => put({ "--marquee-gap": gapOf(v) })} /></Group><Padding node={n} set={set} /></>;
    case "product-list": return <><Group title="Products">
      <Choice label="Show" value={n.collection ? "collection" : "pick"} onChange={v => set(v === "pick" ? { collection: undefined } : { collection: "all", limit: n.limit ?? 8 })} options={[["pick", "Ones I pick"], ["collection", "A collection"]]} />
      {n.collection ? <><CollectionSelect ctx={ctx} value={n.collection} onChange={collection => set({ collection })} /><Slider label="How many" unit="" min={1} max={24} value={n.limit ?? 12} onChange={limit => set({ limit })} /></>
        : <ProductPicker ctx={ctx} handles={n.products ?? []} onChange={products => set({ products })} />}
      <Choice label="Layout" value={n.carousel ? "row" : "grid"} onChange={v => set({ carousel: v === "row" })} options={[["grid", "Grid"], ["row", "Scrolling row"]]} />{heading}</Group>
      <Group title="Style">{look}</Group><Padding node={n} set={set} /></>;
    case "collection-list": return <><Group title="Links">
      <ListEditor<Json> items={n.items ?? []} onChange={items => set({ items })} add={() => ({ title: "New link", href: "/collections/all", image: null, showTitle: true })} addLabel="Add a link" name={i => i.title}
        render={(i, put2) => <ItemFields node={i} set={put2} ctx={ctx} />} /></Group>
      <Group title="Style">{look}<Choice label="Shape" value={n.variant === "icons" ? "icons" : "pills"} onChange={variant => set({ variant })} options={[["pills", "Buttons"], ["icons", "Logos"]]} /><Columns node={n} set={set} />
        <Corners node={{ style: n.cardStyle }} set={p => set({ cardStyle: p.style })} /><Border node={{ style: n.cardStyle }} set={p => set({ cardStyle: p.style })} /></Group><Padding node={n} set={set} /></>;
    case "slideshow": case "layered-slideshow": return <><Group title="Slides">
      <ListEditor<Json> items={n.slides ?? []} onChange={slides => set({ slides })} name={sl => String(sl.content?.children?.find((c: Json) => c.t === "text")?.html ?? "Slide").replace(/<[^>]+>/g, "")}
        add={() => ({ bg: { image: "", alt: "" }, content: { t: "group", mobileColumn: true, style: { "--flex-direction": "column", "--gap": "12px", "--horizontal-alignment": "flex-start", "--vertical-alignment": "center" }, children: [text("<h2>New slide</h2>", "h2")] } })} addLabel="Add a slide"
        render={(sl, put2) => <MediaSlot ctx={ctx} value={sl.bg} onChange={bg => put2({ bg })} />} /><Note>Click a slide on the page to change its text.</Note></Group><Group title="Style">{look}</Group><Padding node={n} set={set} /></>;
    case "blog-posts": return <><Group title="Posts">
      <Choice label="Show" value={n.blog ? "new" : "pick"} onChange={v => set({ blog: v === "new" ? ctx.blogs[0] ?? "news" : undefined })} options={[["new", "Newest posts"], ["pick", "Ones I choose"]]} />
      {n.blog ? <><SelectRow label="Blog" value={n.blog} options={ctx.blogs.map(b => [b, b] as const)} onChange={blog => set({ blog })} /><Slider label="How many" unit="" min={1} max={12} value={n.limit ?? 3} onChange={limit => set({ limit })} /></>
        : <ListEditor<Json> items={n.posts ?? []} onChange={posts => set({ posts })} add={() => ({ title: "New post", href: "/blogs/news", image: "", meta: [] })} addLabel="Add a post" name={p => p.title} render={(p, put2) => <ItemFields node={p} set={put2} ctx={ctx} />} />}{heading}</Group>
      <Group title="Style">{look}</Group><Padding node={n} set={set} /></>;
    case "main-product": { const g = n.gallery ?? {}, gs = (p: Json) => set({ gallery: { ...g, style: { ...g.style, ...p } } }); return <><Group title="Photos">
      <Choice label="Side" value={n.mediaPosition === "right" ? "right" : "left"} onChange={mediaPosition => set({ mediaPosition })} options={[["left", "Left"], ["right", "Right"]]} />
      <Choice label="Layout" value={g.layout === "carousel" ? "carousel" : "grid"} onChange={layout => set({ gallery: { ...g, layout } })} options={[["grid", "Grid"], ["carousel", "One at a time"]]} />
      {g.layout === "carousel" ? <Toggle label="Small pictures below" value={!!g.thumbnails} onChange={thumbnails => set({ gallery: { ...g, thumbnails } })} /> : <Slider label="Columns" unit="" min={1} max={4} value={g.columns ?? 2} onChange={columns => set({ gallery: { ...g, columns } })} />}
      <Slider label="Rounded corners" max={40} value={px(g.style?.["--media-radius"])} onChange={v => gs({ "--media-radius": `${v}px` })} /><Slider label="Space between photos" max={40} value={px(g.style?.["--image-gap"])} onChange={v => gs({ "--image-gap": `${v}px` })} />
      <Note>The photos, price and description come from each product.</Note></Group><Group title="Style">{look}</Group><Padding node={n} set={set} /></>; }
    case "product-recommendations": return <><Group title="Content"><TextRow label="Heading" value={n.heading} onChange={heading => set({ heading })} /><Note>Picks products of the same type or with shared tags.</Note></Group><Group title="Style">{look}</Group></>;
    case "media-with-content": return <><Group title="Picture or video"><MediaSlot ctx={ctx} label="Show" value={n.media} onChange={media => set({ media })} /><Choice label="Side" value={n.mediaPosition === "right" ? "right" : "left"} onChange={mediaPosition => set({ mediaPosition })} options={[["left", "Left"], ["right", "Right"]]} /></Group>
      <Group title="Style">{look}</Group>{content && <Layout {...content} />}<Padding node={n} set={set} /></>;
    case "custom": return <Group title="Custom code"><Note>This section is made of its own code, carried over from Shopify or pasted in. You can move, hide, copy or replace it like any other.</Note><TextRow label="Name (only you see it)" value={n.name} onChange={name => set({ name })} /><CodeRow label="HTML" value={n.html ?? ""} onChange={html => set({ html })} /></Group>;
    default: return <Group><Note>This section has no settings here.</Note></Group>;
  }
}

/* ---------- blocks ---------- */
function TextStyle({ node: n, set, sizes }: { node: Json; set: Set; sizes: boolean }) {
  const { s, put } = styled(n, set), align = s["--text-align"];   // not set: follows the section
  return <Group title="Style">
    {sizes && <SelectRow label="Size" value={n.cls === "paragraph" ? "rte" : n.cls ?? "rte"} options={SIZES} onChange={cls => set({ cls, ...(cls === "custom" ? { style: { ...n.style, "--font-size": s["--font-size"] ?? "20px" } } : {}) })} />}
    {n.cls === "custom" && <><Slider label="Text size" min={8} max={140} value={/rem$/.test(String(s["--font-size"])) ? Math.round(parseFloat(s["--font-size"]) * 16) : px(s["--font-size"]) || 16} onChange={v => put({ "--font-size": `${v}px` })} />
      <SelectRow label="Font" value={s["--font-family"] ?? "var(--font-body--family)"} options={[["var(--font-heading--family)", "Heading font"], ["var(--font-body--family)", "Body font"], ["var(--font-accent--family)", "Accent font"]]} onChange={v => put({ "--font-family": v })} />
      <Choice label="Weight" value={Number(s["--font-weight"]) >= 600 || String(s["--font-weight"]).includes("heading") ? "700" : "400"} onChange={v => put({ "--font-weight": v })} options={[["400", "Regular"], ["700", "Bold"]]} /></>}
    <Choice label="Align" value={align} options={[["left", <AlignLeft />, "Left"], ["center", <AlignCenter />, "Center"], ["right", <AlignRight />, "Right"]]}
      onChange={v => put({ "--text-align": v, "--width": "100%", ...(v === "left" ? (s["--max-width"] === "var(--max-width--body-none)" ? { "--max-width": "var(--max-width--body-normal)" } : {}) : { "--max-width": "var(--max-width--body-none)" }) })} />
    {(!align || align === "left") && <SelectRow label="Line length" value={s["--max-width"] ?? "var(--max-width--body-normal)"} options={[["var(--max-width--body-narrow)", "Short"], ["var(--max-width--body-normal)", "Comfortable"], ["var(--max-width--body-none)", "Full width"]]} onChange={v => put({ "--max-width": v })} />}
    <ColorRow label="Color" value={s["--color"]} none="var(--color-foreground)" onChange={v => put({ "--color": v })} />
  </Group>;
}
function BlockPanel({ node: n, set, ctx }: Props) {
  const { s, put } = styled(n, set);
  switch (n.t) {
    case "text": return <><Group title="Text"><RichTextEditor compact siteId={ctx.siteId} label="Text" value={n.html ?? ""} onChange={html => set({ html })} minHeight={120} maxHeight={360} /></Group><TextStyle node={n} set={set} sizes /><Padding node={n} set={set} /></>;
    case "title": return <><Group><Note>Shows the name of the product being viewed.</Note></Group><TextStyle node={n} set={set} sizes /><Padding node={n} set={set} /></>;
    case "description": return <><Group><Note>Shows the description you write on each product.</Note></Group><Padding node={n} set={set} /></>;
    case "price": return <><Group title="Style"><Note>Shows the product’s price, and the old price when it’s on sale.</Note><ColorRow label="Color" value={s["--color"]} none="var(--color-foreground)" onChange={v => put({ "--color": v })} /></Group><Padding node={n} set={set} /></>;
    case "buy": return <Group><Note>“Add to cart” and “Buy now”, using the section’s colors.</Note></Group>;
    case "variants": return <Group><Note>Lets buyers choose an option when the product has more than one.</Note></Group>;
    case "logo": return <Group><Note>Your store’s logo. Change it under Theme → Header.</Note></Group>;
    case "button": return <Group title="Button"><TextRow label="Text" value={n.label} onChange={label => set({ label })} /><LinkRow value={n.href} onChange={href => set({ href })} />
      <Choice label="Look" value={n.variant} onChange={variant => set({ variant })} options={[["primary", "Filled"], ["secondary", "Outline"], ["link", "Text"]]} /><Width node={n} set={set} /></Group>;
    case "image": return <><Group title="Image">{n.dynamic === "featured" ? <><Note>Shows the product’s main photo. The picture below is only used when a product has none.</Note><Toggle label="Use the product’s photo" value onChange={() => set({ dynamic: undefined })} /></> : null}
      <MediaRow label="Picture" kind="image" siteId={ctx.siteId} url={n.image} onChange={(url, name) => set({ image: url, alt: n.alt || name.replace(/\.\w+$/, "").replace(/[-_]+/g, " ") })} /><TextRow label="Describe it" hint="For search engines and people using a screen reader." value={n.alt} onChange={alt => set({ alt })} /><LinkRow value={n.href} onChange={href => set({ href: href || undefined })} /></Group>
      <Group title="Style"><SelectRow label="Shape" value={String(s["--ratio"] ?? "auto") === "1.0" ? "1" : String(s["--ratio"] ?? "auto").startsWith("1.777") ? "16 / 9" : String(s["--ratio"] ?? "auto")} options={RATIOS} onChange={v => put({ "--ratio": v })} /><Width node={n} set={set} /><Corners node={n} set={set} /><Border node={n} set={set} /></Group><Padding node={n} set={set} /></>;
    case "video": return <><Group title="Video"><MediaRow label="Video (MP4)" kind="video" siteId={ctx.siteId} url={n.video} onChange={video => set({ video })} /><MediaRow label="Picture while it loads" kind="image" siteId={ctx.siteId} url={n.poster} onChange={poster => set({ poster })} /><Note>Plays by itself, without sound, on repeat.</Note></Group>
      <Group title="Style"><Width node={n} set={set} /><Corners node={n} set={set} /></Group><Padding node={n} set={set} /></>;
    case "icon": return <Group title="Small image"><MediaRow label="Picture" kind="image" siteId={ctx.siteId} url={n.src} onChange={src => set({ src })} /><Slider label="Width" min={10} max={400} value={px(s["--icon-width"])} onChange={v => put({ "--icon-width": `${v}px` })} /></Group>;
    case "jumbo": return <Group title="Big headline"><TextRow label="Text" hint="Grows to fill the width." value={n.text} onChange={v => set({ text: v })} /></Group>;
    case "compare": return <><Group title="Before & after"><MediaRow label="Before" kind="image" siteId={ctx.siteId} url={n.before} onChange={before => set({ before })} /><MediaRow label="After" kind="image" siteId={ctx.siteId} url={n.after} onChange={after => set({ after })} /></Group>
      <Group title="Style"><SelectRow label="Shape" value={String(s["--ratio"] ?? "16 / 9")} options={RATIOS.slice(1)} onChange={v => put({ "--ratio": v })} /><Corners node={n} set={set} /></Group></>;
    case "accordion": return <Group title="Questions"><ListEditor<Json> items={n.items ?? []} onChange={items => set({ items })} add={() => ({ title: "New question", open: false, children: [text("<p>Write the answer here.</p>")] })} addLabel="Add a question" name={i => i.title} render={(i, put2) => <ItemFields node={i} set={put2} ctx={ctx} />} />
      <Toggle label="Plus sign instead of an arrow" value={!!n.plus} onChange={plus => set({ plus })} /><Toggle label="Lines between" value={n.dividers !== false} onChange={dividers => set({ dividers })} /></Group>;
    case "html": return <Group title="Custom code"><CodeRow label="HTML" value={n.html ?? ""} onChange={html => set({ html })} /><CodeRow label="CSS" value={n.css ?? ""} onChange={css => set({ css })} /></Group>;
    case "group": return <><Layout node={n} set={set} /><Group title="Style"><Width node={n} set={set} /><Scheme node={n} set={set} ctx={ctx} optional /><Corners node={n} set={set} /><Border node={n} set={set} /><LinkRow value={n.href} onChange={href => set({ href: href || undefined })} /></Group>
      <Group title="Background"><MediaSlot ctx={ctx} label="Behind the content" value={n.bg} onChange={bg => set({ bg: bg ? { ...bg, overlay: n.bg?.overlay } : undefined })} />{n.bg && <Overlay value={n.bg.overlay} onChange={overlay => set({ bg: { ...n.bg, overlay } })} />}</Group><Padding node={n} set={set} sides /></>;
    default: return <Group><Note>This block has no settings here.</Note></Group>;
  }
}

/* ---------- slides, questions, links and posts ---------- */
function ItemFields({ node: n, set, ctx }: Props) {
  if (n.content) return <MediaSlot ctx={ctx} value={n.bg} onChange={bg => set({ bg })} />;
  const only = n.children?.length === 1 && n.children[0].t === "text" ? n.children[0] : null;
  if (n.children) return <><TextRow label="Question" value={n.title} onChange={title => set({ title })} />
    {only ? <div className="text-sm"><span className="mb-1 block text-zinc-600">Answer</span><RichTextEditor compact siteId={ctx.siteId} label="Answer" value={only.html ?? ""} onChange={html => set({ children: [{ ...only, html }] })} minHeight={90} maxHeight={300} /></div> : <Note>Open it on the page to change the answer.</Note>}
    <Toggle label="Open when the page loads" value={!!n.open} onChange={open => set({ open })} /></>;
  return <><TextRow label="Title" value={n.title} onChange={title => set({ title })} /><LinkRow value={n.href} onChange={href => set({ href })} /><MediaRow label="Picture" kind="image" siteId={ctx.siteId} url={n.image} onChange={url => set({ image: url || null })} /></>;
}
const ItemPanel = ({ node, set, ctx }: Props) => <><Group title={node.content ? "Slide" : node.children ? "Question" : "Link"}><ItemFields node={node} set={set} ctx={ctx} /></Group>
  {node.content && <Layout node={node.content} set={p => set({ content: { ...node.content, ...p } })} />}</>;
