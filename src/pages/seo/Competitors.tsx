import { useState } from "react";
import { ChevronDown, ChevronRight, Plus, RefreshCw } from "lucide-react";
import { useSite } from "../../context/Site";
import { ops } from "../../lib/data";
import { date } from "../../lib/format";
import { useAsync } from "../../lib/useAsync";
import { SortTable } from "../../lib/useSort";
import { plural } from "../../lib/bulk";
import { addKeywords, asIntent, checkRankings, INTENTS, INTENT_KEYS, loadKeywords, loadRankings, marketArgs, savedMarket, shareOfResults } from "../../lib/keywords";
import type { Intent } from "../../lib/types";
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Select, Td, cx } from "../../components/ui";
import { CostNote, MarketSelect, MissingTable, useSeoData } from "./shared";

interface Theirs { keyword: string; volume: number | null; difficulty: number | null; cpc: number | null; intent: Intent; position: number | null; url: string; traffic: number | null }

/** Who ranks for the store's keywords, and what any other site ranks for. */
export default function Competitors({ onKeywords }: { onKeywords(): void }) {
  const { site } = useSite(); const s = site!;
  const connected = useSeoData();
  const saved = useAsync(() => loadKeywords(s.$id), [s.$id]);
  const google = useAsync(() => loadRankings(s), [s]);
  const [market, setMarket] = useState(savedMarket);
  const [progress, setProgress] = useState<string | null>(null);
  const [note, setNote] = useState<{ cost: number; errors: string[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [domain, setDomain] = useState("");
  const [theirs, setTheirs] = useState<{ domain: string; keywords: Theirs[]; cost: number } | null>(null);
  const [rivals, setRivals] = useState<{ competitors: { domain: string; shared: number; position: number }[]; cost: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [intent, setIntent] = useState<Intent | "all">("all");
  const [gap, setGap] = useState(false);

  if (saved.error) return <ErrorBox error={saved.error} />;
  if (!saved.data || connected === null) return <Loading />;
  const rows = saved.data.rows, own = (s.domain ?? "").replace(/^www\./, "");
  const isOwn = (d: string) => d === own || d.endsWith("." + own);
  const mine = new Map([...(google.data ?? [])].reverse().map(r => [r.query, r.position]));
  for (const k of rows) if (k.position && !mine.has(k.keyword)) mine.set(k.keyword, k.position);
  const have = new Set(rows.map(k => k.keyword));
  const share = shareOfResults(rows), looked = rows.filter(k => k.checkedAt).length;

  const check = async (list: typeof rows) => {
    setErr(null); setNote(null); setProgress(`0 of ${list.length}`);
    try { setNote(await checkRankings(s, list, market, n => setProgress(`${n} of ${list.length}`))); } catch (e: any) { setErr(e.message); }
    setProgress(null); await saved.reload();
  };
  const act = async (name: string, fn: () => Promise<void>) => { setBusy(name); setErr(null); try { await fn(); } catch (e: any) { setErr(e.message); } finally { setBusy(null); } };
  const study = (d: string) => act("study", async () => {
    setDomain(d);
    const r = await ops("/seo/competitor-keywords", { domain: d, ...marketArgs(market) });
    setTheirs({ ...r, keywords: r.keywords.map((k: any) => ({ ...k, intent: asIntent(k.intent, k.keyword) })) });
  });
  const listed = (theirs?.keywords ?? []).filter(k => (intent === "all" || k.intent === intent) && (!gap || !mine.has(k.keyword)));

  return (
    <div className="space-y-6">
      {saved.data.missing && <MissingTable />}
      {!connected && (
        <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-6 text-sm text-zinc-600">
          <div className="font-medium text-zinc-800">Connect a source for other sites' rankings</div>
          <p className="mt-1 max-w-2xl">Google doesn't share how other websites rank, so this uses DataForSEO. You pay per look-up, with no monthly fee, and nothing is looked up until you press a button.</p>
          <ol className="mt-3 list-decimal space-y-1 pl-5"><li>Create an account at <a className="underline" href="https://app.dataforseo.com/register" target="_blank" rel="noreferrer">app.dataforseo.com</a> and copy the API login and password.</li>
            <li>In Appwrite, open Functions, then site-ops, then Settings. Add them as <code>DATAFORSEO_LOGIN</code> and <code>DATAFORSEO_PASSWORD</code>, and mark the password as secret.</li><li>Redeploy site-ops, then reload this page.</li></ol>
        </div>)}
      {err && <ErrorBox error={err} />}
      <Card title="Who ranks for your keywords" actions={connected && rows.length > 0 && <div className="flex items-end gap-2"><MarketSelect value={market} onChange={setMarket} />
        <Button variant="primary" loading={!!progress} onClick={() => check(rows)}>{progress ? `Checking ${progress}` : <><RefreshCw className="size-4" />Check {plural(rows.length, "keyword")}</>}</Button></div>}>
        {!rows.length ? <div className="text-sm text-zinc-600">Add the keywords you want to be found for first. <button className="underline" onClick={onKeywords}>Go to Keywords</button></div> : <>
          {note && <p role="status" className="mb-3 text-sm text-zinc-600"><CostNote cost={note.cost} /> {note.errors.length > 0 && <span className="text-red-700">{plural(note.errors.length, "keyword")} couldn't be checked. {note.errors[0]}</span>}</p>}
          <SortTable rows={rows} id="seo-serp" cols={[{ label: "Keyword", get: k => k.keyword }, { label: "Intent", get: k => k.intent }, { label: "You", get: k => k.position }, { label: "First place", get: k => k.results?.[0]?.domain }, { label: "Checked", get: k => k.checkedAt }]}>
            {sorted => sorted.flatMap(k => [
              <tr key={k.$id} className="hover:bg-zinc-50">
                <Td>{k.results?.length ? <button aria-expanded={open === k.$id} className="flex items-center gap-1 text-left font-medium" onClick={() => setOpen(open === k.$id ? null : k.$id)}>{open === k.$id ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}{k.keyword}</button> : <span className="pl-5 font-medium">{k.keyword}</span>}</Td>
                <Td>{k.intent && <Badge tone={INTENTS[k.intent].tone}>{INTENTS[k.intent].label}</Badge>}</Td>
                <Td className="tabular-nums">{k.position ? `#${k.position}` : k.checkedAt ? "Not in top 30" : "–"}</Td>
                <Td>{k.results?.[0]?.domain ?? "–"}</Td><Td>{k.checkedAt ? date(k.checkedAt) : "Not yet"}</Td>
              </tr>,
              ...(open === k.$id ? [<tr key={k.$id + "r"}><td colSpan={5} className="bg-zinc-50 px-5 py-3"><ol className="space-y-1.5 text-sm">{k.results!.map(r => (
                <li key={r.url} className={cx("flex gap-3", isOwn(r.domain) && "font-medium text-emerald-700")}><span className="w-6 shrink-0 text-right tabular-nums text-zinc-500">{r.position}</span>
                  <span className="min-w-0"><a href={r.url} target="_blank" rel="noreferrer" className="break-words hover:underline">{r.title || r.url}</a><span className="block text-xs text-zinc-500">{r.domain}{isOwn(r.domain) && ", your store"}</span></span></li>))}</ol></td></tr>] : []),
            ])}
          </SortTable></>}
      </Card>
      {share.length > 0 && (
        <Card title="Top sites for your keywords">
          <p className="mb-3 text-sm text-zinc-500">How many of your {plural(looked, "checked keyword")} each site has in Google's top 10.</p>
          <SortTable rows={share.slice(0, 15)} id="seo-share" cols={[{ label: "Site", get: d => d.domain }, { label: "Keywords", get: d => d.keywords.length }, { label: "Average place", get: d => d.position }, { label: "" }]}>
            {sorted => sorted.map(d => <tr key={d.domain} className={cx(isOwn(d.domain) && "bg-sage/40")}><Td className="font-medium">{d.domain}{isOwn(d.domain) && " (you)"}</Td>
              <Td className="tabular-nums"><span title={d.keywords.join("\n")}>{d.keywords.length} of {looked}</span></Td><Td className="tabular-nums">{d.position.toFixed(1)}</Td>
              <Td className="text-right">{!isOwn(d.domain) && connected && <Button disabled={!!busy} onClick={() => study(d.domain)}>See all its keywords</Button>}</Td></tr>)}
          </SortTable>
        </Card>)}
      {connected && (
        <Card title="What a competitor ranks for">
          <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); if (domain.trim()) study(domain.trim()); }}>
            <Field label="Website"><Input className="w-72 max-w-full" value={domain} onChange={e => setDomain(e.target.value)} placeholder="competitor.com" /></Field>
            <Button type="submit" variant="primary" disabled={!domain.trim() || (!!busy && busy !== "study")} loading={busy === "study"}>See keywords</Button>
            <Button type="button" disabled={!!busy && busy !== "rivals"} loading={busy === "rivals"} onClick={() => act("rivals", async () => setRivals(await ops("/seo/competitors", { domain: s.domain, ...marketArgs(market) })))}>Find my competitors</Button>
            {!rows.length && <MarketSelect value={market} onChange={setMarket} />}
          </form>
          {rivals && <div className="mt-4 text-sm"><p className="text-zinc-500">{rivals.competitors.length ? "Sites that rank for the same searches as you. " : "No sites share your rankings yet. "}<CostNote cost={rivals.cost} /></p>
            <div className="mt-2 flex flex-wrap gap-2">{rivals.competitors.map(c => <button key={c.domain} type="button" disabled={!!busy} onClick={() => study(c.domain)} className="rounded-full border border-zinc-200 px-3 py-1 hover:border-zinc-900">{c.domain} <span className="text-zinc-500">{c.shared} shared</span></button>)}</div></div>}
          {theirs && <div className="mt-5">
            <div className="mb-3 flex flex-wrap items-center gap-2"><h3 className="mr-auto font-medium">{theirs.domain}</h3>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={gap} onChange={e => setGap(e.target.checked)} />Only ones you don't rank for</label>
              <Select className="w-44" aria-label="Intent" value={intent} onChange={e => setIntent(e.target.value as Intent)}><option value="all">Any intent</option>{INTENT_KEYS.map(i => <option key={i} value={i}>{INTENTS[i].label}</option>)}</Select></div>
            <p className="mb-2 text-sm text-zinc-500">Its top {theirs.keywords.length} keywords by visitors. <CostNote cost={theirs.cost} /></p>
            <SortTable rows={listed} id="seo-theirs" empty={!listed.length} cols={[{ label: "Keyword", get: k => k.keyword }, { label: "Intent", get: k => k.intent }, { label: "Their place", get: k => k.position }, { label: "Your place", get: k => mine.get(k.keyword) },
              { label: "Searches / month", get: k => k.volume }, { label: "Difficulty", get: k => k.difficulty }, { label: "Their page", get: k => k.url }, { label: "" }]}>
              {sorted => sorted.map(k => <tr key={k.keyword} className="hover:bg-zinc-50"><Td className="font-medium">{k.keyword}</Td><Td><Badge tone={INTENTS[k.intent].tone}>{INTENTS[k.intent].label}</Badge></Td>
                <Td className="tabular-nums">{k.position ?? "–"}</Td><Td className="tabular-nums">{mine.has(k.keyword) ? Math.round(mine.get(k.keyword)!) : "–"}</Td><Td className="tabular-nums">{k.volume?.toLocaleString() ?? "–"}</Td><Td className="tabular-nums">{k.difficulty ?? "–"}</Td>
                <Td className="max-w-48 truncate"><a className="hover:underline" href={k.url} target="_blank" rel="noreferrer">{(k.url || "").replace(/^https?:\/\/[^/]+/, "") || "/"}</a></Td>
                <Td>{have.has(k.keyword) ? <span className="text-sm text-zinc-500">Added</span> : <Button className="!px-3" disabled={!!busy || saved.data!.missing} onClick={() => act("add", async () => { await addKeywords(s, [k], rows); await saved.reload(); })}><Plus className="size-4" />Add</Button>}</Td></tr>)}
            </SortTable></div>}
        </Card>)}
    </div>
  );
}
