import { useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { X, Loader2, AlertTriangle, ChevronDown } from "lucide-react";
import { Link, useParams } from "react-router-dom";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export function Card({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx("rounded-2xl border border-zinc-200/80 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)]", className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 px-4 pb-1 pt-4">
          <h2 className="text-sm font-semibold text-zinc-900">{title}</h2>
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[22px] font-bold tracking-tight text-zinc-900">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-zinc-500">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap gap-2">{actions}</div>
    </div>
  );
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" | "ghost"; loading?: boolean };
const btnStyles = {
  primary: "bg-zinc-900 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_1px_2px_rgba(0,0,0,0.2)] hover:bg-zinc-800",
  secondary: "bg-white text-zinc-800 border border-zinc-200 shadow-[0_1px_1px_rgba(0,0,0,0.05)] hover:bg-zinc-50 hover:border-zinc-300",
  danger: "bg-red-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] hover:bg-red-500",
  ghost: "text-zinc-600 hover:bg-zinc-100",
};
/** Pill button classes, for links and file labels that should look like a Button. */
export const buttonClass = (variant: keyof typeof btnStyles = "secondary", className?: string) =>
  cx("inline-flex items-center justify-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50", btnStyles[variant], className);

export function Button({ variant = "secondary", loading, className, children, disabled, ...p }: BtnProps) {
  return (
    <button {...p} disabled={disabled || loading} className={buttonClass(variant, className)}>
      {loading && <Loader2 className="size-4 animate-spin" />}{children}
    </button>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1.5 block font-medium text-zinc-800">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-zinc-500">{hint}</span>}
    </label>
  );
}
const inputCls = "rounded-xl border border-zinc-300 bg-white px-3 py-[7px] text-sm outline-none transition placeholder:text-zinc-400 hover:border-zinc-400 focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900 disabled:bg-zinc-50 disabled:text-zinc-400";
// Full width unless the caller sets its own width (w-*, flex-1), so size hints aren't overridden.
const field = (className?: string) => cx(inputCls, !/(^|\s)(w-|flex-1)/.test(className ?? "") && "w-full", className);
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={field(p.className)} />;
// "select-chevrons" (index.css): a Shopify-style up/down chevron instead of the browser's arrow.
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx(field(p.className), "select-chevrons")} />;
export const Textarea = (p: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={field(p.className)} />;

const tones = {
  green: "bg-[#affebf] text-[#014b40]",
  yellow: "bg-[#ffef9d] text-[#4f4700]",
  red: "bg-[#fed1d7] text-[#8e0b21]",
  gray: "bg-zinc-200/70 text-zinc-700",
  blue: "bg-[#e0f0ff] text-[#00527c]",
};
export function Badge({ tone = "gray", children }: { tone?: keyof typeof tones; children: ReactNode }) {
  return <span className={cx("inline-flex items-center rounded-lg px-2 py-0.5 text-xs font-medium", tones[tone])}>{children}</span>;
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
      <div className="text-[13px] font-medium text-zinc-600">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-zinc-500">{sub}</div>}
    </div>
  );
}

/** A header cell with extra attributes, e.g. from useSort().th(). Plain strings / nodes work too. */
export interface HeadCell { content: ReactNode; ariaSort?: "ascending" | "descending" | "none"; align?: "right" }
const isHeadCell = (h: unknown): h is HeadCell => !!h && typeof h === "object" && "content" in (h as object) && !("$$typeof" in (h as object));

export function Table({ head, children, empty }: { head: (ReactNode | HeadCell)[]; children: ReactNode; empty?: boolean }) {
  return (
    <div className="-mx-4 overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead className="border-y border-zinc-200 bg-zinc-50 text-xs text-zinc-600">
          <tr>{head.map((h, i) => isHeadCell(h)
            ? <th key={i} aria-sort={h.ariaSort} className={cx("px-4 py-2 font-medium", h.align === "right" && "text-right")}>{h.content}</th>
            : <th key={i} className="px-4 py-2 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-zinc-100">{children}</tbody>
      </table>
      {empty && <div className="px-4 py-10 text-center text-sm text-zinc-500">Nothing here yet.</div>}
    </div>
  );
}
export const Td = ({ children, className }: { children?: ReactNode; className?: string }) => <td className={cx("px-4 py-2.5", className)}>{children}</td>;

export function Modal({ title, open, onClose, children, footer, wide, full }: { title: string; open: boolean; onClose(): void; children: ReactNode; footer?: ReactNode; wide?: boolean; full?: boolean }) {
  if (!open) return null;
  return (
    <div className={cx("fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 backdrop-blur-[2px]", full ? "p-2 sm:p-6" : "p-4 sm:pt-20")} onMouseDown={onClose}>
      <div className={cx("w-full rounded-2xl bg-white shadow-2xl ring-1 ring-black/5", full ? "max-w-6xl" : wide ? "max-w-3xl" : "max-w-lg")} onMouseDown={e => e.stopPropagation()}>
        <div className="flex items-center justify-between rounded-t-2xl border-b border-zinc-100 bg-zinc-50/70 px-4 py-3">
          <h3 className="font-semibold">{title}</h3>
          <button onClick={onClose} className="rounded-lg p-1 text-zinc-500 hover:bg-zinc-200/60" aria-label="Close"><X className="size-4" /></button>
        </div>
        <div className="space-y-3 p-4">{children}</div>
        {footer && <div className={cx("flex justify-end gap-2 rounded-b-2xl border-t border-zinc-100 px-4 py-3", full && "sticky bottom-0 bg-white")}>{footer}</div>}
      </div>
    </div>
  );
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return <div className="flex items-center gap-2 py-8 text-sm text-zinc-500"><Loader2 className="size-4 animate-spin" />{label}</div>;
}
export function ErrorBox({ error, hint }: { error: string; hint?: ReactNode }) {
  return (
    <div className="flex gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <div><div className="font-medium">{error}</div>{hint && <div className="mt-1 text-red-700">{hint}</div>}</div>
    </div>
  );
}
export function NeedsSetup({ what, children }: { what: string; children?: ReactNode }) {
  const { storeId } = useParams();
  return (
    <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-6 text-sm text-zinc-600">
      <div className="font-medium text-zinc-800">{what} isn't connected for this site yet.</div>
      <div className="mt-1">{children ?? <>Add it under <Link className="underline" to={`/stores/${storeId}/settings#connections`}>store settings</Link>.</>}</div>
    </div>
  );
}

/** A pill button that opens a small menu, like Shopify's "More actions". Items with `href` open in a new tab. */
export interface MenuItem { label: ReactNode; icon?: ReactNode; onClick?(): void; href?: string; danger?: boolean; disabled?: boolean; hint?: string }
export function Menu({ label, icon, items, align = "right", className, chevron = true, title }: {
  label?: ReactNode; icon?: ReactNode; items: (MenuItem | null | false)[]; align?: "left" | "right"; className?: string; chevron?: boolean; title?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", off); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", off); document.removeEventListener("keydown", esc); };
  }, [open]);
  const shown = items.filter(Boolean) as MenuItem[];
  const row = "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm";
  return (
    <div ref={ref} className="relative">
      <button type="button" className={buttonClass("secondary", className)} onClick={() => setOpen(o => !o)} aria-haspopup="menu" aria-expanded={open} title={title}>
        {icon}{label}{chevron && <ChevronDown className={cx("size-4 text-zinc-500 transition", open && "rotate-180")} />}
      </button>
      {open && (
        <div role="menu" className={cx("absolute top-full z-40 mt-1.5 min-w-52 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-lg ring-1 ring-black/5", align === "right" ? "right-0" : "left-0")}>
          {shown.map((it, i) => {
            const cls = cx(row, it.disabled ? "cursor-not-allowed text-zinc-400" : it.danger ? "text-red-600 hover:bg-red-50" : "text-zinc-800 hover:bg-zinc-100");
            const body = <>{it.icon && <span className="shrink-0 [&>svg]:size-4">{it.icon}</span>}<span className="flex-1">{it.label}{it.hint && <span className="block text-xs text-zinc-500">{it.hint}</span>}</span></>;
            return it.href && !it.disabled
              ? <a key={i} role="menuitem" href={it.href} target="_blank" rel="noreferrer" className={cls} onClick={() => setOpen(false)}>{body}</a>
              : <button key={i} role="menuitem" type="button" disabled={it.disabled} className={cls} onClick={() => { setOpen(false); it.onClick?.(); }}>{body}</button>;
          })}
        </div>
      )}
    </div>
  );
}

/** Values as removable chips, with suggestions from `options` while typing. Enter or comma adds. */
export function ChipInput({ values, onChange, options, placeholder, strict, className = "mt-2" }: { values: string[]; onChange(v: string[]): void; options: string[]; placeholder: string; strict?: boolean; className?: string }) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const has = (v: string) => values.some(x => x.toLowerCase() === v.toLowerCase());
  const add = (v: string) => { v = v.trim(); if (v && !has(v) && (!strict || options.includes(v))) onChange([...values, v]); setText(""); };
  const matches = options.filter(o => !has(o) && o.toLowerCase().includes(text.toLowerCase())).slice(0, 50);
  return (
    <div className={cx("relative", className)}>
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-zinc-300 bg-white p-1.5 transition hover:border-zinc-400 focus-within:border-zinc-900 focus-within:ring-1 focus-within:ring-zinc-900" onClick={() => ref.current?.focus()}>
        {values.map(v => (
          <span key={v} className="inline-flex items-center gap-1 rounded-lg bg-zinc-100 py-0.5 pr-1 pl-2 text-[13px] font-medium text-zinc-800">
            {v}<button onClick={e => { e.stopPropagation(); onChange(values.filter(x => x !== v)); }} className="rounded-full p-0.5 text-zinc-500 hover:bg-zinc-200" aria-label={`Remove ${v}`}><X className="size-3" /></button>
          </span>
        ))}
        <input ref={ref} value={text} placeholder={values.length ? "" : placeholder} className="min-w-32 flex-1 px-1 py-0.5 text-sm outline-none"
          onChange={e => { setText(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={e => {
            if ((e.key === "Enter" || e.key === ",") && text.trim()) { e.preventDefault(); add(strict ? (matches[0] ?? "") : text); }
            else if (e.key === "Backspace" && !text && values.length) onChange(values.slice(0, -1));
            else if (e.key === "Escape") setOpen(false);
          }} />
      </div>
      {open && matches.length > 0 && (
        <div className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-zinc-200 bg-white p-1 text-sm shadow-lg">
          {matches.map(o => <button key={o} onMouseDown={e => { e.preventDefault(); add(o); }} className="block w-full rounded-lg px-2.5 py-1.5 text-left hover:bg-zinc-100">{o}</button>)}
        </div>
      )}
    </div>
  );
}

