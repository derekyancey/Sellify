import { useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink } from "lucide-react";
import { Link } from "react-router-dom";
import RichTextEditor from "../../components/RichTextEditor";
import { SearchPreview } from "../../components/forms";
import { audit, savePage, searchDescription, searchTitle, score, type FieldName, type PageFields, type SeoPage, type Used, type Visibility } from "../../lib/seo";
import { storeUrl } from "../../lib/urls";
import type { Keyword } from "../../lib/types";
import { Badge, Button, ErrorBox, Field, Input, Modal, Select, Textarea, cx } from "../../components/ui";
import { PagePreview } from "./PagePreview";
import { PageKeywords } from "./PageKeywords";

const FIELDS: FieldName[] = ["title", "seoTitle", "seoDescription", "body", "visibility"];
type Tab = "preview" | "checks" | "keywords";

/** Edit one page: text on the left, what it looks like and how it scores on the right. */
export function PageModal({ page, used, keywords, keywordsReady, at, total, onMove, onSaved, onKeywords, onClose }: {
  page: SeoPage; used: Used; keywords: Keyword[]; keywordsReady: boolean; at: number; total: number;
  onMove(step: 1 | -1): void; onSaved(page: SeoPage): Promise<unknown>; onKeywords(): void; onClose(): void;
}) {
  const [edit, setEdit] = useState<Partial<PageFields>>({});
  const [tab, setTab] = useState<Tab>("preview");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const draft: SeoPage = { ...page, ...edit };
  const dirty = FIELDS.some(k => edit[k] !== undefined && edit[k] !== page[k]);
  const can = (f: FieldName) => page.can.includes(f);
  const set = <K extends FieldName>(k: K, v: PageFields[K]) => setEdit(e => ({ ...e, [k]: v }));
  const issues = audit({ ...draft, visibility: "visible" }, used), points = score(issues);
  const title = searchTitle(draft), desc = searchDescription(draft);
  const suffix = page.site.themeId && page.kind !== "home" ? ` – ${page.site.name}` : "";

  const leave = (go: () => void) => { if (!busy && (!dirty || confirm("Leave without saving? Your changes to this page will be lost."))) go(); };
  const save = async (then?: () => void) => {
    setBusy(true); setErr(null);
    try { if (dirty) { await savePage(page, edit); await onSaved(page); } setEdit({}); setBusy(false); then?.(); } catch (e: any) { setErr(e.message); setBusy(false); }
  };
  const base = `/stores/${page.site.$id}`;
  const more = page.kind === "home" ? page.site.themeId && { to: `${base}/channels/online-store/themes/${page.site.themeId}/edit`, label: "Edit the home page in the theme editor" }
    : page.kind === "collection" ? { to: `${base}/products/collections/${page.$id}`, label: "All collection settings" } : null;

  return (
    <Modal open full title={page.title || "Untitled"} onClose={() => leave(onClose)}
      footer={<>
        <div className="mr-auto flex items-center gap-1">
          <Button variant="ghost" className="!px-2" disabled={busy || at <= 0} aria-label="Previous page" onClick={() => leave(() => onMove(-1))}><ChevronLeft className="size-4" /></Button>
          <span className="text-xs tabular-nums text-zinc-500">{at + 1} of {total}</span>
          <Button variant="ghost" className="!px-2" disabled={busy || at >= total - 1} aria-label="Next page" onClick={() => leave(() => onMove(1))}><ChevronRight className="size-4" /></Button>
        </div>
        {at < total - 1 && page.can.length > 0 && <Button disabled={busy || !dirty} onClick={() => save(() => onMove(1))}>Save and next</Button>}
        {page.can.length > 0 && <Button variant="primary" loading={busy} disabled={!dirty} onClick={() => save()}>{dirty || busy ? "Save" : "Saved"}</Button>}
      </>}>
      {err && <ErrorBox error={err} />}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-zinc-500">
        {page.site.domain && page.visibility !== "hidden" && <a className="inline-flex items-center gap-1 underline" href={storeUrl(page.site, page.path)} target="_blank" rel="noreferrer">Open live page<ExternalLink className="size-3.5" /></a>}
        {more && <Link className="underline" to={more.to} onClick={e => { if (dirty && !confirm("Leave without saving? Your changes to this page will be lost.")) e.preventDefault(); }}>{more.label}</Link>}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="min-w-0 space-y-4">
          {!page.can.length && <p className="rounded-xl bg-zinc-100 p-4 text-sm text-zinc-700">The theme builds this page from product tags, so there is no text to edit. To change it, create a collection with the link <code>{page.path.split("/").pop()}</code> under Products → Collections.</p>}
          {can("visibility") && <Field label="Who can see it" hint={page.kind === "product" && draft.visibility === "hidden" ? "Hidden products can't be bought." : undefined}>
            <Select value={draft.visibility} onChange={e => set("visibility", e.target.value as Visibility)}>
              <option value="visible">Everyone</option>{page.kind === "product" && <option value="link">Only people with the link (not on Google)</option>}<option value="hidden">Nobody (hidden)</option></Select></Field>}
          {can("title") && <Field label="Page title" hint={page.kind === "blog" ? "The blog's name, shown above its posts." : "The heading on the page."}><Input value={draft.title} maxLength={255} onChange={e => set("title", e.target.value)} /></Field>}
          {can("seoTitle") && <Field label="Search title" hint={<span className={title.length > 60 ? "text-amber-800" : ""}>{title.length} of 60 characters{suffix && `, including "${suffix.trim()}"`}</span>}>
            <Input value={draft.seoTitle} maxLength={255} placeholder={page.kind === "home" ? "The theme's own title" : title.slice(0, title.length - suffix.length)} onChange={e => set("seoTitle", e.target.value)} /></Field>}
          {can("seoDescription") && <Field label="Search description" hint={<>{draft.seoDescription.length} of 160 characters{page.kind === "home" && ". Also used for pages that have no description or text."}</>}>
            <Textarea rows={3} maxLength={1024} value={draft.seoDescription} placeholder={page.kind === "home" ? "" : desc.slice(0, 160)} onChange={e => set("seoDescription", e.target.value)} /></Field>}
          {can("body") && <div><div className="mb-1 text-sm font-medium text-zinc-700">{page.kind === "product" || page.kind === "collection" ? "Description on the page" : "Content"}</div>
            <RichTextEditor key={page.$id} siteId={page.site.$id} label="Content" value={draft.body} onChange={html => set("body", html)} minHeight={300} /></div>}
        </div>
        <div className="min-w-0 space-y-4">
          <div role="tablist" className="flex gap-1 rounded-full bg-zinc-100 p-1 text-sm">
            {([["preview", "Preview"], ["checks", `Checks (${issues.length})`], ["keywords", "Keywords"]] as [Tab, string][]).map(([t, l]) =>
              <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cx("flex-1 rounded-full px-3 py-1.5", tab === t ? "bg-white font-medium" : "text-zinc-600")}>{l}</button>)}
          </div>
          {tab === "preview" && <>
            <div><div className="mb-1 text-xs text-zinc-500">On Google</div><SearchPreview url={storeUrl(page.site, page.path)} title={title} description={desc} /></div>
            <PagePreview page={draft} height="26rem" />
          </>}
          {tab === "checks" && (!page.can.length ? <p className="text-sm text-zinc-500">Nothing to check here.</p> : <>
            <div className="flex items-baseline gap-2"><span className="font-display text-4xl">{points}</span><span className="text-sm text-zinc-500">out of 100</span></div>
            {page.visibility !== "visible" && <p className="text-sm text-zinc-500">Google doesn't list this page while it's hidden. These are the checks for when it's shown.</p>}
            {!issues.length ? <p className="text-sm text-emerald-700">Nothing to fix.</p> : <ul className="divide-y divide-zinc-100 rounded-xl border border-zinc-200 text-sm">
              {issues.map(i => <li key={i.id} className="px-3 py-2.5"><div className="flex items-center gap-2 font-medium"><Badge tone={i.level === "error" ? "red" : i.level === "warning" ? "yellow" : "blue"}>{i.level}</Badge>{i.label}</div><p className="mt-1 text-zinc-600">{i.fix}</p></li>)}</ul>}
          </>)}
          {tab === "keywords" && <PageKeywords page={draft} keywords={keywords} setup={keywordsReady} onChanged={onKeywords} />}
        </div>
      </div>
    </Modal>
  );
}
