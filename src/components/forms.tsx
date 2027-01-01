import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Input, cx } from "./ui";

/** Tags as chips: type and press Enter or comma. Suggests tags already used in the store. */
export function TagsInput({ value, onChange, suggestions = [], label = "Tags" }: { value: string[]; onChange(tags: string[]): void; suggestions?: string[]; label?: string }) {
  const [text, setText] = useState("");
  const add = (raw: string) => {
    const next = [...value];
    for (const t of raw.split(",").map(x => x.trim()).filter(Boolean)) if (!next.some(x => x.toLowerCase() === t.toLowerCase())) next.push(t);
    if (next.length !== value.length) onChange(next);
    setText("");
  };
  const q = text.trim().toLowerCase();
  const matches = q ? suggestions.filter(t => t.toLowerCase().includes(q) && !value.includes(t)).slice(0, 6) : [];
  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-2 py-1.5 focus-within:border-zinc-900">
        {value.map(t => (
          <span key={t} className="inline-flex max-w-full items-center gap-1 rounded-full bg-zinc-100 py-0.5 pl-2.5 pr-1 text-sm">
            <span className="truncate">{t}</span>
            <button type="button" onClick={() => onChange(value.filter(x => x !== t))} className="rounded-full p-0.5 text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900" aria-label={`Remove tag ${t}`}><X className="size-3" /></button>
          </span>
        ))}
        <input value={text} aria-label={label} placeholder={value.length ? "" : "Type a tag, press Enter"} className="min-w-24 flex-1 bg-transparent px-1 py-0.5 text-sm outline-none placeholder:text-zinc-400"
          onChange={e => e.target.value.includes(",") ? add(e.target.value) : setText(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); add(text); } else if (e.key === "Backspace" && !text && value.length) onChange(value.slice(0, -1)); }}
          onBlur={() => add(text)} />
      </div>
      {matches.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1.5">{matches.map(t => (
        <button key={t} type="button" onMouseDown={e => { e.preventDefault(); add(t); }} className="rounded-full border border-zinc-200 px-2.5 py-0.5 text-xs hover:border-zinc-900">{t}</button>))}</div>}
    </div>
  );
}

/** A money amount. May be left empty while typing (NaN when required, null when optional). */
export function PriceInput({ value, onChange, currency, label, optional, placeholder }: {
  value: number | null | undefined; onChange(v: number | null): void; currency: string; label: string; optional?: boolean; placeholder?: string;
}) {
  const shown = (v: number | null | undefined) => v == null || Number.isNaN(v) ? "" : String(v);
  const read = (t: string) => t.trim() === "" ? (optional ? null : NaN) : Number(t);
  const [text, setText] = useState(shown(value));
  useEffect(() => { setText(t => Object.is(read(t), value ?? (optional ? null : NaN)) ? t : shown(value)); }, [value]);   // eslint-disable-line react-hooks/exhaustive-deps
  const symbol = (0).toLocaleString("en", { style: "currency", currency, maximumFractionDigits: 0 }).replace(/[\d\s]/g, "");
  return (
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-zinc-500">{symbol}</span>
      <Input type="number" step="0.01" min={0} inputMode="decimal" value={text} aria-label={label} placeholder={placeholder}
        style={{ paddingLeft: `${1.1 + symbol.length * 0.6}rem` }} onFocus={e => e.target.select()}
        onChange={e => { setText(e.target.value); onChange(read(e.target.value)); }} />
    </div>
  );
}

export const plainText = (html: string) => (new DOMParser().parseFromString(html.replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ").replace(/<\/?(p|div|li|h\d|br)\b[^>]*>/gi, " "), "text/html").body.textContent ?? "").replace(/\s+/g, " ").trim();

/** Roughly how the page looks as a Google result. */
export function SearchPreview({ url, title, description }: { url: string; title: string; description: string }) {
  const cut = (s: string, n: number) => s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s;
  return (
    <div className="rounded-xl bg-zinc-50 p-3">
      <div className="truncate text-xs text-zinc-600">{url.replace(/^https?:\/\//, "").replace(/\//g, " › ")}</div>
      <div className="mt-0.5 break-words text-base leading-snug text-[#1a0dab]">{cut(title || "Untitled", 70)}</div>
      <div className={cx("mt-0.5 break-words text-xs", description ? "text-zinc-600" : "text-zinc-400")}>{description ? cut(description, 160) : "Add a description to see it here."}</div>
    </div>
  );
}
