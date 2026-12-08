import { useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { Copy, EyeOff, Eye, FileText, ImagePlus, Newspaper, Trash2 } from "lucide-react";
import { useSite, useStorePath } from "../../context/Site";
import { create, list, remove, update } from "../../lib/data";
import { uploadFile } from "../../lib/files";
import { redirectMoved } from "../../lib/redirects";
import { useAsync } from "../../lib/useAsync";
import { loadTheme, previewUrl } from "../../lib/themes";
import { articlePath, pagePath, slug, storeUrl, uniqueHandle } from "../../lib/urls";
import type { Article, Page } from "../../lib/types";
import RichText from "../../components/RichText";
import { Badge, Button, Card, ChipInput, ErrorBox, Input, Loading, Select, cx } from "../../components/ui";
import {
  EditorColumns, EditorHeader, EditorPage, EditorTitle, FieldBlock, Label, PreviewFrame, SaveBar, SeoCard, Section, SideCard,
  shareItems, useLeaveWarning, useToast, type PreviewMode,
} from "../../components/editor";

export type Kind = "articles" | "pages";
type Row = Article | Page;
type Draft = Partial<Article> & Partial<Page>;
export const isArticle = (r: Partial<Row>): r is Article => "blogHandle" in r;
export const pathOf = (r: Partial<Row>) => isArticle(r) ? articlePath(r as Article) : pagePath(r as Page);
/** Where each kind lives in the dashboard: /content/blog/… and /content/pages/…. */
export const contentBase = (kind: Kind) => kind === "articles" ? "/content/blog" : "/content/pages";
/** The blogs a store has, as [handle, title] pairs. */
export const blogsOf = (rows: Row[]) => [...new Map(rows.filter(isArticle).map(a => [a.blogHandle, a.blogTitle || a.blogHandle])).entries()];

interface NavState { ids?: string[]; copy?: Draft }

/** Full-page editor for a blog post or a page, like Shopify's. */
export default function ContentEditor({ kind }: { kind: Kind }) {
  const { id = "new" } = useParams();
  const { site } = useSite(); const s = site!;
  const state = (useLocation().state ?? {}) as NavState;
  const { data, loading, error, reload } = useAsync(() => list(kind, s.$id), [s.$id, kind]);
  if (error) return <ErrorBox error={error} hint="If the table is missing, re-run appwrite/setup.py." />;
  if (!data) return loading ? <Loading /> : null;
  const existing = id !== "new" ? data.find(r => r.$id === id) : undefined;
  if (id !== "new" && !existing) return <ErrorBox error={`This ${kind === "articles" ? "post" : "page"} doesn't exist anymore.`} hint={<Link className="underline" to="..">Go back</Link>} />;
  const blogs = blogsOf(data);
  const blank: Draft = kind === "articles"
    ? { title: "", handle: "", bodyHtml: "", published: true, blogHandle: blogs[0]?.[0] ?? "news", blogTitle: blogs[0]?.[1] ?? "Blog", tags: [] }
    : { title: "", handle: "", bodyHtml: "", published: true };
  const initial: Draft = existing ? { ...existing, ...(isArticle(existing) ? { tags: existing.tags ?? [] } : {}) } : state.copy ?? blank;
  return <Editor key={id + (state.copy ? ":copy" : "")} kind={kind} initial={initial} all={data} ids={state.ids ?? data.map(r => r.$id)} reload={reload} />;
}

function Editor({ kind, initial, all, ids, reload }: { kind: Kind; initial: Draft; all: Row[]; ids: string[]; reload(): Promise<void> }) {
  const { site } = useSite(); const s = site!;
  const sp = useStorePath(); const nav = useNavigate();
  const art = kind === "articles";
  const noun = art ? "post" : "page";
  const base = contentBase(kind);
  const [saved, setSaved] = useState<Draft>(initial);
  const [r, setR] = useState<Draft>(initial);
  const [handleTouched, setHandleTouched] = useState(!!initial.handle);
  const [keepOldUrl, setKeepOldUrl] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<PreviewMode | null>(null);
  const [newBlog, setNewBlog] = useState(false);
  const theme = useAsync(() => s.themeId ? loadTheme(s.themeId) : Promise.resolve(null), [s.themeId]);
  const toast = useToast();
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setR(x => ({ ...x, [k]: v }));
  const isNew = !r.$id;

  const blogs = useMemo(() => blogsOf(all), [all]);
  const authors = useMemo(() => [...new Set(all.filter(isArticle).map(a => a.author).filter(Boolean) as string[])].sort(), [all]);
  const tagOptions = useMemo(() => [...new Set(all.filter(isArticle).flatMap(a => a.tags ?? []))].sort(), [all]);
  const blogHandle = slug(r.blogHandle || "news");
  const siblings = all.filter(x => x.$id !== r.$id && (!art || (x as Article).blogHandle === blogHandle)).map(x => x.handle);
  const handle = slug(r.handle || "") || uniqueHandle(r.title || "", siblings);
  const newPath = art ? `/blogs/${blogHandle}/${handle}` : `/pages/${handle}`;
  const oldPath = saved.$id ? pathOf(saved as Row) : null;
  const moved = !!oldPath && oldPath !== newPath;
  const dirty = isNew || JSON.stringify(r) !== JSON.stringify(saved);
  const url = s.domain && oldPath ? storeUrl(s, oldPath) : null;
  const noUrlHint = isNew ? `Save the ${noun} first` : !s.domain ? "Add a URL in store settings first" : undefined;
  useLeaveWarning(dirty && (!isNew || !!r.title));

  const leave = (to: string, state?: NavState) => {
    if (dirty && (!isNew || r.title) && !confirm("Leave this page? Your unsaved changes will be lost.")) return;
    nav(to, { state });
  };
  const back = () => leave(sp(base));
  const pos = r.$id ? ids.indexOf(r.$id) : -1;
  const prevId = pos > 0 ? ids[pos - 1] : null, nextId = pos >= 0 && pos < ids.length - 1 ? ids[pos + 1] : null;

  const save = async (override?: Partial<Draft>) => {
    const d = { ...r, ...override };
    if (!d.title?.trim()) { setErr("Title is required."); return; }
    if (siblings.includes(handle)) { setErr(`${newPath} is already used.`); return; }
    setBusy(true); setErr(null);
    const visible = d.published !== false;
    const data: any = { title: d.title.trim(), handle, bodyHtml: d.bodyHtml || undefined, published: visible,
      publishedAt: d.publishedAt || (visible ? new Date().toISOString() : undefined),
      seoTitle: d.seoTitle || undefined, seoDescription: d.seoDescription || undefined };
    if (art) Object.assign(data, { blogHandle, blogTitle: d.blogTitle || undefined, author: d.author || undefined,
      summaryHtml: d.summaryHtml || undefined, imageUrl: d.imageUrl || undefined, tags: d.tags ?? [] });
    try {
      const id = d.$id ? (await update(kind, d.$id, data), d.$id) : (await create(kind, { ...data, siteId: s.$id })).$id;
      if (moved && keepOldUrl) await redirectMoved(s.$id, oldPath!, newPath);
      const next: Draft = { ...d, ...data, $id: id };
      setR(next); setSaved(next); setNewBlog(false);
      toast.show(d.$id ? `${art ? "Post" : "Page"} saved` : `${art ? "Post" : "Page"} created`);
      await reload();
      if (!d.$id) nav(sp(`${base}/${id}`), { replace: true, state: { ids: [id, ...ids] } });
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };
  const discard = () => { if (isNew) { nav(sp(base)); return; } setR(saved); setErr(null); setNewBlog(false); };
  const del = async () => {
    if (!r.$id || !confirm(`Delete "${saved.title}"? Its URL will stop working unless you add a redirect.`)) return;
    await remove(kind, r.$id); nav(sp(base));
  };
  const duplicate = () => {
    const { $id: _id, $createdAt: _c, handle: _h, externalId: _e, source: _s, publishedAt: _p, ...rest } = r as Draft & { $createdAt?: string };
    leave(sp(`${base}/new`), { ids, copy: { ...rest, handle: "", title: `Copy of ${r.title}`, published: false } });
  };

  const visibility = (
    <Section title="Visibility">
      <div className="space-y-2">
        {([[true, "Visible", "Anyone can see it on your store."], [false, "Hidden", "Only you can see it here."]] as const).map(([v, label, hint]) => (
          <label key={label} className={cx("flex cursor-pointer gap-2.5 rounded-xl border p-2.5 text-sm transition", (r.published !== false) === v ? "border-zinc-900 ring-1 ring-zinc-900" : "border-zinc-200 hover:border-zinc-300")}>
            <input type="radio" name="visibility" className="mt-0.5 accent-zinc-900" checked={(r.published !== false) === v} onChange={() => set("published", v)} />
            <span><span className="font-medium text-zinc-900">{label}</span><span className="block text-xs text-zinc-500">{hint}</span></span>
          </label>
        ))}
        <Label text="Publish date" hint={r.publishedAt ? undefined : "Set to now when you first make it visible."}>
          <Input type="datetime-local" value={r.publishedAt ? toLocalInput(r.publishedAt) : ""}
            onChange={e => set("publishedAt", e.target.value ? new Date(e.target.value).toISOString() : undefined)} />
        </Label>
      </div>
    </Section>
  );

  return (
    <EditorPage>
      {dirty && <SaveBar label={isNew ? `Unsaved ${noun}` : "Unsaved changes"} busy={busy} onDiscard={discard} onSave={() => save()} />}
      <EditorHeader crumb={art ? "Blog posts" : "Pages"} crumbIcon={art ? <Newspaper /> : <FileText />} onBack={back} noun={noun}
        url={url} unavailable={noUrlHint} viewTitle={saved.published === false ? `Hidden: shoppers can't see this ${noun} until it's Visible` : undefined}
        themeName={s.themeId ? theme.data?.name ?? null : undefined} canPreview={!isNew} onPreview={setPreview}
        share={shareItems(url, r.title ?? "", toast.copy, r.imageUrl)}
        more={[
          { label: "Duplicate", icon: <Copy />, onClick: duplicate, disabled: isNew },
          saved.published === false
            ? { label: `Show ${noun}`, icon: <Eye />, onClick: () => save({ published: true }), disabled: isNew, hint: "Makes it visible on your store" }
            : { label: `Hide ${noun}`, icon: <EyeOff />, onClick: () => save({ published: false }), disabled: isNew, hint: "Keeps it here, off your store" },
          { label: `Copy ${noun} ID`, icon: <Copy />, onClick: () => r.$id && toast.copy(r.$id, `${art ? "Post" : "Page"} ID copied`), disabled: isNew },
          { label: `Delete ${noun}`, icon: <Trash2 />, onClick: del, danger: true, disabled: isNew },
        ]}
        onPrev={prevId ? () => leave(sp(`${base}/${prevId}`), { ids }) : null} onNext={nextId ? () => leave(sp(`${base}/${nextId}`), { ids }) : null} />
      <EditorTitle badge={!isNew && <Badge tone={saved.published === false ? "gray" : "green"}>{saved.published === false ? "Hidden" : "Visible"}</Badge>}>
        {isNew ? (r.title || (art ? "Add blog post" : "Add page")) : saved.title}
      </EditorTitle>

      {err && <div className="mb-4"><ErrorBox error={err} /></div>}
      {r.source === "shopify" && <p className="mb-4 rounded-xl bg-sky-50 px-3 py-2 text-xs text-sky-900 ring-1 ring-sky-100">Imported from Shopify. Importing again overwrites these fields.</p>}

      <EditorColumns
        main={<>
          <Card>
            <div className="space-y-4">
              <Label text="Title"><Input value={r.title ?? ""} autoFocus={isNew} placeholder={art ? "e.g. Blog about your latest products or deals" : "e.g. Contact us, Sizing chart, FAQs"}
                onChange={e => setR(x => ({ ...x, title: e.target.value, handle: handleTouched ? x.handle : "" }))} /></Label>
              <FieldBlock text="Content">
                <RichText label="Content" value={r.bodyHtml ?? ""} onChange={html => set("bodyHtml", html)} placeholder={art ? "Write your post…" : "Write your page…"} minHeight={320}
                  onUploadImage={async f => (await uploadFile(s.$id, f)).url} />
              </FieldBlock>
            </div>
          </Card>
          {art && (
            <Card title="Excerpt">
              <p className="-mt-1 mb-3 text-xs text-zinc-500">Shown in blog listings and on your home page. Leave it empty to use the start of the post.</p>
              <RichText label="Excerpt" value={r.summaryHtml ?? ""} onChange={html => set("summaryHtml", html)} placeholder="A short summary…" minHeight={100} />
            </Card>
          )}
          <SeoCard siteName={s.name} url={storeUrl(s, newPath)} prefix={art ? `/blogs/${blogHandle}/` : "/pages/"} handle={handle} handleValue={r.handle ?? ""}
            onHandle={v => { setHandleTouched(true); set("handle", v); }} title={r.seoTitle ?? ""} titleFallback={r.title ?? ""} onTitle={v => set("seoTitle", v)}
            description={r.seoDescription ?? ""} bodyHtml={(art && r.summaryHtml) || r.bodyHtml || ""} onDescription={v => set("seoDescription", v)} forceOpen={moved} noun={noun}>
            {moved && <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={keepOldUrl} onChange={e => setKeepOldUrl(e.target.checked)} />
              Redirect <code>{oldPath}</code> to the new URL (keeps links and search rankings)</label>}
          </SeoCard>
        </>}
        side={<>
          <SideCard>{visibility}</SideCard>
          {art && <FeaturedImage siteId={s.$id} url={r.imageUrl ?? ""} onChange={v => set("imageUrl", v)} onError={setErr} />}
          {art && (
            <SideCard>
              <Section title="Organization">
                <div className="space-y-3">
                  <Label text="Author"><Input list="post-authors" value={r.author ?? ""} onChange={e => set("author", e.target.value)} placeholder={s.name} /></Label>
                  <datalist id="post-authors">{authors.map(a => <option key={a} value={a} />)}</datalist>
                  {newBlog || !blogs.length ? (
                    <div className="space-y-2">
                      <Label text="Blog title"><Input value={r.blogTitle ?? ""} placeholder="e.g. News" onChange={e => setR(x => ({ ...x, blogTitle: e.target.value, blogHandle: slug(e.target.value) || "news" }))} /></Label>
                      <p className="text-xs text-zinc-500">Lives at <code>/blogs/{blogHandle}</code>.{blogs.length > 0 && <> <button className="underline" onClick={() => { setNewBlog(false); setR(x => ({ ...x, blogHandle: saved.blogHandle ?? blogs[0][0], blogTitle: saved.blogTitle ?? blogs[0][1] })); }}>Pick an existing blog</button></>}</p>
                    </div>
                  ) : (
                    <Label text="Blog">
                      <Select value={blogHandle} onChange={e => {
                        if (e.target.value === "__new") { setNewBlog(true); setR(x => ({ ...x, blogTitle: "", blogHandle: "" })); return; }
                        const b = blogs.find(([h]) => h === e.target.value)!; setR(x => ({ ...x, blogHandle: b[0], blogTitle: b[1] }));
                      }}>
                        {blogs.map(([h, t]) => <option key={h} value={h}>{t}</option>)}
                        {!blogs.some(([h]) => h === blogHandle) && <option value={blogHandle}>{r.blogTitle || blogHandle}</option>}
                        <option value="__new">+ Create a new blog…</option>
                      </Select>
                    </Label>
                  )}
                  <FieldBlock text="Tags"><ChipInput className="" values={r.tags ?? []} onChange={v => set("tags", v)} options={tagOptions} placeholder="Add tags" /></FieldBlock>
                </div>
              </Section>
            </SideCard>
          )}
        </>} />

      <div className="mt-6 flex items-center gap-2 border-t border-zinc-200 pt-5">
        {!isNew && <Button className="text-red-600 hover:!border-red-200 hover:!bg-red-50" onClick={del}><Trash2 className="size-4" />Delete {noun}</Button>}
        <Button variant="primary" className="ml-auto" loading={busy} disabled={!dirty} onClick={() => save()}>Save</Button>
      </div>

      {preview && s.themeId && oldPath && <PreviewFrame mode={preview} setMode={setPreview} src={previewUrl(s.themeId, s, oldPath)} dirty={dirty} />}
      {toast.el}
    </EditorPage>
  );
}

/** An ISO date as the value a datetime-local input wants (local time, minutes). */
const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  return isNaN(+d) ? "" : new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

function FeaturedImage({ siteId, url, onChange, onError }: { siteId: string; url: string; onChange(v: string): void; onError(e: string): void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const upload = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try { onChange((await uploadFile(siteId, f)).url); } catch (e: any) { onError(e.message); } finally { setBusy(false); }
  };
  const fromUrl = () => { const u = prompt("Image URL", "https://")?.trim(); if (u && /^https?:\/\//i.test(u)) onChange(u); };
  return (
    <SideCard>
      <Section title="Image">
        <input ref={input} type="file" accept="image/*" hidden onChange={e => { upload(e.target.files?.[0]); e.target.value = ""; }} />
        {url ? (
          <div className="group relative overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50">
            <img src={url} alt="" className="aspect-video w-full object-cover" />
            <div className="absolute inset-x-0 bottom-0 flex justify-end gap-1.5 bg-gradient-to-t from-black/50 to-transparent p-2 opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
              <button onClick={() => input.current?.click()} className="rounded-lg bg-white/95 px-2 py-1 text-xs font-medium text-zinc-800 shadow hover:bg-white">{busy ? "Uploading…" : "Replace"}</button>
              <button onClick={() => onChange("")} className="grid size-7 place-items-center rounded-lg bg-white/95 text-zinc-700 shadow hover:bg-white hover:text-red-600" aria-label="Remove image"><Trash2 className="size-3.5" /></button>
            </div>
          </div>
        ) : (
          <div onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); upload(Array.from(e.dataTransfer.files).find(f => f.type.startsWith("image/"))); }}
            className="flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-zinc-300 px-3 py-6 text-center">
            <ImagePlus className="size-6 text-zinc-400" />
            <Button className="!px-3 !py-1 text-[13px]" loading={busy} onClick={() => input.current?.click()}>Add image</Button>
            <button onClick={fromUrl} className="text-xs font-medium text-sky-700 hover:underline">or add from URL</button>
          </div>
        )}
        <p className="mt-2 text-xs text-zinc-500">Shown at the top of the post and in blog listings.</p>
      </Section>
    </SideCard>
  );
}
