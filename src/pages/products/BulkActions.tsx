import { useState } from "react";
import { Archive, Eye, FolderPlus, Link2, PencilLine, Tag, Trash2 } from "lucide-react";
import { list, remove, update } from "../../lib/data";
import { BulkBar, ConfirmDialog, TagsDialog, plural, useBulkRun, type Selection } from "../../lib/bulk";
import { isSmart, syncCollections } from "../../lib/collections";
import { fullTitle, type Collection, type Product, type ProductStatus } from "../../lib/types";
import { Button, Field, Modal, Select } from "../../components/ui";

const STATUS_ACTIONS: { status: ProductStatus; label: string; done: string; hint: string; icon: typeof Eye }[] = [
  { status: "active", label: "List", done: "Listed", hint: "Visible in the store and for sale", icon: Eye },
  { status: "unlisted", label: "Unlist", done: "Unlisted", hint: "Hidden from the store, still for sale by link", icon: Link2 },
  { status: "draft", label: "Set as draft", done: "Set as draft:", hint: "Hidden and not for sale", icon: PencilLine },
  { status: "archived", label: "Archive", done: "Archived", hint: "Retired: hidden and not for sale, but kept", icon: Archive },
];

/** The bar above the product list: what to do with the ticked products. */
export function BulkActions({ siteId, sel, products, collections, disabled, onChanged }: {
  siteId: string; sel: Selection<Product>; products: Product[]; collections: Collection[]; disabled?: boolean; onChanged(): void;
}) {
  const selected = sel.selected;
  const [dialog, setDialog] = useState<"tags" | "collections" | "delete" | null>(null);
  const [colMode, setColMode] = useState<"add" | "remove">("add");
  const [colId, setColId] = useState("");
  const bulk = useBulkRun<Product>("product", sel, onChanged, () => syncCollections(siteId).catch(e => { throw new Error(`Collections weren't refreshed: ${e.message}`); }));
  const { busy } = bulk;
  const manual = collections.filter(c => !isSmart(c));
  const ids = new Set(selected.map(p => p.$id));
  const close = () => { if (!busy) setDialog(null); };

  const setStatus = (a: typeof STATUS_ACTIONS[number]) =>
    bulk.run(selected.filter(p => p.status !== a.status), p => update("products", p.$id, { status: a.status }), a.done, p => update("products", p.$id, { status: p.status }));

  // One write to the collection, not one per product.
  const saveCollection = async () => {
    bulk.setResult(null); bulk.setProgress({ done: 0, total: 1 });
    try {
      const col = (await list("collections", siteId)).find(c => c.$id === colId);
      if (!col) throw new Error("That collection no longer exists.");
      const have = col.productIds ?? [];
      const next = colMode === "add" ? [...have, ...selected.map(p => p.$id).filter(id => !have.includes(id))] : have.filter(id => !ids.has(id));
      if (next.length !== have.length) { await update("collections", col.$id, { productIds: next }); await syncCollections(siteId); }
      bulk.setResult({ text: `${colMode === "add" ? "Added" : "Removed"} ${plural(Math.abs(next.length - have.length), "product")} ${colMode === "add" ? "to" : "from"} ${col.title}.` });
      sel.set([]); onChanged();
    } catch (e: any) { bulk.setResult({ text: "", error: e.message }); }
    bulk.setProgress(null); setDialog(null);
  };

  const bundles = products.filter(b => !ids.has(b.$id) && b.bundleProductIds?.some(id => ids.has(id)));
  const archive = STATUS_ACTIONS.find(a => a.status === "archived")!;

  return (
    <>
      <BulkBar sel={sel} bulk={bulk} disabled={disabled}>
        {STATUS_ACTIONS.map(a => (
          <Button key={a.status} title={a.hint} disabled={disabled || busy || selected.every(p => p.status === a.status)} onClick={() => setStatus(a)}><a.icon className="size-4" />{a.label}</Button>
        ))}
        <Button disabled={disabled || busy} onClick={() => setDialog("tags")}><Tag className="size-4" />Tags</Button>
        <Button disabled={disabled || busy || !manual.length} title={manual.length ? undefined : "Create a manual collection first"}
          onClick={() => { setColId(manual[0].$id); setDialog("collections"); }}><FolderPlus className="size-4" />Collection</Button>
        <Button className="!text-red-600" disabled={disabled || busy} onClick={() => setDialog("delete")}><Trash2 className="size-4" />Delete</Button>
      </BulkBar>

      {dialog === "tags" && <TagsDialog table="products" noun="product" selected={selected} bulk={bulk} onClose={() => setDialog(null)} />}

      <Modal open={dialog === "collections"} title={`Collection for ${plural(selected.length, "product")}`} onClose={close}
        footer={<><Button disabled={busy} onClick={close}>Cancel</Button><Button variant="primary" loading={busy} disabled={!colId} onClick={saveCollection}>{colMode === "add" ? "Add to collection" : "Remove from collection"}</Button></>}>
        <Field label="Action"><Select value={colMode} onChange={e => setColMode(e.target.value as "add" | "remove")}><option value="add">Add to a collection</option><option value="remove">Remove from a collection</option></Select></Field>
        <Field label="Collection" hint="Smart collections fill themselves from their conditions, so they aren't listed."><Select value={colId} onChange={e => setColId(e.target.value)}>{manual.map(c => <option key={c.$id} value={c.$id}>{c.title}</option>)}</Select></Field>
      </Modal>

      {dialog === "delete" && (
        <ConfirmDialog danger title={`Delete ${plural(selected.length, "product")}?`} confirm={`Delete ${plural(selected.length, "product")}`} bulk={bulk} names={selected.map(fullTitle)} onClose={() => setDialog(null)}
          onConfirm={() => bulk.run(selected, p => remove("products", p.$id).catch(e => { if (e?.code !== 404) throw e; }), "Deleted")}
          extra={<Button disabled={busy || selected.every(p => p.status === "archived")} onClick={async () => { await setStatus(archive); setDialog(null); }}>Archive instead</Button>}>
          <p>This can't be undone. Customers who already bought these products will no longer be able to download their files. Archiving takes products off sale and keeps those downloads working.</p>
          {bundles.length > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">Some of these are included in {bundles.map(fullTitle).join(", ")}, which will stop delivering them.</p>}
        </ConfirmDialog>
      )}
    </>
  );
}
