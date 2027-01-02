import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Eye, EyeOff, Pencil, Search } from "lucide-react";
import { useSite } from "../../context/Site";
import { useAsync } from "../../lib/useAsync";
import { BulkBar, plural, useBulkRun, useSelection } from "../../lib/bulk";
import { syncCollections } from "../../lib/collections";
import { audit, issueLabel, KINDS, loadPages, restoreVisibility, savePage, score, searchDescription, searchTitle, usedTexts, type PageKind, type SeoPage, type Visibility } from "../../lib/seo";
import { loadKeywords } from "../../lib/keywords";
import { storeUrl } from "../../lib/urls";
import { Badge, Button, Card, ErrorBox, Input, Loading, Modal, Select, Stat, Table, Td, cx } from "../../components/ui";
import { downloadCsv } from "../Orders";
import { PageModal } from "./PageModal";
import { PagePreview } from "./PagePreview";

const STEP = 50;
const VIS: Record<Visibility, { label: string; tone: "green" | "yellow" | "gray" }> = {
  visible: { label: "Visible", tone: "green" }, link: { label: "Link only", tone: "yellow" }, hidden: { label: "Hidden", tone: "gray" } };

/** Every page of the store (or of all stores): see it, rename it, hide it, edit it. */
export default function PageEditor() {
  const { site, sites } = useSite(); const s = site!;
  const [everywhere, setEverywhere] = useState(false);
  const scope = useMemo(() => everywhere ? sites : [s], [everywhere, sites, s]);
  const { data, error, reload } = useAsync(() => loadPages(scope), [scope]);
  const kw = useAsync(() => loadKeywords(everywhere ? undefined : s.$id), [s.$id, everywhere]);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<PageKind | "all">("all");
  const [vis, setVis] = useState<Visibility | "all">("all");
  const [problem, setProblem] = useState("all");
  const [limit, setLimit] = useState(STEP);
  const [open, setOpen] = useState<{ ids: string[]; at: number } | null>(null);
  const [look, setLook] = useState<SeoPage | null>(null);
  const [working, setWorking] = useState<string | null>(null);

  const pages = useMemo(() => data ?? [], [data]);
  const used = useMemo(() => usedTexts(pages), [pages]);
  const checked = useMemo(() => new Map(pages.map(p => [p.$id, audit(p, used)])), [pages, used]);
  const problems = useMemo(() => {
    const m = new Map<string, number>();
    for (const list of checked.values()) for (const i of list) m.set(i.id, (m.get(i.id) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [checked]);
  const find = q.trim().toLowerCase();
  const matching = pages.filter(p => (kind === "all" || p.kind === kind) && (vis === "all" || p.visibility === vis)
    && (problem === "all" || checked.get(p.$id)!.some(i => i.id === problem))
    && (!find || [p.title, p.seoTitle, p.path].some(t => t.toLowerCase().includes(find))));
  const shown = matching.slice(0, limit);
  useEffect(() => setLimit(STEP), [q, kind, vis, problem, everywhere]);

  const hideable = useMemo(() => pages.filter(p => p.can.includes("visibility")), [pages]);
  const sel = useSelection(hideable, matching.filter(p => p.can.includes("visibility")), shown.filter(p => p.can.includes("visibility")));
  // Smart collections can depend on a product's status, so they are recalculated after products change.
  const touched = useRef(new Set<string>());
  const sync = async () => { const ids = [...touched.current]; touched.current.clear(); for (const id of ids) await syncCollections(id).catch(e => { throw new Error(`Collections weren't refreshed: ${e.message}`); }); };
  const bulk = useBulkRun<SeoPage>("page", sel, reload, sync);
  const note = (p: SeoPage) => { if (p.kind === "product") touched.current.add(p.site.$id); };
  const show = (on: boolean) => bulk.run(sel.selected.filter(p => on ? p.visibility !== "visible" : p.visibility !== "hidden"),
    async p => { note(p); await savePage(p, { visibility: on ? "visible" : "hidden" }); }, on ? "Showing" : "Hid", async p => { note(p); await restoreVisibility(p); });

  /** One quick change from the list, with Undo. */
  const quick = async (p: SeoPage, change: () => Promise<unknown>, done: string, undo: () => Promise<unknown>) => {
    setWorking(p.$id); bulk.setResult(null);
    const go = async (fn: () => Promise<unknown>) => { note(p); await fn(); await sync(); await reload(); };
    try {
      await go(change);
      bulk.setResult({ text: done, undo: () => { go(undo).then(() => bulk.setResult({ text: "Undone." }), e => bulk.setResult({ text: "", error: e.message })); } });
    } catch (e: any) { bulk.setResult({ text: "", error: e.message }); } finally { setWorking(null); }
  };
  const toggle = (p: SeoPage) => { const on = p.visibility !== "visible"; return quick(p, () => savePage(p, { visibility: on ? "visible" : "hidden" }), `${p.title} is now ${on ? "visible" : "hidden"}.`, () => restoreVisibility(p)); };
  const rename = (p: SeoPage, value: string) => { const f = p.can.includes("seoTitle") ? "seoTitle" : "title";
    return quick(p, () => savePage(p, { [f]: value }), `Title saved for ${p.title}.`, () => savePage({ ...p, [f]: value }, { [f]: p[f] })); };

  const scored = pages.filter(p => p.visibility === "visible" && p.can.length);
  const average = scored.length ? Math.round(scored.reduce((t, p) => t + score(checked.get(p.$id)!), 0) / scored.length) : 0;
  const current = open && pages.find(p => p.$id === open.ids[open.at]);

  if (error && !data) return <ErrorBox error={error} />;
  if (!data) return <Loading label="Loading your pages…" />;
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat lead label="Average page score" value={average} sub="Out of 100, for visible pages" />
        <Stat label="Pages with something to fix" value={scored.filter(p => checked.get(p.$id)!.length).length} sub={`Of ${plural(scored.length, "visible page")}`} />
        <Stat label="Hidden pages" value={pages.filter(p => p.visibility !== "visible").length} sub="Hidden, or open by link only" />
      </div>
      <Card title="Pages" actions={<Button disabled={!matching.length} onClick={() => downloadCsv("pages-seo.csv", matching.map(p => ({ store: p.site.name, url: storeUrl(p.site, p.path), type: KINDS[p.kind], visibility: VIS[p.visibility].label, title: p.title,
        searchTitle: searchTitle(p), description: p.seoDescription, score: p.visibility === "visible" && p.can.length ? score(checked.get(p.$id)!) : "", issues: checked.get(p.$id)!.map(i => i.label).join(" | ") })))}><Download className="size-4" />Export CSV</Button>}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="relative w-64 max-w-full"><Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-zinc-400" /><Input className="w-full pl-9" aria-label="Search pages" placeholder="Search by title or link" value={q} onChange={e => setQ(e.target.value)} /></div>
          {sites.length > 1 && <Select className="w-44" aria-label="Store" value={everywhere ? "all" : "one"} onChange={e => setEverywhere(e.target.value === "all")}><option value="one">{s.name}</option><option value="all">All my websites</option></Select>}
          <Select className="w-40" aria-label="Type" value={kind} onChange={e => setKind(e.target.value as PageKind)}><option value="all">All types</option>{(Object.keys(KINDS) as PageKind[]).filter(k => pages.some(p => p.kind === k)).map(k => <option key={k} value={k}>{KINDS[k]}</option>)}</Select>
          <Select className="w-40" aria-label="Visibility" value={vis} onChange={e => setVis(e.target.value as Visibility)}><option value="all">Shown or hidden</option>{(Object.keys(VIS) as Visibility[]).map(v => <option key={v} value={v}>{VIS[v].label}</option>)}</Select>
          <Select className="w-64" aria-label="Something to fix" value={problem} onChange={e => setProblem(e.target.value)}><option value="all">Anything to fix</option>
            {problem !== "all" && !problems.some(([id]) => id === problem) && <option value={problem}>{issueLabel(problem)} (0)</option>}{problems.map(([id, n]) => <option key={id} value={id}>{issueLabel(id)} ({n})</option>)}</Select>
        </div>
        {error && <div className="mb-3"><ErrorBox error={error} /></div>}
        <BulkBar sel={sel} bulk={bulk} disabled={!!working}>
          <Button disabled={bulk.busy} onClick={() => show(true)}><Eye className="size-4" />Show</Button>
          <Button disabled={bulk.busy} onClick={() => show(false)}><EyeOff className="size-4" />Hide</Button>
        </BulkBar>
        <Table empty={!shown.length} head={[sel.headBox, "Page", "Title on Google", "Score", "Visibility", ""]}>
          {shown.map(p => {
            const issues = checked.get(p.$id)!, count = kw.data?.rows.filter(k => k.siteId === p.site.$id && k.path === p.path).length ?? 0;
            return (
              <tr key={p.$id} className={cx("align-top", sel.rowClass(p.$id))}>
                {p.can.includes("visibility") ? sel.cell(p, p.title) : <td />}
                <Td className="min-w-48 max-w-60">
                  <button className="block max-w-full truncate text-left font-medium hover:underline" onClick={() => setOpen({ ids: matching.map(x => x.$id), at: matching.indexOf(p) })}>{p.title || "Untitled"}</button>
                  <div className="truncate font-mono text-xs text-zinc-500">{p.path}</div>
                  <div className="mt-0.5 text-xs text-zinc-500">{everywhere && `${p.site.name} · `}{KINDS[p.kind]}{count > 0 && ` · ${plural(count, "keyword")}`}</div>
                </Td>
                <Td className="min-w-72"><TitleCell key={searchTitle(p)} page={p} busy={working === p.$id} onSave={v => rename(p, v)} />
                  {p.kind !== "blog" && p.can.length > 0 && <div className={cx("mt-1 line-clamp-2 px-2 text-xs", p.seoDescription ? "text-zinc-600" : "text-amber-800")}>{p.seoDescription || (searchDescription(p) ? `No description. Google picks from: ${searchDescription(p).slice(0, 110)}` : "No description")}</div>}</Td>
                <Td>{p.visibility === "visible" && p.can.length ? <div title={issues.map(i => i.label).join("\n")}><Badge tone={score(issues) >= 80 ? "green" : score(issues) >= 50 ? "yellow" : "red"}>{score(issues)}</Badge>{issues.length > 0 && <div className="mt-1 whitespace-nowrap text-xs text-zinc-500">{issues.length} to fix</div>}</div> : "–"}</Td>
                <Td><Badge tone={VIS[p.visibility].tone}>{VIS[p.visibility].label}</Badge></Td>
                <Td><div className="flex justify-end gap-1">
                  <Button variant="ghost" className="!px-3" onClick={() => setLook(p)}>Preview</Button>
                  {p.can.includes("visibility") && <Button variant="ghost" className="!px-3" disabled={bulk.busy || !!working} onClick={() => toggle(p)}
                    title={p.kind === "product" ? "Hidden products can't be bought" : undefined}>{p.visibility === "visible" ? <><EyeOff className="size-4" />Hide</> : <><Eye className="size-4" />Show</>}</Button>}
                  {p.can.length > 0 && <Button className="!px-3" onClick={() => setOpen({ ids: matching.map(x => x.$id), at: matching.indexOf(p) })}><Pencil className="size-4" />Edit</Button>}
                </div></Td>
              </tr>);
          })}
        </Table>
        {matching.length > shown.length && <div className="mt-4 text-center"><Button onClick={() => setLimit(l => l + STEP)}>Show more ({shown.length} of {matching.length})</Button></div>}
      </Card>
      {open && current && <PageModal key={current.$id} page={current} used={used} keywords={kw.data?.rows ?? []} keywordsReady={!kw.data?.missing} at={open.at} total={open.ids.length}
        onMove={n => setOpen({ ...open, at: open.at + n })} onSaved={async p => { note(p); await sync(); await reload(); }} onKeywords={kw.reload} onClose={() => setOpen(null)} />}
      {look && <Modal open full title={look.title} onClose={() => setLook(null)}><PagePreview page={look} height="70vh" /></Modal>}
    </div>
  );
}

/** The title as Google shows it. Click to change it; Enter saves, Escape puts it back. */
function TitleCell({ page, busy, onSave }: { page: SeoPage; busy: boolean; onSave(v: string): void }) {
  const field = page.can.includes("seoTitle") ? "seoTitle" : page.can.includes("title") ? "title" : null;
  const [value, setValue] = useState<string | null>(null);
  const esc = useRef(false);
  const full = searchTitle(page);
  if (!field) return <div className="px-2 py-1">{full}</div>;
  if (value === null) return <button disabled={busy} onClick={() => setValue(page[field])} title="Click to change" className="block w-full rounded-lg border border-transparent px-2 py-1 text-left hover:border-zinc-300 hover:bg-white">
    {page.kind === "home" && !page.seoTitle ? <span className="text-zinc-500">The theme's own title</span> : full}</button>;
  const finish = () => { if (!esc.current && value.trim() !== page[field] && (field === "seoTitle" || value.trim())) onSave(value.trim()); esc.current = false; setValue(null); };
  return <Input autoFocus maxLength={255} aria-label={`Title on Google for ${page.title}`} value={value} placeholder={page.title} className="w-full !px-2 !py-1" onChange={e => setValue(e.target.value)} onBlur={finish}
    onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); else if (e.key === "Escape") { esc.current = true; e.currentTarget.blur(); } }} />;
}
