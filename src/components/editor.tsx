/**
 * The pieces of a Shopify-style full-page editor (products, blog posts, pages): the unsaved-changes bar, the header with
 * back / View as / View / Share / More actions / previous-next, labels, sidebar sections, the search listing card,
 * the theme preview and a toast.
 */
import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown, ChevronLeft, ChevronUp, Eye, Globe, Link2, Mail, Monitor, Pencil, Smartphone, X } from "lucide-react";
import { Card, Input, Menu, Textarea, buttonClass, cx, type MenuItem } from "./ui";
import { slug } from "../lib/urls";

/** Wraps the page. */
export function EditorPage({ children }: { children: ReactNode }) {
  return <div className="mx-auto max-w-[1000px] pb-10">{children}</div>;
}

/** Shopify's contextual save bar: stays at the top while there are unsaved changes. */
export function SaveBar({ label, busy, onDiscard, onSave }: { label: string; busy: boolean; onDiscard(): void; onSave(): void }) {
  return (
    <div className="sticky top-14 z-30 mb-4 flex items-center gap-3 rounded-2xl bg-zinc-900 py-2 pl-4 pr-2 text-white shadow-lg ring-1 ring-black/10 lg:top-3">
      <span className="flex items-center gap-2 text-sm font-medium"><span className="size-2 rounded-full bg-amber-400" />{label}</span>
      <div className="ml-auto flex gap-2">
        <button onClick={onDiscard} className="rounded-full px-3.5 py-1.5 text-sm font-medium text-zinc-200 ring-1 ring-white/20 hover:bg-white/10">Discard</button>
        <button onClick={onSave} disabled={busy} className="rounded-full bg-white px-4 py-1.5 text-sm font-semibold text-zinc-900 shadow hover:bg-zinc-100 disabled:opacity-60">{busy ? "Saving…" : "Save"}</button>
      </div>
    </div>
  );
}

export type PreviewMode = "desktop" | "mobile";

/**
 * Back arrow and breadcrumb, then View as / View / Share / More actions / previous-next.
 * `url` is the live page (null until saved or while the store has no URL); `unavailable` says why it's missing.
 */
export function EditorHeader({ crumb, crumbIcon, onBack, url, unavailable, viewTitle, themeName, canPreview, onPreview, share, more, onPrev, onNext, noun }: {
  crumb: string; crumbIcon: ReactNode; onBack(): void; url: string | null; unavailable?: string; viewTitle?: string;
  themeName?: string | null; canPreview: boolean; onPreview(m: PreviewMode): void; share: MenuItem[]; more: (MenuItem | null | false)[];
  onPrev: (() => void) | null; onNext: (() => void) | null; noun: string;
}) {
  const shopper: MenuItem = { label: "Shopper on your store", icon: <Globe />, href: url ?? undefined, disabled: !url, hint: unavailable };
  const step = "grid h-8 w-8 place-items-center text-zinc-700 hover:bg-zinc-50 disabled:text-zinc-300 disabled:hover:bg-transparent";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button onClick={onBack} className="grid size-8 place-items-center rounded-full border border-zinc-200 bg-white text-zinc-700 shadow-[0_1px_1px_rgba(0,0,0,0.05)] hover:bg-zinc-50" aria-label={`Back to ${crumb.toLowerCase()}`}><ChevronLeft className="size-4" /></button>
      <button onClick={onBack} className="flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-sm font-medium text-zinc-600 hover:bg-zinc-200/60 hover:text-zinc-900 [&>svg]:size-4">{crumbIcon}{crumb}</button>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <Menu label="View as" icon={<Eye className="size-4" />} chevron={false} items={themeName !== undefined ? [
          { label: "Desktop preview", icon: <Monitor />, onClick: () => onPreview("desktop"), disabled: !canPreview, hint: !canPreview ? `Save the ${noun} first` : themeName ? `${themeName} theme` : undefined },
          { label: "Mobile preview", icon: <Smartphone />, onClick: () => onPreview("mobile"), disabled: !canPreview },
          shopper,
        ] : [
          shopper,
          { label: "Theme preview", icon: <Monitor />, disabled: true, hint: "Pick a theme under Online store → Themes" },
        ]} />
        {url ? <a href={url} target="_blank" rel="noreferrer" className={buttonClass()} title={viewTitle ?? url}>View</a>
          : <button disabled className={buttonClass()} title={unavailable}>View</button>}
        <Menu label="Share" items={share} />
        <Menu label="More actions" items={more} />
        <div className="flex overflow-hidden rounded-full border border-zinc-200 bg-white shadow-[0_1px_1px_rgba(0,0,0,0.05)]">
          <button disabled={!onPrev} onClick={() => onPrev?.()} className={step} aria-label={`Previous ${noun}`} title={`Previous ${noun}`}><ChevronUp className="size-4" /></button>
          <button disabled={!onNext} onClick={() => onNext?.()} className={cx(step, "border-l border-zinc-200")} aria-label={`Next ${noun}`} title={`Next ${noun}`}><ChevronDown className="size-4" /></button>
        </div>
      </div>
    </div>
  );
}

/** The big title under the header, with its status badge. */
export function EditorTitle({ children, badge }: { children: ReactNode; badge?: ReactNode }) {
  return <div className="mb-5 mt-3 flex flex-wrap items-center gap-2.5"><h1 className="text-2xl font-bold tracking-tight text-zinc-900">{children}</h1>{badge}</div>;
}

/** Main column and a 300px sidebar. */
export function EditorColumns({ main, side }: { main: ReactNode; side: ReactNode }) {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0 space-y-4">{main}</div>
      <aside className="space-y-4 lg:sticky lg:top-20">{side}</aside>
    </div>
  );
}

/** The sidebar card: sections separated by dividers. */
export function SideCard({ children }: { children: ReactNode }) {
  return <Card className="overflow-hidden"><div className="-m-4 divide-y divide-zinc-100">{children}</div></Card>;
}

const glyph = (c: string) => <span className="grid size-4 place-items-center text-[12px] font-bold leading-none">{c}</span>;
/** Copy link, email and social sharing for a live URL. */
export function shareItems(url: string | null, title: string, copy: (text: string, msg: string) => void, image?: string): MenuItem[] {
  const u = encodeURIComponent(url ?? ""), t = encodeURIComponent(title);
  return [
    { label: "Copy link", icon: <Link2 />, onClick: () => url && copy(url, "Link copied"), disabled: !url },
    { label: "Email", icon: <Mail />, href: url ? `mailto:?subject=${t}&body=${u}` : undefined, disabled: !url },
    { label: "Post on X", icon: glyph("𝕏"), href: url ? `https://x.com/intent/post?url=${u}&text=${t}` : undefined, disabled: !url },
    { label: "Share on Facebook", icon: glyph("f"), href: url ? `https://www.facebook.com/sharer/sharer.php?u=${u}` : undefined, disabled: !url },
    { label: "Pin on Pinterest", icon: glyph("P"), disabled: !url,
      href: url ? `https://pinterest.com/pin/create/button/?url=${u}&media=${encodeURIComponent(image ?? "")}&description=${t}` : undefined },
  ];
}

/** A short confirmation at the bottom of the screen. */
export function useToast() {
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 2600); return () => clearTimeout(t); }, [toast]);
  const el = toast && <div role="status" className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white shadow-xl">{toast}</div>;
  const copy = async (text: string, msg: string) => { try { await navigator.clipboard.writeText(text); setToast(msg); } catch { prompt("Copy this:", text); } };
  return { show: setToast, el, copy };
}

/** The browser's "leave site?" prompt while there are unsaved changes. */
export function useLeaveWarning(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    addEventListener("beforeunload", warn); return () => removeEventListener("beforeunload", warn);
  }, [on]);
}

export function Label({ text, hint, children }: { text: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1.5 block font-medium text-zinc-800">{text}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-zinc-500">{hint}</span>}
    </label>
  );
}

/** A heading over something that isn't a single input (a <label> would forward clicks to its first button). */
export function FieldBlock({ text, hint, children }: { text: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="text-sm">
      <div className="mb-1.5 font-medium text-zinc-800">{text}</div>
      {children}
      {hint && <span className="mt-1 block text-xs text-zinc-500">{hint}</span>}
    </div>
  );
}

export function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return <section className="p-4"><div className="mb-2.5 flex items-center justify-between"><h3 className="text-sm font-semibold text-zinc-900">{title}</h3>{action}</div>{children}</section>;
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange(v: boolean): void; label: string }) {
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

export const plainText = (html: string) => html.replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

/** A Google-style result preview, with the page title, meta description and URL handle behind the pencil. */
export function SeoCard({ siteName, url, prefix, handle, handleValue, onHandle, title, titleFallback, onTitle, description, bodyHtml, onDescription, forceOpen, noun, children }: {
  siteName: string; url: string; prefix: string; handle: string; handleValue: string; onHandle(v: string): void;
  title: string; titleFallback: string; onTitle(v: string): void; description: string; bodyHtml: string; onDescription(v: string): void;
  forceOpen: boolean; noun: string; children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const shown = open || forceOpen;
  const plain = plainText(bodyHtml).slice(0, 160);
  return (
    <Card title="Search engine listing" actions={!shown && <button onClick={() => setOpen(true)} className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100" aria-label="Edit search engine listing"><Pencil className="size-4" /></button>}>
      <div className="rounded-xl bg-zinc-50 p-3">
        <div className="truncate text-xs text-zinc-600">{siteName} · <span className="text-zinc-500">{url}</span></div>
        <div className="mt-0.5 truncate text-[17px] leading-snug text-[#1a0dab]">{title || titleFallback || `${noun[0].toUpperCase()}${noun.slice(1)} title`}</div>
        <div className="mt-0.5 line-clamp-2 text-[13px] text-zinc-600">{description || plain || `Add a description to see how this ${noun} might appear in search results.`}</div>
      </div>
      {shown && (
        <div className="mt-4 space-y-3">
          <Label text="Page title" hint={`${(title || titleFallback).length} of 70 characters used`}><Input value={title} onChange={e => onTitle(e.target.value)} placeholder={titleFallback} /></Label>
          <Label text="Meta description" hint={`${description.length} of 160 characters used`}><Textarea rows={3} value={description} onChange={e => onDescription(e.target.value)} placeholder={plain} /></Label>
          <Label text="URL handle" hint="The same path as on Shopify.">
            <div className="flex items-center overflow-hidden rounded-xl border border-zinc-300 bg-white focus-within:border-zinc-900 focus-within:ring-1 focus-within:ring-zinc-900">
              <span className="max-w-[55%] truncate border-r border-zinc-200 bg-zinc-50 px-3 py-[7px] font-mono text-xs text-zinc-500">{prefix}</span>
              <input className="min-w-0 flex-1 px-3 py-[7px] font-mono text-sm outline-none" value={handleValue} placeholder={handle}
                onChange={e => onHandle(e.target.value)} onBlur={() => handleValue && onHandle(slug(handleValue))} />
            </div>
          </Label>
          {children}
        </div>
      )}
    </Card>
  );
}

/** The store's theme in a desktop or phone-sized frame. */
export function PreviewFrame({ mode, setMode, src, dirty }: { mode: PreviewMode; setMode(m: PreviewMode | null): void; src: string; dirty: boolean }) {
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
        <iframe title="Store preview" src={src} className={cx("h-full rounded-2xl bg-white shadow-2xl transition-all", mode === "mobile" ? "w-[390px] max-w-full" : "w-full max-w-6xl")} />
      </div>
    </div>
  );
}
