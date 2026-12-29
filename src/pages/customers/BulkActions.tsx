import { useState } from "react";
import { MailCheck, MailX, Tag, Trash2 } from "lucide-react";
import { remove, update } from "../../lib/data";
import { BulkBar, ConfirmDialog, TagsDialog, plural, useBulkRun, type Selection } from "../../lib/bulk";
import type { Customer } from "../../lib/types";
import { Button } from "../../components/ui";

const name = (c: Customer) => c.email && c.email !== c.name ? `${c.name} (${c.email})` : c.name;

/** The bar above the customer list: what to do with the ticked customers. */
export function CustomerBulkActions({ sel, disabled, onChanged }: { sel: Selection<Customer>; disabled?: boolean; onChanged(): void }) {
  const selected = sel.selected;
  const [dialog, setDialog] = useState<"subscribe" | "tags" | "delete" | null>(null);
  const bulk = useBulkRun<Customer>("customer", sel, onChanged);
  const off = disabled || bulk.busy;
  const subscribed = selected.filter(c => c.acceptsMarketing);
  const candidates = selected.filter(c => !c.acceptsMarketing && c.email);
  // Someone who opted out is never re-subscribed in bulk; their own checkbox still can, one at a time.
  const canSubscribe = candidates.filter(c => !c.unsubscribedAt), optedOut = candidates.length - canSubscribe.length;
  const restore = (c: Customer) => update("customers", c.$id, { acceptsMarketing: !!c.acceptsMarketing, unsubscribedAt: c.unsubscribedAt ?? "" });

  return (
    <>
      <BulkBar sel={sel} bulk={bulk} disabled={disabled}>
        <Button disabled={off || !candidates.length} onClick={() => setDialog("subscribe")}><MailCheck className="size-4" />Subscribe</Button>
        <Button disabled={off || !subscribed.length} onClick={() => bulk.run(subscribed, c => update("customers", c.$id, { acceptsMarketing: false, unsubscribedAt: new Date().toISOString() }), "Unsubscribed", restore)}><MailX className="size-4" />Unsubscribe</Button>
        <Button disabled={off} onClick={() => setDialog("tags")}><Tag className="size-4" />Tags</Button>
        <Button className="!text-red-600" disabled={off} onClick={() => setDialog("delete")}><Trash2 className="size-4" />Delete</Button>
      </BulkBar>

      {dialog === "tags" && <TagsDialog table="customers" noun="customer" selected={selected} bulk={bulk} onClose={() => setDialog(null)} />}
      {dialog === "subscribe" && (
        <ConfirmDialog title={`Subscribe ${plural(canSubscribe.length, "customer")} to marketing email?`} confirm="They agreed, subscribe" bulk={bulk} names={canSubscribe.map(name)} onClose={() => setDialog(null)}
          onConfirm={() => bulk.run(canSubscribe, c => update("customers", c.$id, { acceptsMarketing: true, unsubscribedAt: "" }), "Subscribed", restore)}>
          <p>Only subscribe people who agreed to get marketing emails from this store.</p>
          {optedOut > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">{plural(optedOut, "customer")} unsubscribed before and will be skipped.</p>}
        </ConfirmDialog>
      )}
      {dialog === "delete" && (
        <ConfirmDialog danger title={`Delete ${plural(selected.length, "customer")}?`} confirm={`Delete ${plural(selected.length, "customer")}`} bulk={bulk} names={selected.map(name)} onClose={() => setDialog(null)}
          onConfirm={() => bulk.run(selected, c => remove("customers", c.$id).catch(e => { if (e?.code !== 404) throw e; }), "Deleted")}>
          <p>This can't be undone. Their orders and downloads are kept.</p>
          {selected.some(c => c.unsubscribedAt) && <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">Some of these people unsubscribed. Deleting them also forgets that, so a later import could subscribe them again.</p>}
        </ConfirmDialog>
      )}
    </>
  );
}
