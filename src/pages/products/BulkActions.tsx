import { useState } from "react";
import { Archive, Eye, FolderPlus, Link2, PencilLine, Tag, Trash2 } from "lucide-react";
import { list, remove, update } from "../../lib/data";
import { isSmart, syncCollections } from "../../lib/collections";
import { fullTitle, type Collection, type Product, type ProductStatus } from "../../lib/types";
import { Button, ErrorBox, Field, Input, Modal, Select } from "../../components/ui";

const count = (n: number) => `${n} product${n === 1 ? "" : "s"}`;
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Appwrite rate-limits browser writes; wait and try again instead of failing part of a big batch. */
async function withRetry(fn: () => Promise<unknown>) {
  for (let delay = 2000; ; delay *= 2) {
    try { return await fn(); } catch (e: any) {
      if (e?.code !== 429 || delay > 32000) throw e;
      await wait(delay);
    }
  }
}

/** Run `fn` on every item, a few at a time. One failure doesn't stop the rest. */
async function runAll<T>(items: T[], fn: (item: T) => Promise<unknown>, onProgress: (done: number) => void) {
  const failed: { item: T; error: string }[] = [];
  let next = 0, done = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next++];
      try { await withRetry(() => fn(item)); } catch (e: any) { failed.push({ item, error: e?.message || String(e) }); }
      onProgress(++done);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return failed;
}

const STATUS_ACTIONS: { status: ProductStatus; label: string; done: string; hint: string; icon: typeof Eye }[] = [
  { status: "active", label: "List", done: "Listed", hint: "Visible in the store and for sale", icon: Eye },
  { status: "unlisted", label: "Unlist", done: "Unlisted", hint: "Hidden from the store, still for sale by link", icon: Link2 },
  { status: "draft", label: "Set as draft", done: "Set as draft:", hint: "Hidden and not for sale", icon: PencilLine },
  { status: "archived", label: "Archive", done: "Archived", hint: "Retired: hidden and not for sale, but kept", icon: Archive },
];

type Dialog = "tags" | "collections" | "delete" | null;
type Result = { text: string; error?: string; undo?: { product: Product; status: ProductStatus }[] };

/** The bar above the product list: what to do with the ticked products. */
export function BulkActions({ siteId, selected, hidden, products, collections, disabled, onSelect, onChanged }: {
  siteId: string; selected: Product[];
  /** How many of the selected products the current search / filter doesn't show. */
  hidden: number;
  products: Product[]; collections: Collection[]; disabled?: boolean;
  onSelect(ids: string[]): void; onChanged(): void;
}) {
  const [dialog, setDialog] = useState<Dialog>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [tagMode, setTagMode] = useState<"add" | "remove">("add");
  const [tagText, setTagText] = useState("");
  const [colMode, setColMode] = useState<"add" | "remove">("add");
  const [colId, setColId] = useState("");
  const busy = !!progress;
  const manual = collections.filter(c => !isSmart(c));
  const ids = new Set(selected.map(p => p.$id));

  /** Write the changes, refresh collections, and leave only the products that failed selected. */
  const run = async (items: Product[], fn: (p: Product) => Promise<unknown>, done: string, undoable = false) => {
    setResult(null); setProgress({ done: 0, total: items.length });
    const failed = await runAll(items, fn, n => setProgress({ done: n, total: items.length }));
    const bad = new Set(failed.map(f => f.item.$id));
    const ok = items.filter(p => !bad.has(p.$id));
    const errors = failed.length ? [`${count(failed.length)} failed and ${failed.length === 1 ? "is" : "are"} still selected: ${failed[0].error}`] : [];
    try { if (ok.length) await syncCollections(siteId); } catch (e: any) { errors.push(`Collections weren't refreshed: ${e.message}`); }
    setResult({ text: ok.length ? `${done} ${count(ok.length)}.` : "", error: errors.join(" ") || undefined,
      undo: undoable && ok.length ? ok.map(p => ({ product: p, status: p.status })) : undefined });
    setProgress(null); setDialog(null);
    onSelect([...bad]); onChanged();
  };

  const setStatus = (a: typeof STATUS_ACTIONS[number]) =>
    run(selected.filter(p => p.status !== a.status), p => update("products", p.$id, { status: a.status }), a.done, true);

  const undo = (items: NonNullable<Result["undo"]>) => {
    const before = new Map(items.map(x => [x.product.$id, x.status]));
    return run(items.map(x => x.product), p => update("products", p.$id, { status: before.get(p.$id)! }), "Restored the previous status of");
  };

  const tags = [...new Set(tagText.split(",").map(t => t.trim()).filter(Boolean))];
  const saveTags = () => {
    const lc = (t: string) => t.toLowerCase(), wanted = new Set(tags.map(lc));
    const next = (p: Product) => {
      const have = p.tags ?? [], keys = new Set(have.map(lc));
      return tagMode === "add" ? [...have, ...tags.filter(t => !keys.has(lc(t)))] : have.filter(t => !wanted.has(lc(t)));
    };
    return run(selected.filter(p => next(p).length !== (p.tags ?? []).length), p => update("products", p.$id, { tags: next(p) }), "Updated tags on");
  };

  // One write to the collection, not one per product.
  const saveCollection = async () => {
    setResult(null); setProgress({ done: 0, total: 1 });
    try {
      const col = (await list("collections", siteId)).find(c => c.$id === colId);
      if (!col) throw new Error("That collection no longer exists.");
      const have = col.productIds ?? [];
      const next = colMode === "add" ? [...have, ...selected.map(p => p.$id).filter(id => !have.includes(id))] : have.filter(id => !ids.has(id));
      if (next.length !== have.length) { await update("collections", col.$id, { productIds: next }); await syncCollections(siteId); }
      setResult({ text: `${colMode === "add" ? "Added" : "Removed"} ${count(Math.abs(next.length - have.length))} ${colMode === "add" ? "to" : "from"} ${col.title}.` });
      onSelect([]); onChanged();
    } catch (e: any) { setResult({ text: "", error: e.message }); }
    setProgress(null); setDialog(null);
  };

  const bundles = products.filter(b => !ids.has(b.$id) && b.bundleProductIds?.some(id => ids.has(id)));
  const close = () => { if (!busy) setDialog(null); };
  const working = progress ? `${progress.done} of ${progress.total}` : "";
  const archive = STATUS_ACTIONS.find(a => a.status === "archived")!;

  return (
    <>
      {result?.error && <div className="mb-3"><ErrorBox error={result.error} /></div>}
      {result?.text && (
        <div role="status" className="mb-3 flex flex-wrap items-center gap-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          <span className="flex-1">{result.text}</span>
          {result.undo && <button className="font-medium underline disabled:opacity-50" disabled={disabled || busy} onClick={() => undo(result.undo!)}>Undo</button>}
          <button className="underline" onClick={() => setResult(null)}>Dismiss</button>
        </div>
      )}
      {(selected.length > 0 || busy) && (
        <div role="toolbar" aria-label="Actions for selected products" className="sticky top-16 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 p-2">
          <span className="px-1 text-sm font-medium" aria-live="polite">
            {busy ? `Working… ${working}` : `${selected.length} selected`}
            {!busy && hidden > 0 && <span className="font-normal text-zinc-500"> ({hidden} not shown)</span>}
          </span>
          {STATUS_ACTIONS.map(a => (
            <Button key={a.status} title={a.hint} disabled={disabled || busy || selected.every(p => p.status === a.status)} onClick={() => setStatus(a)}><a.icon className="size-4" />{a.label}</Button>
          ))}
          <Button disabled={disabled || busy} onClick={() => { setTagText(""); setDialog("tags"); }}><Tag className="size-4" />Tags</Button>
          <Button disabled={disabled || busy || !manual.length} title={manual.length ? undefined : "Create a manual collection first"}
            onClick={() => { setColId(manual[0].$id); setDialog("collections"); }}><FolderPlus className="size-4" />Collection</Button>
          <Button className="!text-red-600" disabled={disabled || busy} onClick={() => setDialog("delete")}><Trash2 className="size-4" />Delete</Button>
          <Button variant="ghost" className="ml-auto" disabled={busy} onClick={() => onSelect([])}>Clear</Button>
        </div>
      )}

      <Modal open={dialog === "tags"} title={`Tags on ${count(selected.length)}`} onClose={close}
        footer={<><Button disabled={busy} onClick={close}>Cancel</Button><Button variant="primary" loading={busy} disabled={!tags.length} onClick={saveTags}>{busy ? working : tagMode === "add" ? "Add tags" : "Remove tags"}</Button></>}>
        <Field label="Action"><Select value={tagMode} onChange={e => setTagMode(e.target.value as "add" | "remove")}><option value="add">Add tags</option><option value="remove">Remove tags</option></Select></Field>
        <Field label="Tags" hint="Comma separated"><Input autoFocus value={tagText} onChange={e => setTagText(e.target.value)} placeholder="e.g. summer, sale" /></Field>
      </Modal>

      <Modal open={dialog === "collections"} title={`Collection for ${count(selected.length)}`} onClose={close}
        footer={<><Button disabled={busy} onClick={close}>Cancel</Button><Button variant="primary" loading={busy} disabled={!colId} onClick={saveCollection}>{colMode === "add" ? "Add to collection" : "Remove from collection"}</Button></>}>
        <Field label="Action"><Select value={colMode} onChange={e => setColMode(e.target.value as "add" | "remove")}><option value="add">Add to a collection</option><option value="remove">Remove from a collection</option></Select></Field>
        <Field label="Collection" hint="Smart collections fill themselves from their conditions, so they aren't listed."><Select value={colId} onChange={e => setColId(e.target.value)}>{manual.map(c => <option key={c.$id} value={c.$id}>{c.title}</option>)}</Select></Field>
      </Modal>

      <Modal open={dialog === "delete"} title={`Delete ${count(selected.length)}?`} onClose={close}
        footer={<><Button disabled={busy} onClick={close}>Cancel</Button>
          <Button disabled={busy || selected.every(p => p.status === "archived")} onClick={() => setStatus(archive)}>Archive instead</Button>
          <Button variant="danger" loading={busy} onClick={() => run(selected, p => remove("products", p.$id).catch(e => { if (e?.code !== 404) throw e; }), "Deleted")}>{busy ? working : `Delete ${count(selected.length)}`}</Button></>}>
        <p className="text-sm">This can't be undone. Customers who already bought these products will no longer be able to download their files. Archiving takes products off sale and keeps those downloads working.</p>
        {bundles.length > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Some of these are included in {bundles.map(fullTitle).join(", ")}, which will stop delivering them.</p>}
        <ul className="max-h-48 list-disc overflow-y-auto pl-5 text-sm text-zinc-600">{selected.map(p => <li key={p.$id}>{fullTitle(p)}</li>)}</ul>
      </Modal>
    </>
  );
}
