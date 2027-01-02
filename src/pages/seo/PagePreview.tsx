import { useEffect, useRef, useState } from "react";
import { Monitor, Smartphone } from "lucide-react";
import { previewUrl } from "../../lib/themes";
import { draftRow, type SeoPage } from "../../lib/seo";
import { cx } from "../../components/ui";

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

/** The page as visitors would see it, with unsaved changes. Hidden pages show too. Stores without a Yancey theme get the plain text. */
export function PagePreview({ page, height }: { page: SeoPage; height: string }) {
  const [phone, setPhone] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const scroll = useRef(0);
  const themed = !!page.site.themeId;
  const draft = JSON.stringify([page.title, page.body]);
  const put = () => { (window as any).__pageDraft = { path: page.path, kind: page.kind, row: draftRow(page) }; };
  put();   // the theme engine reads this from inside the frame (see draftFor in engine.js)
  useEffect(() => { put(); return () => { delete (window as any).__pageDraft; }; }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const first = useRef(draft);
  useEffect(() => {
    if (!themed || draft === first.current) return;
    const t = setTimeout(() => {
      first.current = draft;
      const w = frame.current?.contentWindow;
      try { scroll.current = w?.scrollY ?? 0; w?.location.reload(); } catch { /* the preview was sent to another site */ }
    }, 900);
    return () => clearTimeout(t);
  }, [draft, themed]);
  // The engine draws after loading, so go back to where the reader was once the page is tall enough.
  const restore = () => { let n = 0; const y = scroll.current; if (!y) return; const go = () => { const w = frame.current?.contentWindow; try { w?.scrollTo(0, y); if (w && Math.abs(w.scrollY - y) > 2 && ++n < 20) setTimeout(go, 100); } catch { /* gone */ } }; go(); };

  const size = cx("block rounded-lg bg-white", phone ? "mx-auto w-[375px] max-w-full" : "w-full");
  return (
    <div className="overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100">
      <div className="flex items-center gap-1 border-b border-zinc-200 bg-white px-2 py-1.5 text-xs text-zinc-500">
        <span className="mr-auto truncate px-1 font-mono">{page.path}</span>
        {([[false, Monitor, "Computer"], [true, Smartphone, "Phone"]] as const).map(([v, Icon, label]) => (
          <button key={label} type="button" aria-label={`${label} size`} aria-pressed={phone === v} onClick={() => setPhone(v)} className={cx("rounded p-1.5", phone === v ? "bg-zinc-200 text-zinc-900" : "hover:bg-zinc-100")}><Icon className="size-4" /></button>))}
      </div>
      {themed
        ? <iframe ref={frame} key={page.$id} title={`Preview of ${page.title}`} src={`${previewUrl(page.site.themeId!, page.site, page.path)}&draft=1`} onLoad={restore} className={size} style={{ height }} />
        : <iframe key={page.$id} title={`Preview of ${page.title}`} sandbox="" className={size} style={{ height }}
            srcDoc={`<!doctype html><style>body{font:16px/1.65 system-ui,sans-serif;max-width:680px;margin:0 auto;padding:24px;color:#151418}img,video{max-width:100%;height:auto}</style><h1>${esc(page.title)}</h1>${page.body || "<p style='color:#8d9390'>This page has no text here.</p>"}`} />}
    </div>
  );
}
