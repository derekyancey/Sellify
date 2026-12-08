import { useEffect, useRef, useState } from "react";
import { ImageUp, Trash2 } from "lucide-react";
import { useSite } from "../../context/Site";
import { create, list, update } from "../../lib/data";
import { uploadFile } from "../../lib/files";
import { useAsync } from "../../lib/useAsync";
import type { Branding as BrandingRow, BrandingSlot } from "../../lib/types";
import { Button, Card, ErrorBox, Field, Input, Loading, PageHeader, Textarea, cx } from "../../components/ui";

interface SlotDef { key: BrandingSlot; label: string; where: string; spec: string; accept: string; dark?: boolean }
const SLOTS: SlotDef[] = [
  { key: "favicon", label: "Favicon", where: "Browser tabs, bookmarks and Google search results.", spec: "Square PNG, SVG or ICO, at least 512×512 px.", accept: "image/png,image/svg+xml,image/x-icon,image/vnd.microsoft.icon" },
  { key: "appleTouchIcon", label: "Home-screen icon", where: "When someone adds your store to their iPhone or iPad home screen.", spec: "Square PNG, 180×180 px or larger, no transparency.", accept: "image/png" },
  { key: "logo", label: "Logo", where: "Emails, receipts and your theme's header.", spec: "PNG, SVG or WebP. Transparent background works best.", accept: "image/png,image/svg+xml,image/webp,image/jpeg" },
  { key: "logoDark", label: "Logo for dark backgrounds", where: "Used where the logo sits on a dark colour.", spec: "Same as the logo, in a light colour.", accept: "image/png,image/svg+xml,image/webp,image/jpeg", dark: true },
  { key: "ogImage", label: "Social share image", where: "The card shown when a link is shared on Facebook, X, iMessage, Slack and so on.", spec: "1200×630 px JPG or PNG.", accept: "image/png,image/jpeg,image/webp" },
];

export default function Branding() {
  const { site } = useSite(); const s = site!;
  const { data, loading, error, reload } = useAsync(async () => (await list("branding", s.$id))[0] ?? null, [s.$id]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [text, setText] = useState({ themeColor: "", shareTitle: "", shareDescription: "" });
  useEffect(() => { setText({ themeColor: data?.themeColor ?? "", shareTitle: data?.shareTitle ?? "", shareDescription: data?.shareDescription ?? "" }); }, [data]);

  /** One row per store: create it on first save, update it after. */
  const save = async (patch: Partial<BrandingRow>) => {
    if (data) await update("branding", data.$id, patch);
    else await create("branding", { siteId: s.$id, ...patch } as any);
    await reload();
  };
  const run = async (key: string, fn: () => Promise<void>) => { setBusy(key); setErr(null); setMsg(null); try { await fn(); } catch (e: any) { setErr(e.message); } finally { setBusy(null); } };

  const color = text.themeColor.trim();
  const colorOk = !color || /^#[0-9a-f]{6}$/i.test(color);
  const dirty = text.themeColor !== (data?.themeColor ?? "") || text.shareTitle !== (data?.shareTitle ?? "") || text.shareDescription !== (data?.shareDescription ?? "");

  return (
    <>
      <PageHeader title="Branding" subtitle="Your icons, logos and share image: how this store looks in browser tabs, search results and shared links." />
      {(err || error) && <div className="mb-4"><ErrorBox error={err || error!} /></div>}
      {loading && !data ? <Loading /> : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {SLOTS.map(d => (
              <SlotCard key={d.key} def={d} url={data?.[d.key]} busy={busy === d.key}
                onUpload={f => run(d.key, async () => { const up = await uploadFile(s.$id, f); await save({ [d.key]: up.url }); setMsg(`${d.label} updated.`); })}
                onClear={() => run(d.key, async () => { await save({ [d.key]: "" } as any); })} />
            ))}
          </div>

          <Card title="Search and sharing defaults">
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Default share title" hint="Used when a page has no title of its own."><Input value={text.shareTitle} onChange={e => setText({ ...text, shareTitle: e.target.value })} placeholder={s.name} /></Field>
                <Field label="Browser theme colour" hint={colorOk ? "Tints the address bar on phones. Hex, like #111827." : <span className="text-red-600">Use a 6-digit hex colour like #111827.</span>}>
                  <div className="flex items-center gap-2">
                    <input type="color" aria-label="Pick colour" value={colorOk && color ? color : "#ffffff"} onChange={e => setText({ ...text, themeColor: e.target.value })} className="size-9 shrink-0 cursor-pointer rounded border border-zinc-300 bg-white p-0.5" />
                    <Input value={text.themeColor} onChange={e => setText({ ...text, themeColor: e.target.value })} placeholder="#111827" />
                  </div>
                </Field>
              </div>
              <Field label="Default description" hint="Shown in search results and link previews when a page has none of its own."><Textarea rows={3} value={text.shareDescription} onChange={e => setText({ ...text, shareDescription: e.target.value })} /></Field>
              <div className="flex items-center gap-3">
                <Button variant="primary" disabled={!dirty || !colorOk} loading={busy === "text"}
                  onClick={() => run("text", async () => { await save({ themeColor: color, shareTitle: text.shareTitle.trim(), shareDescription: text.shareDescription.trim() }); setMsg("Saved."); })}>Save</Button>
                {msg && <span className="text-sm text-emerald-700">{msg}</span>}
              </div>
            </div>
          </Card>

          <Card title="Preview">
            <Preview name={s.name} domain={s.domain} b={{ ...data, ...text } as BrandingRow} />
          </Card>
        </div>
      )}
    </>
  );
}

function SlotCard({ def, url, busy, onUpload, onClear }: { def: SlotDef; url?: string; busy: boolean; onUpload(f: File): void; onClear(): void }) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  return (
    <Card className="flex flex-col">
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-sm font-semibold">{def.label}</h3>
        {url && <button className="text-zinc-400 hover:text-red-600" aria-label={`Remove ${def.label}`} onClick={() => confirm(`Remove the ${def.label.toLowerCase()}?`) && onClear()}><Trash2 className="size-4" /></button>}
      </div>
      <p className="mt-1 text-xs text-zinc-500">{def.where}</p>
      <div onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={e => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) onUpload(f); }}
        className={cx("mt-3 grid min-h-32 flex-1 place-items-center rounded-lg border-2 border-dashed p-3 transition", drag ? "border-brand-500 bg-brand-50" : "border-zinc-300", def.dark && "bg-zinc-800")}>
        {url ? <img src={url} alt={def.label} className="max-h-28 max-w-full object-contain" />
          : <span className={cx("text-xs", def.dark ? "text-zinc-400" : "text-zinc-400")}>Drop an image here</span>}
      </div>
      <p className="mt-2 text-xs text-zinc-500">{def.spec}</p>
      <input ref={input} type="file" accept={def.accept} hidden onChange={e => { const f = e.target.files?.[0]; if (f) onUpload(f); e.target.value = ""; }} />
      <Button className="mt-3" loading={busy} onClick={() => input.current?.click()}><ImageUp className="size-4" />{url ? "Replace" : "Upload"}</Button>
    </Card>
  );
}

/** Rough mock-ups of the three places the branding appears. */
function Preview({ name, domain, b }: { name: string; domain?: string; b: BrandingRow }) {
  const host = domain || "yourstore.com";
  const title = b.shareTitle || name;
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div>
        <div className="mb-2 text-xs font-medium text-zinc-500">Browser tab</div>
        <div className="rounded-t-lg border border-zinc-200 bg-zinc-100 px-3 pt-2" style={b.themeColor && /^#[0-9a-f]{6}$/i.test(b.themeColor) ? { backgroundColor: b.themeColor } : undefined}>
          <div className="flex max-w-56 items-center gap-2 rounded-t-md bg-white px-3 py-2 text-xs">
            {b.favicon ? <img src={b.favicon} alt="" className="size-4 object-contain" /> : <span className="size-4 rounded-sm bg-zinc-200" />}
            <span className="truncate">{title}</span>
          </div>
        </div>
      </div>
      <div>
        <div className="mb-2 text-xs font-medium text-zinc-500">Google result</div>
        <div className="rounded-lg border border-zinc-200 p-3 text-sm">
          <div className="flex items-center gap-2 text-xs text-zinc-600">
            {b.favicon ? <img src={b.favicon} alt="" className="size-5 rounded-full border border-zinc-200 bg-white object-contain p-0.5" /> : <span className="size-5 rounded-full bg-zinc-200" />}
            <span>{name}<span className="block text-[11px] text-zinc-500">https://{host}</span></span>
          </div>
          <div className="mt-1 text-base text-blue-700">{title}</div>
          <div className="line-clamp-2 text-xs text-zinc-600">{b.shareDescription || "Your description appears here."}</div>
        </div>
      </div>
      <div>
        <div className="mb-2 text-xs font-medium text-zinc-500">Shared link</div>
        <div className="overflow-hidden rounded-lg border border-zinc-200">
          {b.ogImage ? <img src={b.ogImage} alt="" className="aspect-[1200/630] w-full object-cover" /> : <div className="grid aspect-[1200/630] place-items-center bg-zinc-100 text-xs text-zinc-400">No share image</div>}
          <div className="bg-zinc-50 p-2 text-xs"><div className="uppercase text-zinc-500">{host}</div><div className="font-medium">{title}</div></div>
        </div>
      </div>
    </div>
  );
}
