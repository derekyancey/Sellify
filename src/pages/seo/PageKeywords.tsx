import { useEffect, useState } from "react";
import { Check, Plus, X } from "lucide-react";
import { remove } from "../../lib/data";
import { plainText } from "../../components/forms";
import { addKeywords, guessIntent, ideasFor, INTENTS, INTENT_KEYS, loadRankings, mentions, splitKeywords, type Idea, type Ranking } from "../../lib/keywords";
import { searchDescription, searchTitle, type SeoPage } from "../../lib/seo";
import type { Keyword } from "../../lib/types";
import { Badge, Button, Input, cx } from "../../components/ui";

/** Inside the page editor: this page's keywords, whether its text uses them, and more to add, sorted by intent. */
export function PageKeywords({ page, keywords, setup, onChanged }: { page: SeoPage; keywords: Keyword[]; setup: boolean; onChanged(): void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [ranking, setRanking] = useState<Ranking[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    let on = true; setRanking(null); setFailed(null);
    loadRankings(page.site).then(r => { if (on) setRanking(r.filter(x => x.path === page.path)); }, e => { if (on) { setRanking([]); setFailed(e.message); } });
    return () => { on = false; };
  }, [page.site, page.path]);

  const mine = keywords.filter(k => k.siteId === page.site.$id);
  const here = mine.filter(k => k.path === page.path);
  const taken = new Set(mine.map(k => k.keyword));
  const body = plainText(page.body), title = searchTitle(page), desc = searchDescription(page);
  const add = async (ideas: Idea[]) => {
    setBusy(true); setNote(null);
    try {
      const other = ideas.map(i => mine.find(k => k.keyword === i.keyword)).find(k => k && k.path !== page.path);
      const made = await addKeywords(page.site, ideas, mine);
      if (!made.length && other) setNote(`"${other.keyword}" is already a keyword${other.path ? ` for ${other.path}` : ""}. Move it on the Keywords tab.`);
      setText(""); onChanged();
    } catch (e: any) { setNote(e.message); } finally { setBusy(false); }
  };
  const drop = async (k: Keyword) => { setBusy(true); try { await remove("keywords", k.$id); onChanged(); } catch (e: any) { setNote(e.message); } finally { setBusy(false); } };

  const google = (ranking ?? []).filter(r => !taken.has(r.query)).slice(0, 12)
    .map((r): Idea => ({ keyword: r.query, intent: guessIntent(r.query, page.site.name), path: page.path, note: `#${Math.round(r.position)}` }));
  const ideas = [...google, ...ideasFor({ ...page }).filter(i => !taken.has(i.keyword) && !google.some(g => g.keyword === i.keyword))];

  if (!setup) return <p className="text-sm text-zinc-500">Keywords need a new table. Run <code>python appwrite/setup.py</code> once to add it.</p>;
  return (
    <div className="space-y-4 text-sm">
      <form className="flex gap-2" onSubmit={e => { e.preventDefault(); const k = splitKeywords(text); if (k.length) add(k.map(keyword => ({ keyword, path: page.path, intent: guessIntent(keyword, page.site.name) }))); }}>
        <Input className="min-w-0 flex-1" value={text} onChange={e => setText(e.target.value)} aria-label="Add keywords to this page" placeholder="Add keywords, separated by commas" />
        <Button type="submit" loading={busy} disabled={!text.trim()}>Add</Button>
      </form>
      {note && <p role="status" className="text-amber-800">{note}</p>}
      {here.length > 0 && (
        <ul className="divide-y divide-zinc-100 rounded-xl border border-zinc-200">
          {here.map(k => {
            const live = ranking?.find(r => r.query === k.keyword);
            return (
              <li key={k.$id} className="px-3 py-2">
                <div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate font-medium">{k.keyword}</span>
                  {(live || k.position) && <span className="text-xs text-zinc-500">#{live ? Math.round(live.position) : k.position} on Google</span>}
                  {k.intent && <Badge tone={INTENTS[k.intent].tone}>{INTENTS[k.intent].label}</Badge>}
                  <button type="button" disabled={busy} onClick={() => drop(k)} aria-label={`Remove ${k.keyword}`} className="rounded p-1 text-zinc-500 hover:bg-zinc-100"><X className="size-3.5" /></button></div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                  {([["Title", title], ["Description", desc], ...(page.can.includes("body") ? [["Text", body]] : [])] as [string, string][]).map(([l, t]) => {
                    const ok = mentions(t, k.keyword);
                    return <span key={l} className={cx("inline-flex items-center gap-1", ok ? "text-emerald-700" : "text-zinc-500")}>{ok ? <Check className="size-3" /> : <X className="size-3" />}{ok ? `In ${l.toLowerCase()}` : `Not in ${l.toLowerCase()}`}</span>;
                  })}
                </div>
              </li>);
          })}
        </ul>
      )}
      {ideas.length > 0 && (
        <div>
          <div className="font-medium">Suggestions by intent</div>
          <p className="text-xs text-zinc-500">{google.length ? "With a number: searches where Google already shows this page. " : ""}The rest are ideas from the page's name, not checked against real searches.</p>
          {INTENT_KEYS.map(i => {
            const list = ideas.filter(x => x.intent === i);
            return list.length > 0 && (
              <div key={i} className="mt-2"><div className="mb-1 text-xs text-zinc-600"><b className="font-medium">{INTENTS[i].label}</b> · {INTENTS[i].hint}</div>
                <div className="flex flex-wrap gap-1.5">{list.map(x => (
                  <button key={x.keyword} type="button" disabled={busy} onClick={() => add([x])} className="inline-flex items-center gap-1 rounded-full border border-zinc-200 px-2.5 py-1 text-xs hover:border-zinc-900 disabled:opacity-50">
                    <Plus className="size-3" />{x.keyword}{x.note && <span className="text-zinc-500">{x.note}</span>}</button>))}</div></div>);
          })}
        </div>
      )}
      {!page.site.gscProperty && <p className="text-xs text-zinc-500">Connect Search Console in store settings to see the searches this page already shows up for.</p>}
      {failed && <p className="text-xs text-red-700">Search Console: {failed}</p>}
    </div>
  );
}
