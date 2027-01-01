import { useState } from "react";
import type { Json } from "../../lib/themes";
import { schemeName, type InspectorCtx } from "./Inspector";
import { px } from "./design";
import { ColorRow, Group, LinkRow, ListEditor, MediaRow, SelectRow, Slider, TextRow, Toggle } from "./fields";

/** Google Fonts that come in regular, medium and bold, which is what the theme asks for. */
const FONTS = ["Archivo", "DM Sans", "Geist", "Geist Mono", "IBM Plex Mono", "Inter", "JetBrains Mono", "Lora", "Manrope", "Montserrat", "Nunito", "Oswald", "Outfit", "Playfair Display", "Poppins", "Raleway", "Roboto", "Space Grotesk", "Syne", "Work Sans"];
const bare = (f: unknown) => String(f ?? "").replace(/"/g, "");
interface Props { theme: Json; set(patch: Json): void; ctx: InspectorCtx }

export function StylePanel({ theme: t, set }: Props) {
  const ids = Object.keys(t.schemes ?? {}), [open, setOpen] = useState(ids[0]), c = t.schemes?.[open] ?? {};
  const color = (k: string) => (v: string) => set({ schemes: { ...t.schemes, [open]: { ...c, [k]: v } } });
  const font = (keys: string[], name: string) => {
    const fonts = { ...t.fonts }; for (const k of keys) fonts[k] = name.includes(" ") ? `"${name}"` : name;
    const used = [...new Set([fonts.body, fonts.heading, fonts.subheading, fonts.accent].filter(Boolean).map(bare))];
    set({ fonts: { ...fonts, googleFontsUrl: `https://fonts.googleapis.com/css2?${used.map(f => `family=${f.replace(/ /g, "+")}:wght@400;500;700`).join("&")}&display=swap` } });
  };
  const list = (now: string) => [...new Set([now, ...FONTS])].map(f => [f, f] as const);
  const cssVar = (name: string) => px(String(t.css ?? "").match(new RegExp(`${name}:\\s*([^;}]+)`))?.[1]);
  const setVar = (name: string, v: number) => { const css = String(t.css ?? ""), re = new RegExp(`(${name}:\\s*)[^;}]+`); set({ css: re.test(css) ? css.replace(re, `$1${v}px`) : `${css}:root{${name}:${v}px}` }); };
  return <>
    <Group title="Colors"><p className="text-xs text-zinc-500">Each section uses one of these sets. Changing a set updates every section that uses it.</p>
      <div className="flex flex-wrap gap-2">{ids.map((id, i) => <button key={id} type="button" aria-pressed={id === open} title={schemeName(id, i)} aria-label={schemeName(id, i)} onClick={() => setOpen(id)} className={"grid h-10 w-12 place-items-center rounded-lg border text-sm font-semibold " + (id === open ? "border-zinc-900 ring-2 ring-zinc-900 ring-offset-1" : "border-zinc-300")}
        style={{ background: t.schemes[id].background === "transparent" ? "repeating-conic-gradient(#8d9390 0 25%, #b6bbb8 0 50%) 0 0/10px 10px" : t.schemes[id].background, color: t.schemes[id].heading ?? t.schemes[id].foreground }}>Aa</button>)}</div>
      <div className="font-medium">{schemeName(open, ids.indexOf(open))}</div>
      <ColorRow label="Background" value={c.background} onChange={color("background")} noneLabel="See-through" none="transparent" />
      <ColorRow label="Headings" value={c.heading ?? c.foreground} onChange={color("heading")} />
      <ColorRow label="Text" value={c.foreground} onChange={color("foreground")} />
      <ColorRow label="Button" value={c.buttonBackground} onChange={v => set({ schemes: { ...t.schemes, [open]: { ...c, buttonBackground: v, buttonBorder: v } } })} />
      <ColorRow label="Button text" value={c.buttonText} onChange={color("buttonText")} />
      <ColorRow label="Outline button" value={c.secondaryButtonText} onChange={color("secondaryButtonText")} />
      <ColorRow label="Lines" value={c.border} onChange={color("border")} alpha />
    </Group>
    <Group title="Fonts">
      <SelectRow label="Headings" value={bare(t.fonts?.heading)} options={list(bare(t.fonts?.heading))} onChange={v => font(["heading", "subheading"], v)} />
      <SelectRow label="Text" value={bare(t.fonts?.body)} options={list(bare(t.fonts?.body))} onChange={v => font(["body"], v)} />
      <SelectRow label="Accent" value={bare(t.fonts?.accent)} options={list(bare(t.fonts?.accent))} onChange={v => font(["accent"], v)} />
      {([["h1", "Extra large heading", 120], ["h2", "Large heading", 96], ["h3", "Medium heading", 64], ["h4", "Small heading", 48], ["body", "Text", 24]] as const).map(([k, l, max]) =>
        <Slider key={k} label={l} min={10} max={max} value={t.type?.[k] ?? 16} onChange={v => set({ type: { ...t.type, [k]: v } })} />)}
    </Group>
    <Group title="Shapes">
      <Slider label="Filled button corners" max={60} value={cssVar("--radius-btn")} onChange={v => setVar("--radius-btn", v)} />
      <Slider label="Outline button corners" max={60} value={cssVar("--radius-btn-2")} onChange={v => setVar("--radius-btn-2", v)} />
      <Slider label="Product photo corners" max={40} value={cssVar("--card-radius")} onChange={v => setVar("--card-radius", v)} />
    </Group>
  </>;
}

const schemes = (t: Json) => Object.keys(t.schemes ?? {}).map((id, i) => [id, schemeName(id, i)] as const);
type Link = { title: string; href?: string; children?: Link[] };
function Links({ items, onChange, depth = 0 }: { items: Link[]; onChange(v: Link[]): void; depth?: number }) {
  return <ListEditor<Link> items={items} onChange={onChange} add={() => ({ title: "New link", href: "/collections/all" })} addLabel={depth ? "Add a link inside" : "Add a link"} name={l => l.title + (l.children?.length ? ` (${l.children.length})` : "")}
    render={(l, put) => <><TextRow label="Text" value={l.title} onChange={title => put({ title })} />
      {!(depth === 0 && l.children?.length) && <LinkRow value={l.href} onChange={href => put({ href })} />}
      {depth < 2 && <div><div className="mb-1 text-sm text-zinc-600">{depth ? "Links under it" : "Drop-down menu"}</div><Links depth={depth + 1} items={l.children ?? []} onChange={children => put({ children: children.length ? children : undefined, ...(!children.length && !l.href ? { href: "/collections/all" } : {}) })} /></div>}</>} />;
}
export function HeaderPanel({ theme: t, set, ctx }: Props) {
  const h = t.header ?? {}, put = (p: Json) => set({ header: { ...h, ...p } });
  const size = (name: string) => px(String(t.css ?? "").match(new RegExp(`${name}:\\s*([^;}]+)`))?.[1]);
  return <>
    <Group title="Logo"><MediaRow label="Logo" kind="image" siteId={ctx.siteId} url={t.logo} onChange={logo => set({ logo })} />
      <Slider label="Height" min={12} max={60} value={size("--logo-height") || 36} onChange={v => { const css = String(t.css ?? ""), re = /(--logo-height:\s*)[^;}]+/; set({ css: re.test(css) ? css.replace(re, `$1${v}px`) : `${css}:root{--logo-height:${v}px}` }); }} /></Group>
    <Group title="Menu"><Links items={h.menu ?? []} onChange={menu => put({ menu })} /></Group>
    <Group title="Style"><SelectRow label="Colors" value={h.scheme ?? "scheme-2"} options={schemes(t)} onChange={scheme => put({ scheme })} /><Toggle label="See-through over a banner" value={!!h.transparentOverHero} onChange={transparentOverHero => put({ transparentOverHero })} /></Group>
  </>;
}
export function FooterPanel({ theme: t, set }: Props) {
  const f = t.footer ?? {}, put = (p: Json) => set({ footer: { ...f, ...p } });
  return <>
    <Group title="Columns"><ListEditor<Json> items={f.menus ?? []} onChange={menus => put({ menus })} add={() => ({ title: "New column", links: [] })} addLabel="Add a column" name={m => m.title}
      render={(m, p) => <><TextRow label="Heading" value={m.title} onChange={title => p({ title })} /><ListEditor<Json> items={m.links ?? []} onChange={links => p({ links })} add={() => ({ title: "New link", href: "/" })} addLabel="Add a link" name={l => l.title}
        render={(l, p2) => <><TextRow label="Text" value={l.title} onChange={title => p2({ title })} /><LinkRow value={l.href} onChange={href => p2({ href })} /></>} /></>} /></Group>
    <Group title="Bottom line"><TextRow label="Copyright name" value={f.copyright} onChange={copyright => put({ copyright })} />
      <div className="text-sm text-zinc-600">Policies</div><ListEditor<Json> items={f.policies ?? []} onChange={policies => put({ policies })} add={() => ({ title: "New policy", href: "/policies/" })} addLabel="Add a policy" name={l => l.title} render={(l, p) => <><TextRow label="Text" value={l.title} onChange={title => p({ title })} /><LinkRow value={l.href} onChange={href => p({ href })} /></>} /></Group>
    <Group title="Style"><SelectRow label="Colors" value={f.scheme ?? "scheme-2"} options={schemes(t)} onChange={scheme => put({ scheme })} /><SelectRow label="Bottom line colors" value={f.utilitiesScheme ?? "scheme-1"} options={schemes(t)} onChange={utilitiesScheme => put({ utilitiesScheme })} /></Group>
  </>;
}
