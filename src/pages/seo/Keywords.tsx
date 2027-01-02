import { useMemo, useState } from "react";
import { Plus, Search, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { useSite, useStorePath } from "../../context/Site";
import { ops, remove, update } from "../../lib/data";
import { useAsync } from "../../lib/useAsync";
import { SortTable } from "../../lib/useSort";
import { plural } from "../../lib/bulk";
import { loadPages } from "../../lib/seo";
import { addKeywords, asIntent, guessIntent, ideasFor, INTENTS, INTENT_KEYS, loadKeywords, loadRankings, marketArgs, savedMarket, splitKeywords, type Idea } from "../../lib/keywords";
import type { Intent, Keyword } from "../../lib/types";
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Select, Td, cx } from "../../components/ui";
import { CostNote, MarketSelect, MissingTable, useSeoData } from "./shared";

interface Row { keyword: string; intent: Intent; saved?: Keyword; pages: { path: string; position: number }[]; clicks: number; impressions: number; position: number | null }

/** Which keywords are active on which page, and new ones to go after. */
export default function Keywords() {
  const { site } = useSite(); const s = site!;
  const sp = useStorePath();
  const pages = useAsync(() => loadPages([s]), [s]);
  const saved = useAsync(() => loadKeywords(s.$id), [s.$id]);
  const google = useAsync(() => loadRankings(s), [s]);
  const [q, setQ] = useState("");
  const [intent, setIntent] = useState<Intent | "all">("all");
  const [page, setPage] = useState("all");
  const [only, setOnly] = useState<"all" | "saved" | "compete">("all");
  const [limit, setLimit] = useState(50);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);

  const have = useMemo(() => saved.data?.rows ?? [], [saved.data]);
  const rows = useMemo(() => {
    const m = new Map<string, Row>();
    for (const k of have) m.set(k.keyword, { keyword: k.keyword, intent: asIntent(k.intent, k.keyword, s.name), saved: k, pages: [], clicks: 0, impressions: 0, position: k.position ?? null });
    for (const r of google.data ?? []) {
      const e = m.get(r.query) ?? { keyword: r.query, intent: guessIntent(r.query, s.name), pages: [], clicks: 0, impressions: 0, position: null };
      e.pages.push({ path: r.path, position: r.position }); e.clicks += r.clicks; e.impressions += r.impressions;
      m.set(r.query, e);
    }
    for (const e of m.values()) if (e.pages.length) { e.pages.sort((a, b) => a.position - b.position); e.position = e.pages[0].position; }
    return [...m.values()];
  }, [have, google.data, s.name]);
  const pathsOf = (r: Row) => [...new Set([...(r.saved?.path ? [r.saved.path] : []), ...r.pages.map(p => p.path)])];
  const matching = rows.filter(r => (intent === "all" || r.intent === intent) && (only === "all" || (only === "saved" ? !!r.saved : r.pages.length > 1))
    && (page === "all" || pathsOf(r).includes(page)) && (!q || r.keyword.includes(q.trim().toLowerCase())));
  const choices = (pages.data ?? []).filter(p => p.visibility !== "hidden");
  const named = new Map(choices.map(p => [p.path, p.title]));
  const active = [...new Set(rows.flatMap(pathsOf))].sort();

  const run = async (fn: () => Promise<string | void>) => { setBusy(true); setMsg(null); try { const t = await fn(); await saved.reload(); if (t) setMsg({ text: t }); } catch (e: any) { setMsg({ text: e.message, bad: true }); } finally { setBusy(false); } };
  const add = (ideas: Idea[]) => run(async () => { const n = (await addKeywords(s, ideas, have)).length; return n ? `Added ${plural(n, "keyword")}.` : "You already have that keyword."; });

  if (saved.error || pages.error) return <ErrorBox error={(saved.error || pages.error)!} />;
  if (!saved.data || !pages.data) return <Loading />;
  const ready = !saved.data.missing;
  return (
    <div className="space-y-6">
      {!ready && <MissingTable />}
      {msg && <div role="status" className={cx("rounded-lg px-3 py-2 text-sm", msg.bad ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800")}>{msg.text}</div>}
      {ready && <Suggestions pages={choices} have={have} google={google.data ?? []} busy={busy} onAdd={add} />}
      <Card title="Keywords by page">
        {!s.gscProperty ? <p className="mb-3 text-sm text-zinc-600">Connect Google Search Console in <Link className="underline" to={sp("/settings#connections")}>store settings</Link> to see every search your pages already show up for. It's free.</p>
          : google.error ? <div className="mb-3"><ErrorBox error={`Search Console: ${google.error}`} /></div> : null}
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="relative w-56 max-w-full"><Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-zinc-400" /><Input className="w-full pl-9" aria-label="Search keywords" placeholder="Search keywords" value={q} onChange={e => setQ(e.target.value)} /></div>
          <Select className="w-64" aria-label="Page" value={page} onChange={e => setPage(e.target.value)}><option value="all">All pages</option>{active.map(p => <option key={p} value={p}>{named.get(p) ?? p}</option>)}</Select>
          <Select className="w-44" aria-label="Intent" value={intent} onChange={e => setIntent(e.target.value as Intent)}><option value="all">Any intent</option>{INTENT_KEYS.map(i => <option key={i} value={i}>{INTENTS[i].label}</option>)}</Select>
          <Select className="w-60" aria-label="Show" value={only} onChange={e => setOnly(e.target.value as "all")}><option value="all">All keywords</option><option value="saved">My keywords</option><option value="compete">More than one page ranks</option></Select>
        </div>
        {google.loading && !google.data ? <Loading label="Asking Search Console…" /> : (
          <SortTable rows={matching} id="seo-keywords" empty={!matching.length} cols={[
            { label: "Keyword", get: r => r.keyword }, { label: "Intent", get: r => r.intent }, { label: "Page", get: r => pathsOf(r)[0] }, { label: "Position", get: r => r.position },
            { label: "Seen", get: r => r.impressions }, { label: "Clicks", get: r => r.clicks }, { label: "Volume", get: r => r.saved?.volume }, { label: "" }]}>
            {sorted => sorted.slice(0, limit).map(r => (
              <tr key={r.keyword} className="align-top hover:bg-zinc-50">
                <Td className="min-w-36 font-medium">{r.keyword}</Td>
                <Td>{r.saved ? <Select className="w-32 !px-2 !py-1" aria-label={`Intent of ${r.keyword}`} disabled={busy} value={r.intent} onChange={e => run(async () => { await update("keywords", r.saved!.$id, { intent: e.target.value as Intent }); })}>
                  {INTENT_KEYS.map(i => <option key={i} value={i}>{INTENTS[i].label}</option>)}</Select> : <Badge tone={INTENTS[r.intent].tone}>{INTENTS[r.intent].label}</Badge>}</Td>
                <Td className="min-w-44 max-w-56">
                  {r.saved && <Select className="w-44 !px-2 !py-1" aria-label={`Page for ${r.keyword}`} disabled={busy} value={r.saved.path ?? ""} onChange={e => run(async () => { await update("keywords", r.saved!.$id, { path: e.target.value || null }); })}>
                    <option value="">No page yet</option>{r.saved.path && !named.has(r.saved.path) && <option value={r.saved.path}>{r.saved.path}</option>}{choices.map(p => <option key={p.$id} value={p.path}>{p.title}</option>)}</Select>}
                  {r.pages.slice(0, 3).map(p => (!r.saved || r.pages.length > 1 || p.path !== r.saved.path) && <div key={p.path} className="mt-1 truncate text-xs text-zinc-600" title={p.path}>#{Math.round(p.position)} {named.get(p.path) ?? p.path}</div>)}
                  {r.pages.length > 1 && <div className="mt-1 text-xs text-amber-800">{r.pages.length} pages compete for this</div>}
                </Td>
                <Td className="tabular-nums">{r.position ? Math.round(r.position) : r.saved?.checkedAt ? <span className="whitespace-nowrap text-zinc-500">Not in top 30</span> : "–"}</Td>
                <Td className="tabular-nums">{r.impressions.toLocaleString()}</Td><Td className="tabular-nums">{r.clicks.toLocaleString()}</Td>
                <Td className="tabular-nums">{r.saved?.volume?.toLocaleString() ?? "–"}</Td>
                <Td>{r.saved ? <Button variant="ghost" className="!px-2" disabled={busy} aria-label={`Remove ${r.keyword}`} onClick={() => run(() => remove("keywords", r.saved!.$id))}><Trash2 className="size-4" /></Button>
                  : <Button className="!px-3" disabled={busy || !ready} onClick={() => add([{ keyword: r.keyword, intent: r.intent, path: r.pages[0]?.path }])}>Add</Button>}</Td>
              </tr>))}
          </SortTable>)}
        {matching.length > limit && <div className="mt-4 text-center"><Button onClick={() => setLimit(l => l + 50)}>Show more ({limit} of {matching.length})</Button></div>}
        {s.gscProperty && <p className="mt-3 text-xs text-zinc-500">Position, seen and clicks are Search Console's figures for the last 90 days. Volume is searches a month.</p>}
      </Card>
    </div>
  );
}

type Source = "google" | "pages" | "research";
function Suggestions({ pages, have, google, busy, onAdd }: { pages: Awaited<ReturnType<typeof loadPages>>; have: Keyword[]; google: Awaited<ReturnType<typeof loadRankings>>; busy: boolean; onAdd(i: Idea[]): void }) {
  const { site } = useSite(); const s = site!;
  const connected = useSeoData();
  const [text, setText] = useState("");
  const [path, setPath] = useState("");
  const [chosen, setSource] = useState<Source | null>(null);
  const source = chosen ?? (google.length ? "google" : "pages");   // Search Console answers after the page opens
  const [found, setFound] = useState<Idea[] | null>(null);
  const [cost, setCost] = useState<number | null>(null);
  const [market, setMarket] = useState(savedMarket);
  const [looking, setLooking] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const typed = splitKeywords(text);
  const taken = new Set(have.map(k => k.keyword));

  const ideas = useMemo((): Idea[] => {
    if (source === "research") return found ?? [];
    if (source === "pages") return pages.filter(p => p.path === path || (!path && p.visibility === "visible" && p.can.length)).flatMap(ideasFor);
    const best = new Map<string, Idea>();   // the store shows up, but not at the top: the easiest ones to win
    for (const r of google) if (r.position > 3 && (!path || r.path === path) && !best.has(r.query)) best.set(r.query, { keyword: r.query, path: r.path, intent: guessIntent(r.query, s.name), note: `#${Math.round(r.position)}, seen ${r.impressions.toLocaleString()} times` });
    return [...best.values()];
  }, [source, found, pages, google, path, s.name]);
  const research = async () => {
    const seeds = typed.length ? typed : path ? [(pages.find(p => p.path === path)?.title ?? "").toLowerCase()] : [];
    if (!seeds.length) { setErr("Type a keyword above, or choose a page, to find related searches."); return; }
    setLooking(true); setErr(null);
    try {
      const r = await ops("/seo/ideas", { keywords: seeds.slice(0, 20), ...marketArgs(market) });
      setFound(r.keywords.filter((k: any) => k.keyword).map((k: any): Idea => ({ ...k, intent: asIntent(k.intent, k.keyword, s.name), path: path || undefined, note: k.volume != null ? `${k.volume.toLocaleString()} a month` : undefined })));
      setCost(r.cost); setSource("research");
    } catch (e: any) { setErr(e.message); } finally { setLooking(false); }
  };
  return (
    <Card title="Add keywords">
      <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); if (typed.length) { onAdd(typed.map(keyword => ({ keyword, intent: guessIntent(keyword, s.name), path: path || undefined }))); setText(""); } }}>
        <Field label="Keywords"><Input className="w-80 max-w-full" value={text} onChange={e => setText(e.target.value)} placeholder="Separate several with commas" /></Field>
        <Field label="Page"><Select className="w-60" value={path} onChange={e => setPath(e.target.value)}><option value="">Decide later</option>{pages.map(p => <option key={p.$id} value={p.path}>{p.title}</option>)}</Select></Field>
        <Button type="submit" variant="primary" disabled={!typed.length} loading={busy}>Add</Button>
        {connected && <><Button type="button" loading={looking} onClick={research}><Search className="size-4" />Find related searches</Button><MarketSelect value={market} onChange={setMarket} /></>}
      </form>
      {err && <div className="mt-3"><ErrorBox error={err} /></div>}
      <div className="mt-5 flex flex-wrap items-center gap-2"><h3 className="mr-2 font-medium">Suggestions</h3>
        {([["google", "You already show up for"], ["pages", "From your page names"], ...(found ? [["research", "Related searches"]] : [])] as [Source, string][]).map(([v, l]) =>
          <button key={v} type="button" aria-pressed={source === v} onClick={() => setSource(v)} className={cx("rounded-full px-3 py-1 text-sm", source === v ? "bg-sage font-medium" : "text-zinc-600 hover:bg-zinc-100")}>{l}</button>)}</div>
      <p className="mt-1 text-sm text-zinc-500">{source === "google" ? "Searches where Google shows you below third place. Improving the page can move these up." : source === "pages" ? "Ideas only. Nobody has checked how often people search for these." : "Real searches related to yours."}{source === "research" && <> <CostNote cost={cost} /></>}</p>
      <div className="mt-3 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {INTENT_KEYS.map(i => {
          const list = ideas.filter(x => x.intent === i && !taken.has(x.keyword));
          return (
            <div key={i} className="min-w-0 rounded-xl bg-zinc-50 p-3">
              <div className="font-medium">{INTENTS[i].label}</div>
              <div className="text-xs text-zinc-500">{INTENTS[i].hint}. {INTENTS[i].page}</div>
              <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto text-sm">{list.slice(0, 40).map(x => (
                <li key={x.keyword}><button type="button" disabled={busy} onClick={() => onAdd([x])} aria-label={`Add ${x.keyword}`} className="flex w-full items-start gap-1.5 rounded-lg px-2 py-1 text-left hover:bg-white disabled:opacity-50">
                  <Plus className="mt-0.5 size-4 shrink-0 text-zinc-500" /><span className="min-w-0 break-words">{x.keyword}{x.note && <span className="block text-xs text-zinc-500">{x.note}</span>}</span></button></li>))}
                {!list.length && <li className="px-2 py-1 text-zinc-500">None right now.</li>}</ul>
            </div>);
        })}
      </div>
    </Card>
  );
}
