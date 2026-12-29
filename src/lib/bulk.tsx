import { useRef, useState, type ReactNode } from "react";
import { update } from "./data";
import type { TableName } from "./types";
import { Button, ErrorBox, Field, Input, Modal, Select } from "../components/ui";

/* Multi-select for a table of records: ticking rows (useSelection), running a change on them (useBulkRun),
   and the bar and dialogs around it. Used by Products, Orders and Customers. */

type Row = { $id: string };
export const plural = (n: number, noun: string) => `${n.toLocaleString()} ${noun}${n === 1 ? "" : "s"}`;
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

/**
 * Which rows are ticked. `all` is every record, `matching` those the search / filter leaves, `shown` the rows on
 * screen in display order. Ticks survive searching, so a selection can be built up over several searches.
 */
export function useSelection<T extends Row>(all: T[], matching: T[], shown: T[]) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const last = useRef<string | null>(null);
  const selected = all.filter(r => picked.has(r.$id));
  const shownPicked = shown.filter(r => picked.has(r.$id)).length;
  const allShown = shown.length > 0 && shownPicked === shown.length;
  const mark = (ids: string[], on: boolean) => setPicked(prev => { const n = new Set(prev); for (const id of ids) on ? n.add(id) : n.delete(id); return n; });
  const has = (id: string) => picked.has(id);
  return {
    selected, has, matching: matching.length,
    /** Ticked rows the current search / filter doesn't match. */
    hidden: selected.length - matching.filter(r => picked.has(r.$id)).length,
    set: (ids: string[]) => setPicked(new Set(ids)),
    selectMatching: () => mark(matching.map(r => r.$id), true),
    /** The "tick everything shown" box for the table head. */
    headBox: <input type="checkbox" className="block size-4 cursor-pointer" aria-label="Select all shown" checked={allShown} disabled={!shown.length}
      ref={el => { if (el) el.indeterminate = shownPicked > 0 && !allShown; }} onChange={() => mark(shown.map(r => r.$id), !allShown)} />,
    /** The first cell of a row. The whole cell ticks the box, so a near miss doesn't open the row. Shift ticks a range. */
    cell: (row: T, label: string) => (
      <td className="w-10 p-0" onClick={e => e.stopPropagation()}>
        <label className="flex cursor-pointer select-none items-center px-5 py-3.5">
          <input type="checkbox" className="size-4 cursor-pointer" aria-label={`Select ${label}`} checked={has(row.$id)} onChange={e => {
            const order = shown.map(r => r.$id), from = last.current ? order.indexOf(last.current) : -1, to = order.indexOf(row.$id);
            const range = (e.nativeEvent as MouseEvent).shiftKey && from >= 0;
            mark(range ? order.slice(Math.min(from, to), Math.max(from, to) + 1) : [row.$id], e.target.checked);
            last.current = row.$id;
          }} />
        </label>
      </td>
    ),
    rowClass: (id: string) => has(id) ? "bg-sage/40 hover:bg-sage/60" : "hover:bg-zinc-50",
  };
}
export type Selection<T extends Row> = ReturnType<typeof useSelection<T>>;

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

/** Runs a change on many records, with progress, a result message and undo. Only the ones that failed stay ticked. */
export function useBulkRun<T extends Row>(noun: string, sel: Pick<Selection<T>, "set">, onChanged: () => void, after?: () => Promise<unknown>) {
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<{ text: string; error?: string; undo?: () => void } | null>(null);
  const run = async (items: T[], fn: (item: T) => Promise<unknown>, done: string, undo?: (item: T) => Promise<unknown>) => {
    setResult(null); setProgress({ done: 0, total: items.length });
    const failed = await runAll(items, fn, n => setProgress({ done: n, total: items.length }));
    const bad = new Set(failed.map(f => f.item.$id));
    const ok = items.filter(i => !bad.has(i.$id));
    const errors = failed.length ? [`${plural(failed.length, noun)} failed and ${failed.length === 1 ? "is" : "are"} still selected: ${failed[0].error}`] : [];
    try { if (ok.length) await after?.(); } catch (e: any) { errors.push(e.message); }
    setResult({ text: ok.length ? `${done} ${plural(ok.length, noun)}.` : failed.length ? "" : "Nothing needed changing.", error: errors.join(" ") || undefined,
      undo: undo && ok.length ? () => { run(ok, undo, "Undone for"); } : undefined });
    setProgress(null); sel.set([...bad]); onChanged();
  };
  return { run, busy: !!progress, working: progress ? `${progress.done} of ${progress.total}` : "", result, setResult, setProgress };
}
export type BulkRun<T extends Row> = ReturnType<typeof useBulkRun<T>>;

/** The result message, and the bar with the action buttons (children) while something is ticked. */
export function BulkBar<T extends Row>({ sel, bulk, disabled, children }: { sel: Selection<T>; bulk: BulkRun<T>; disabled?: boolean; children: ReactNode }) {
  const { busy, result } = bulk, n = sel.selected.length;
  return (
    <>
      {result?.error && <div className="mb-3"><ErrorBox error={result.error} /></div>}
      {result?.text && (
        <div role="status" className="mb-3 flex flex-wrap items-center gap-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          <span className="flex-1">{result.text}</span>
          {result.undo && <button className="font-medium underline disabled:opacity-50" disabled={disabled || busy} onClick={result.undo}>Undo</button>}
          <button className="underline" onClick={() => bulk.setResult(null)}>Dismiss</button>
        </div>
      )}
      {(n > 0 || busy) && (
        <div role="toolbar" aria-label="Actions for selected rows" className="sticky top-16 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-3xl border border-zinc-200 bg-white p-2 [&_button]:whitespace-nowrap">
          <span className="px-3 text-sm font-medium" aria-live="polite">
            {busy ? `Working… ${bulk.working}. Keep this page open.` : `${n.toLocaleString()} selected`}
            {!busy && sel.hidden > 0 && <span className="font-normal text-zinc-500"> ({sel.hidden} not shown)</span>}
          </span>
          {!busy && n - sel.hidden < sel.matching && <button className="text-sm underline" onClick={sel.selectMatching}>Select all {sel.matching.toLocaleString()}</button>}
          {children}
          <Button variant="ghost" className="ml-auto" disabled={busy} onClick={() => sel.set([])}>Clear</Button>
        </div>
      )}
    </>
  );
}

/** Add or remove tags on the ticked records. */
export function TagsDialog<T extends Row & { tags?: string[] | null }>({ table, noun, selected, bulk, onClose }: {
  table: TableName; noun: string; selected: T[]; bulk: BulkRun<T>; onClose(): void;
}) {
  const [mode, setMode] = useState<"add" | "remove">("add");
  const [text, setText] = useState("");
  const tags = [...new Set(text.split(",").map(t => t.trim()).filter(Boolean))];
  const save = async () => {
    const lc = (t: string) => t.toLowerCase(), wanted = new Set(tags.map(lc));
    const next = (r: T) => {
      const have = r.tags ?? [], keys = new Set(have.map(lc));
      return mode === "add" ? [...have, ...tags.filter(t => !keys.has(lc(t)))] : have.filter(t => !wanted.has(lc(t)));
    };
    await bulk.run(selected.filter(r => next(r).length !== (r.tags ?? []).length), r => update(table, r.$id, { tags: next(r) } as any), "Updated tags on",
      r => update(table, r.$id, { tags: r.tags ?? [] } as any));
    onClose();
  };
  return (
    <Modal open title={`Tags on ${plural(selected.length, noun)}`} onClose={() => { if (!bulk.busy) onClose(); }}
      footer={<><Button disabled={bulk.busy} onClick={onClose}>Cancel</Button><Button variant="primary" loading={bulk.busy} disabled={!tags.length} onClick={save}>{bulk.busy ? bulk.working : mode === "add" ? "Add tags" : "Remove tags"}</Button></>}>
      <Field label="Action"><Select value={mode} onChange={e => setMode(e.target.value as "add" | "remove")}><option value="add">Add tags</option><option value="remove">Remove tags</option></Select></Field>
      <Field label="Tags" hint="Comma separated"><Input autoFocus value={text} onChange={e => setText(e.target.value)} placeholder="e.g. summer, sale" /></Field>
    </Modal>
  );
}

/** "Are you sure?" for a bulk action: says what happens and names the records. Closes once `onConfirm` is done. */
export function ConfirmDialog({ title, confirm, danger, bulk, names, extra, onConfirm, onClose, children }: {
  title: string; confirm: string; danger?: boolean; bulk: Pick<BulkRun<Row>, "busy" | "working">; names: string[]; extra?: ReactNode;
  onConfirm(): Promise<unknown>; onClose(): void; children: ReactNode;
}) {
  const MAX = 100;
  return (
    <Modal open title={title} onClose={() => { if (!bulk.busy) onClose(); }}
      footer={<><Button disabled={bulk.busy} onClick={onClose}>Cancel</Button>{extra}
        <Button variant={danger ? "danger" : "primary"} loading={bulk.busy} disabled={!names.length} onClick={async () => { await onConfirm(); onClose(); }}>{bulk.busy ? bulk.working : confirm}</Button></>}>
      <div className="space-y-3 text-sm">{children}</div>
      <ul className="max-h-48 list-disc overflow-y-auto pl-5 text-sm text-zinc-600">{names.slice(0, MAX).map((n, i) => <li key={i}>{n}</li>)}
        {names.length > MAX && <li>and {(names.length - MAX).toLocaleString()} more</li>}</ul>
    </Modal>
  );
}
