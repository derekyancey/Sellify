import { useEffect, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Film, ImageOff, Plus, Trash2 } from "lucide-react";
import { MediaPicker, type MediaKind } from "../../components/MediaPicker";
import { Button, Input, Select, cx } from "../../components/ui";

/** Small form controls shared by the theme editor's panels. */
export const Group = ({ title, children }: { title?: string; children: ReactNode }) => (
  <section className="space-y-3 border-b border-zinc-200 px-4 py-4 last:border-0">{title && <h3 className="text-sm font-semibold">{title}</h3>}{children}</section>);
export const Row = ({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) => (
  <label className="block text-sm"><span className="mb-1 block text-zinc-600">{label}</span>{children}{hint && <span className="mt-1 block text-xs text-zinc-500">{hint}</span>}</label>);

export const TextRow = ({ label, value, onChange, hint, placeholder }: { label: string; value: unknown; onChange(v: string): void; hint?: ReactNode; placeholder?: string }) => (
  <Row label={label} hint={hint}><Input value={String(value ?? "")} placeholder={placeholder} onChange={e => onChange(e.target.value)} /></Row>);

export const Toggle = ({ label, value, onChange }: { label: string; value: boolean; onChange(v: boolean): void }) => (
  <label className="flex items-center justify-between gap-3 text-sm"><span className="text-zinc-600">{label}</span><input type="checkbox" role="switch" className="size-4" checked={value} onChange={e => onChange(e.target.checked)} /></label>);

export function Slider({ label, value, onChange, min = 0, max = 160, step = 1, unit = "px" }: { label: string; value: number; onChange(v: number): void; min?: number; max?: number; step?: number; unit?: string }) {
  return (
    <div className="text-sm">
      <div className="flex items-center justify-between text-zinc-600"><span>{label}</span>
        <span className="flex items-center gap-1 text-xs"><input type="number" aria-label={`${label} (${unit})`} value={value} min={min} step={step} onChange={e => onChange(Math.max(min, Number(e.target.value) || 0))} className="w-14 rounded-md border border-zinc-200 px-1.5 py-0.5 text-right" />{unit}</span></div>
      <input type="range" aria-label={label} className="w-full accent-zinc-900" min={min} max={Math.max(max, value)} step={step} value={value} onChange={e => onChange(Number(e.target.value))} />
    </div>
  );
}

export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T | undefined; options: readonly (readonly [T, ReactNode, string?])[]; onChange(v: T): void }) {
  return (
    <div className="text-sm"><span className="mb-1 block text-zinc-600">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex rounded-xl bg-zinc-100 p-0.5">
        {options.map(([v, l, title]) => <button key={v} type="button" role="radio" aria-checked={value === v} aria-label={title} title={title} onClick={() => onChange(v)}
          className={cx("flex min-w-0 flex-1 items-center justify-center rounded-[10px] px-1.5 py-1.5 text-xs [&_svg]:size-4", value === v ? "bg-white font-medium shadow-sm" : "text-zinc-600 hover:text-zinc-900")}>{l}</button>)}
      </div></div>
  );
}
export const SelectRow = ({ label, value, options, onChange, hint }: { label: string; value: string; options: readonly (readonly [string, string])[]; onChange(v: string): void; hint?: ReactNode }) => (
  <Row label={label} hint={hint}><Select value={value} onChange={e => onChange(e.target.value)}>
    {!options.some(([v]) => v === value) && <option value={value}>Custom ({value || "not set"})</option>}
    {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Row>);

/** #rgb, #rrggbb(aa) and rgb()/rgba() -> hex + opacity. Anything else (a theme variable) is null. */
export function readColor(v: unknown): { hex: string; alpha: number } | null {
  const s = String(v ?? "").trim(), h = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i)?.[1];
  if (h) { const f = h.length === 3 ? h.replace(/./g, "$&$&") : h; return { hex: "#" + f.slice(0, 6).toLowerCase(), alpha: f.length === 8 ? parseInt(f.slice(6), 16) / 255 : 1 }; }
  const m = s.match(/^rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/);
  return m ? { hex: "#" + [1, 2, 3].map(i => Number(m[i]).toString(16).padStart(2, "0")).join(""), alpha: m[4] ? Number(m[4]) / (m[5] ? 100 : 1) : 1 } : null;
}
export const writeColor = (hex: string, alpha = 1) => alpha >= 1 ? hex : hex + Math.round(alpha * 255).toString(16).padStart(2, "0");

export function ColorRow({ label, value, onChange, none, noneLabel = "Theme color", alpha }: { label: string; value: unknown; onChange(v: string): void; none?: string; noneLabel?: string; alpha?: boolean }) {
  const c = readColor(value), [draft, setDraft] = useState(c?.hex ?? "");
  useEffect(() => setDraft(readColor(value)?.hex ?? ""), [value]);
  const clear = value === "transparent";
  return (
    <div className="text-sm">
      <div className="flex items-center gap-2"><span className="flex-1 text-zinc-600">{label}</span>
        {none !== undefined && c && <button type="button" className="text-xs text-zinc-500 underline" onClick={() => onChange(none)}>Reset</button>}
        <input type="color" aria-label={label} value={c?.hex ?? "#808080"} onChange={e => onChange(writeColor(e.target.value, alpha ? c?.alpha ?? 1 : 1))} className={cx("size-8 shrink-0 cursor-pointer rounded-lg border border-zinc-300 bg-white p-0.5", !c && "opacity-40")} />
        <Input value={draft} placeholder={clear ? "None" : noneLabel} aria-label={`${label} code`} className="w-28 !py-1.5 !text-xs" onChange={e => { setDraft(e.target.value); const h = readColor(e.target.value); if (h) onChange(writeColor(h.hex, alpha ? c?.alpha ?? 1 : 1)); }} />
      </div>
      {alpha && c && <input type="range" aria-label={`${label} strength`} min={0} max={100} value={Math.round(c.alpha * 100)} onChange={e => onChange(writeColor(c.hex, Number(e.target.value) / 100))} className="mt-1 w-full accent-zinc-900" />}
    </div>
  );
}

export function MediaRow({ label, url, kind, siteId, onChange }: { label: string; url?: string | null; kind: MediaKind; siteId: string; onChange(url: string, name: string): void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="text-sm"><span className="mb-1 block text-zinc-600">{label}</span>
      <div className="flex items-center gap-2 rounded-xl border border-zinc-200 p-2">
        <span className="grid h-14 w-20 shrink-0 place-items-center overflow-hidden rounded-lg bg-zinc-700 text-zinc-300">
          {!url ? <ImageOff className="size-5" /> : kind === "video" ? <Film className="size-5" /> : <img src={url} alt="" className="max-h-full max-w-full object-contain" />}</span>
        <div className="flex flex-1 flex-wrap gap-1"><Button type="button" className="!px-3 !py-1.5 !text-xs" onClick={() => setOpen(true)}>{url ? "Replace" : "Choose"}</Button>
          {url && <Button type="button" variant="ghost" className="!px-3 !py-1.5 !text-xs" onClick={() => onChange("", "")}>Remove</Button>}</div>
      </div>
      {open && <MediaPicker siteId={siteId} kind={kind} onClose={() => setOpen(false)} onPick={(u, n) => { setOpen(false); onChange(u, n); }} />}
    </div>
  );
}

/** A link, with the store's own pages suggested as you type. The list itself is rendered once by the editor. */
export const LINKS_ID = "store-links";
export const LinkRow = ({ label = "Link", value, onChange }: { label?: string; value: unknown; onChange(v: string): void }) => (
  <Row label={label}><Input list={LINKS_ID} value={String(value ?? "")} placeholder="/collections/all or https://…" onChange={e => onChange(e.target.value)} /></Row>);

/** An ordered list of things: move, remove, add. */
export function ListEditor<T>({ items, onChange, render, add, addLabel, name }: { items: T[]; onChange(v: T[]): void; render(item: T, set: (patch: Partial<T>) => void, i: number): ReactNode; add(): T; addLabel: string; name(item: T): string }) {
  const swap = (i: number, j: number) => { const a = [...items]; [a[i], a[j]] = [a[j], a[i]]; onChange(a); };
  return (
    <div className="space-y-2">
      {items.map((it, i) => (
        <details key={i} className="rounded-xl border border-zinc-200">
          <summary className="flex cursor-pointer items-center gap-1 px-3 py-2 text-sm"><span className="min-w-0 flex-1 truncate">{name(it) || "Untitled"}</span>
            <IconBtn label="Move up" disabled={!i} onClick={() => swap(i, i - 1)}><ArrowUp /></IconBtn><IconBtn label="Move down" disabled={i === items.length - 1} onClick={() => swap(i, i + 1)}><ArrowDown /></IconBtn>
            <IconBtn label="Remove" onClick={() => onChange(items.filter((_, j) => j !== i))}><Trash2 /></IconBtn></summary>
          <div className="space-y-3 border-t border-zinc-200 p-3">{render(it, patch => onChange(items.map((x, j) => j === i ? { ...x, ...patch } : x)), i)}</div>
        </details>
      ))}
      <Button type="button" className="w-full !py-1.5" onClick={() => onChange([...items, add()])}><Plus className="size-4" />{addLabel}</Button>
    </div>
  );
}
export const IconBtn = ({ label, children, onClick, disabled, on }: { label: string; children: ReactNode; onClick(): void; disabled?: boolean; on?: boolean }) => (
  <button type="button" title={label} aria-label={label} aria-pressed={on} disabled={disabled} onClick={e => { e.preventDefault(); e.stopPropagation(); onClick(); }}
    className={cx("grid size-7 shrink-0 place-items-center rounded-md disabled:opacity-30 [&_svg]:size-4", on ? "bg-zinc-900 text-white" : "text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900")}>{children}</button>);
