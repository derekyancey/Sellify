import { useState } from "react";
import { CheckCheck, CircleDollarSign, Mail, PackageOpen, Tag, Trash2 } from "lucide-react";
import { ops, remove, update } from "../../lib/data";
import { BulkBar, ConfirmDialog, TagsDialog, plural, useBulkRun, type Selection } from "../../lib/bulk";
import type { Order, Site } from "../../lib/types";
import { Button } from "../../components/ui";

const name = (o: Order) => `#${o.number} ${o.customerName}`;

/** The bar above the order list. Refunds move money, so they stay one at a time inside the order. */
export function OrderBulkActions({ site, sel, disabled, onChanged }: { site: Site; sel: Selection<Order>; disabled?: boolean; onChanged(): void }) {
  const selected = sel.selected;
  const [dialog, setDialog] = useState<"fulfil" | "receipts" | "tags" | "delete" | null>(null);
  const [notify, setNotify] = useState(false);
  const bulk = useBulkRun<Order>("order", sel, onChanged);
  const off = disabled || bulk.busy;
  const toFulfil = selected.filter(o => o.fulfillmentStatus === "unfulfilled" || o.fulfillmentStatus === "partial");
  const fulfilled = selected.filter(o => o.fulfillmentStatus === "fulfilled");
  const unpaid = selected.filter(o => o.financialStatus === "pending");
  const receipts = selected.filter(o => o.customerEmail && (o.financialStatus === "paid" || o.financialStatus === "partially_refunded"));
  const emailReady = site.emailStatus === "verified", canShip = emailReady && site.emailShipping !== false;
  const restoreFul = (o: Order) => update("orders", o.$id, { fulfillmentStatus: o.fulfillmentStatus });

  const fulfil = async () => {
    const emailing = canShip && notify, unsent: string[] = [];
    await bulk.run(toFulfil, async o => {
      await update("orders", o.$id, { fulfillmentStatus: "fulfilled" });
      // The order is fulfilled either way; a failed email is reported, not retried as a failed order.
      if (emailing && o.customerEmail) await ops("/email/order", { site, order: { ...o, fulfillmentStatus: "fulfilled" } }).catch(() => { unsent.push(`#${o.number}`); });
    }, "Marked fulfilled:", restoreFul);
    if (unsent.length) bulk.setResult(r => ({ text: r?.text ?? "", undo: r?.undo, error: [r?.error, `The shipping email failed for ${unsent.join(", ")}.`].filter(Boolean).join(" ") }));
  };

  return (
    <>
      <BulkBar sel={sel} bulk={bulk} disabled={disabled}>
        <Button disabled={off || !toFulfil.length} onClick={() => { if (canShip) { setNotify(false); setDialog("fulfil"); } else fulfil(); }}><CheckCheck className="size-4" />Mark fulfilled</Button>
        <Button disabled={off || !fulfilled.length} onClick={() => bulk.run(fulfilled, o => update("orders", o.$id, { fulfillmentStatus: "unfulfilled" }), "Marked unfulfilled:", restoreFul)}><PackageOpen className="size-4" />Mark unfulfilled</Button>
        <Button disabled={off || !unpaid.length} onClick={() => bulk.run(unpaid, o => update("orders", o.$id, { financialStatus: "paid" }), "Marked paid:", o => update("orders", o.$id, { financialStatus: o.financialStatus }))}><CircleDollarSign className="size-4" />Mark paid</Button>
        <Button disabled={off || !emailReady || !receipts.length} title={emailReady ? undefined : "Set up email in Store settings first"} onClick={() => setDialog("receipts")}><Mail className="size-4" />Resend receipts</Button>
        <Button disabled={off} onClick={() => setDialog("tags")}><Tag className="size-4" />Tags</Button>
        <Button className="!text-red-600" disabled={off} onClick={() => setDialog("delete")}><Trash2 className="size-4" />Delete</Button>
      </BulkBar>

      {dialog === "tags" && <TagsDialog table="orders" noun="order" selected={selected} bulk={bulk} onClose={() => setDialog(null)} />}
      {dialog === "fulfil" && (
        <ConfirmDialog title={`Mark ${plural(toFulfil.length, "order")} fulfilled?`} confirm="Mark fulfilled" bulk={bulk} names={toFulfil.map(name)} onConfirm={fulfil} onClose={() => setDialog(null)}>
          <label className="flex items-center gap-2"><input type="checkbox" checked={notify} onChange={e => setNotify(e.target.checked)} />Email each customer that their order has shipped</label>
        </ConfirmDialog>
      )}
      {dialog === "receipts" && (
        <ConfirmDialog title={`Email ${plural(receipts.length, "receipt")} again?`} confirm={`Send ${plural(receipts.length, "email")}`} bulk={bulk} names={receipts.map(o => `${name(o)} (${o.customerEmail})`)} onClose={() => setDialog(null)}
          onConfirm={() => bulk.run(receipts, o => ops("/email/receipt", { site, order: o }), "Resent the receipt for")}>
          <p>Each customer gets their receipt again, with working download links.{receipts.length < selected.length && ` ${plural(selected.length - receipts.length, "selected order")} without a payment or email address will be skipped.`}</p>
        </ConfirmDialog>
      )}
      {dialog === "delete" && (
        <ConfirmDialog danger title={`Delete ${plural(selected.length, "order")}?`} confirm={`Delete ${plural(selected.length, "order")}`} bulk={bulk} names={selected.map(name)} onClose={() => setDialog(null)}
          onConfirm={() => bulk.run(selected, o => remove("orders", o.$id).catch(e => { if (e?.code !== 404) throw e; }), "Deleted")}>
          <p>This can't be undone. The sales disappear from your Finance reports, and these customers' download links stop working. Nobody is refunded, and each customer's order count and amount spent stay as they are.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
