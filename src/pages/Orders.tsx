import { fullTitle, orderDate } from "../lib/types";
import { useSort } from "../lib/useSort";
import { useSelection } from "../lib/bulk";
import { OrderBulkActions } from "./orders/BulkActions";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Download, Mail, Plus, Trash2, Upload } from "lucide-react";
import { storeSlug, useSite, useStorePath } from "../context/Site";
import { createOrder, list, ops, update } from "../lib/data";
import { useAsync } from "../lib/useAsync";
import { date, dateTime, money } from "../lib/format";
import type { Address, FinancialStatus, FulfillmentStatus, LineItem, Order, PaymentProvider } from "../lib/types";
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Modal, PageHeader, Select, Table, Td, cx } from "../components/ui";

const label = (s: string) => (s[0].toUpperCase() + s.slice(1)).replace(/_/g, " ");
export const FinStatus = ({ s }: { s: FinancialStatus }) =>
  <Badge tone={s === "paid" ? "green" : s === "pending" || s === "partially_refunded" ? "yellow" : "gray"}>{label(s)}</Badge>;
export const FulStatus = ({ s }: { s: FulfillmentStatus }) =>
  <Badge tone={s === "fulfilled" ? "gray" : s === "unfulfilled" || s === "partial" ? "yellow" : "red"}>{label(s)}</Badge>;
const addressLines = (a?: Address | null) => !a ? [] : [a.name, a.company, a.address1, a.address2,
  [a.city, a.provinceCode || a.province, a.zip].filter(Boolean).join(" "), a.country || a.countryCode, a.phone].filter(Boolean) as string[];

const providerLabel: Record<PaymentProvider, string> = { stripe: "Stripe", paypal: "PayPal", manual: "Manual", shopify: "Shopify (imported)" };
export const paymentLink = (o: Order) =>
  o.paymentProvider === "stripe" && o.paymentRef ? `https://dashboard.stripe.com/payments/${o.paymentRef}`
  : o.paymentProvider === "paypal" && o.paymentRef ? `https://www.paypal.com/activity/payment/${o.paymentRef}` : null;

const filters = {
  all: () => true,
  unfulfilled: (o: Order) => o.fulfillmentStatus === "unfulfilled",
  unpaid: (o: Order) => o.financialStatus === "pending",
  refunded: (o: Order) => o.financialStatus === "refunded",
} as const;
type FilterKey = keyof typeof filters;

export function downloadCsv(name: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const keys = Object.keys(rows[0]);
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = [keys.join(","), ...rows.map(r => keys.map(k => esc(r[k])).join(","))].join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = name; a.click();
}

const isDraft = (o: Order) => o.financialStatus === "pending" && (o.paymentProvider ?? "manual") === "manual";

export default function Orders({ drafts = false }: { drafts?: boolean }) {
  const { site } = useSite(); const s = site!;
  const sp = useStorePath();
  const [params, setParams] = useSearchParams();
  const filter = drafts ? "all" : (params.get("filter") as FilterKey) || "all";
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<Order | null>(null);
  const [creating, setCreating] = useState(false);
  const { data: all, loading, error, reload } = useAsync(() => list("orders", s.$id), [s.$id]);
  const data = useMemo(() => all && (drafts ? all.filter(isDraft) : all), [all, drafts]);

  const rows = useMemo(() => (data ?? []).filter(filters[filter]).filter(o =>
    !q || `#${o.number} ${o.customerName} ${o.customerEmail}`.toLowerCase().includes(q.toLowerCase())), [data, filter, q]);
  const sort = useSort(rows, {
    number: o => o.number, date: o => orderDate(o), customer: o => o.customerName, payment: o => o.financialStatus,
    fulfillment: o => o.fulfillmentStatus, items: o => o.items.reduce((t, i) => t + i.quantity, 0), total: o => o.total,
  }, { id: drafts ? "draft-orders" : "orders" });
  const sel = useSelection(data ?? [], rows, sort.rows);

  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notifyShip, setNotifyShip] = useState(true);
  const [tracking, setTracking] = useState("");
  const canEmail = s.emailStatus === "verified" && s.emailShipping !== false;
  const fulfil = async (o: Order) => {
    await setStatus(o, { fulfillmentStatus: "fulfilled" });
    if (canEmail && notifyShip && o.customerEmail) {
      try { await ops("/email/order", { site: s, order: o, tracking: tracking.trim() || undefined }); }
      catch (e: any) { setActionError(`Order marked fulfilled, but the shipping email failed: ${e.message}`); }
    }
    setTracking("");
  };
  const setStatus = async (o: Order, patch: Partial<Order>) => {
    setBusy(true); setActionError(null);
    try { const next = await update("orders", o.$id, patch); setSelected(next); reload(); }
    catch (e: any) { setActionError(e.message); } finally { setBusy(false); }
  };
  const [notice, setNotice] = useState<string | null>(null);
  const canReceipt = s.emailStatus === "verified";
  const resendReceipt = async (o: Order) => {
    if (!confirm(`Email the receipt${o.items.length ? " and download links" : ""} for order #${o.number} to ${o.customerEmail} again?`)) return;
    setBusy(true); setActionError(null); setNotice(null);
    try {
      const res = await ops("/email/receipt", { site: s, order: o });
      setNotice(`Receipt sent to ${res.to}${res.links ? ` with ${res.links} download link${res.links > 1 ? "s" : ""}` : ""}.`
        + (res.usedUp?.length ? ` No link for ${res.usedUp.join(", ")}: its downloads are used up.` : ""));
    } catch (e: any) { setActionError(e.message); } finally { setBusy(false); }
  };
  const refund = async (o: Order) => {
    const auto = (o.paymentProvider === "stripe" || o.paymentProvider === "paypal") && o.paymentRef;
    const msg = auto ? `Refund ${money(o.total, s.currency)} to ${o.customerName} through ${providerLabel[o.paymentProvider!]}?`
      : o.paymentProvider === "shopify" ? "Mark this order refunded in Yancey? It was paid through Shopify, so issue the refund in your Shopify admin."
      : "Mark this order refunded? Issue the refund yourself — it wasn't paid through Stripe or PayPal.";
    if (!confirm(msg)) return;
    if (auto) {
      setBusy(true); setActionError(null);
      try { await ops("/payments/refund", { provider: o.paymentProvider, paymentRef: o.paymentRef, currency: s.currency }); }
      catch (e: any) { setActionError(e.message); setBusy(false); return; }
    }
    await setStatus(o, { financialStatus: "refunded" });
  };

  return (
    <>
      <PageHeader title={drafts ? "Draft orders" : "Orders"} subtitle={drafts ? "Manual orders waiting for payment. Mark them paid once you've been paid." : `${data?.length ?? 0} total`} actions={<>
        {!drafts && <Link to={sp("/import")} className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-zinc-50"><Upload className="size-4" />Import</Link>}
        <Button onClick={() => downloadCsv(`${storeSlug(s)}-orders.csv`, (sel.selected.length ? sel.selected : rows).map(o => ({ order: o.number, date: orderDate(o), customer: o.customerName, email: o.customerEmail, total: o.total, payment: o.financialStatus, provider: o.paymentProvider ?? "manual", paymentRef: o.paymentRef ?? "", fulfillment: o.fulfillmentStatus, items: o.items.map(i => `${i.quantity}x ${i.title}`).join("; ") })))}><Download className="size-4" />{sel.selected.length ? `Export ${sel.selected.length} selected` : "Export"}</Button>
        <Button variant="primary" onClick={() => setCreating(true)}><Plus className="size-4" />{drafts ? "Create draft" : "Create order"}</Button>
      </>} />
      <Card>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {!drafts && <div className="flex rounded-lg bg-zinc-100 p-0.5 text-sm">
            {(Object.keys(filters) as FilterKey[]).map(k => (
              <button key={k} onClick={() => setParams(k === "all" ? {} : { filter: k })}
                className={cx("rounded-md px-3 py-1 capitalize", filter === k ? "bg-white shadow-sm font-medium" : "text-zinc-600")}>{k}</button>
            ))}
          </div>}
          <Input placeholder="Search orders" value={q} onChange={e => setQ(e.target.value)} className="sm:ml-auto sm:max-w-xs" />
        </div>
        {error && <ErrorBox error={error} />}
        <OrderBulkActions key={`${s.$id}${drafts}`} site={s} sel={sel} disabled={loading || busy} onChanged={reload} />
        {loading ? <Loading /> : (
          <Table head={[sel.headBox, sort.th("Order", "number"), sort.th("Date", "date"), sort.th("Customer", "customer"), sort.th("Payment", "payment"),
            sort.th("Fulfillment", "fulfillment"), sort.th("Items", "items"), sort.th("Total", "total")]} empty={!rows.length}>
            {sort.rows.map(o => (
              <tr key={o.$id} onClick={() => setSelected(o)} className={`cursor-pointer ${sel.rowClass(o.$id)}`}>
                {sel.cell(o, `order #${o.number}`)}
                <Td className="font-medium">#{o.number}</Td><Td>{date(orderDate(o))}</Td><Td>{o.customerName}</Td>
                <Td><FinStatus s={o.financialStatus} /> <span className="ml-1 text-xs text-zinc-500">{providerLabel[o.paymentProvider ?? "manual"]}</span></Td><Td><FulStatus s={o.fulfillmentStatus} /></Td>
                <Td>{o.items.reduce((t, i) => t + i.quantity, 0)}</Td><Td className="tabular-nums">{money(o.total, s.currency)}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <Modal open={!!selected} onClose={() => { setSelected(null); setActionError(null); setNotice(null); }} title={selected ? `Order #${selected.number}` : ""}
        footer={selected && <>
          {canReceipt && selected.customerEmail && (selected.financialStatus === "paid" || selected.financialStatus === "partially_refunded") &&
            <Button variant="ghost" disabled={busy} onClick={() => resendReceipt(selected)}><Mail className="size-4" />Resend receipt</Button>}
          {selected.financialStatus === "pending" && <Button disabled={busy} onClick={() => setStatus(selected, { financialStatus: "paid" })}>Mark as paid</Button>}
          {selected.financialStatus === "paid" && <Button variant="ghost" disabled={busy} onClick={() => refund(selected)}>Refund</Button>}
          {selected.fulfillmentStatus === "unfulfilled" && <Button variant="primary" loading={busy} onClick={() => fulfil(selected)}>Mark fulfilled</Button>}
        </>}>
        {selected && <>
          {actionError && <ErrorBox error={actionError} />}
          {notice && <div className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{notice}</div>}
          <div className="flex flex-wrap items-center gap-2"><FinStatus s={selected.financialStatus} /><FulStatus s={selected.fulfillmentStatus} /><span className="text-sm text-zinc-500">{dateTime(orderDate(selected))}</span></div>
          <div className="text-sm text-zinc-600">Paid via <strong>{providerLabel[selected.paymentProvider ?? "manual"]}</strong>
            {paymentLink(selected) && <> · <a className="underline" href={paymentLink(selected)!} target="_blank" rel="noreferrer">view payment</a></>}</div>
          <div className="text-sm"><div className="font-medium">{selected.customerName}</div><div className="text-zinc-500">{selected.customerEmail}</div></div>
          {selected.fulfillmentStatus === "unfulfilled" && (canEmail ? (
            <div className="space-y-2 rounded-lg bg-zinc-50 p-3 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={notifyShip} onChange={e => setNotifyShip(e.target.checked)} />Email {selected.customerEmail || "the customer"} when marked fulfilled</label>
              {notifyShip && <Input placeholder="Tracking number or link (optional)" value={tracking} onChange={e => setTracking(e.target.value)} />}
            </div>
          ) : <p className="text-xs text-zinc-500">Shipping emails are off. <Link className="underline" to={sp("/settings#email")}>Set up email</Link> to notify customers.</p>)}
          <ul className="divide-y divide-zinc-100 rounded-lg border border-zinc-200 text-sm">
            {selected.items.map((li, i) => <li key={i} className="flex justify-between gap-2 px-3 py-2"><span>{li.quantity} × {li.title}{li.sku && <span className="ml-1 text-xs text-zinc-400">{li.sku}</span>}</span><span className="tabular-nums">{money(li.price * li.quantity, s.currency)}</span></li>)}
            {selected.subtotal != null && selected.subtotal !== selected.total && <li className="flex justify-between px-3 py-1.5 text-zinc-600"><span>Subtotal</span><span className="tabular-nums">{money(selected.subtotal, s.currency)}</span></li>}
            {!!selected.discountAmount && <li className="flex justify-between px-3 py-1.5 text-zinc-600"><span>Discount{selected.discountCode ? ` (${selected.discountCode})` : ""}</span><span className="tabular-nums">−{money(selected.discountAmount, s.currency)}</span></li>}
            {!!selected.shippingTotal && <li className="flex justify-between px-3 py-1.5 text-zinc-600"><span>Shipping</span><span className="tabular-nums">{money(selected.shippingTotal, s.currency)}</span></li>}
            {!!selected.taxTotal && <li className="flex justify-between px-3 py-1.5 text-zinc-600"><span>Tax</span><span className="tabular-nums">{money(selected.taxTotal, s.currency)}</span></li>}
            <li className="flex justify-between px-3 py-2 font-semibold"><span>Total</span><span>{money(selected.total, s.currency)}</span></li>
            {!!selected.refundedAmount && <li className="flex justify-between px-3 py-1.5 text-red-700"><span>Refunded</span><span className="tabular-nums">−{money(selected.refundedAmount, s.currency)}</span></li>}
          </ul>
          {(addressLines(selected.billingAddress).length > 0 || selected.externalId) && (
            <div className="grid gap-3 text-sm sm:grid-cols-2">
              {addressLines(selected.billingAddress).length > 0 && <div><div className="text-xs font-medium uppercase text-zinc-500">Billing address</div>{addressLines(selected.billingAddress).map((l, i) => <div key={i}>{l}</div>)}</div>}
              {selected.source === "shopify" && <div><div className="text-xs font-medium uppercase text-zinc-500">Imported from Shopify</div>
                <div>Order ID {selected.externalId}</div>{selected.paymentMethod && <div>Paid with {selected.paymentMethod}</div>}
                {selected.cancelledAt && <div className="text-red-700">Cancelled {dateTime(selected.cancelledAt)}</div>}
                {!!selected.tags?.length && <div className="text-xs text-zinc-500">Tags: {selected.tags.join(", ")}</div>}</div>}
            </div>
          )}
        </>}
      </Modal>

      {creating && <CreateOrder draft={drafts} onClose={() => setCreating(false)} onCreated={() => { setCreating(false); reload(); }} />}
    </>
  );
}

function CreateOrder({ onClose, onCreated, draft }: { onClose(): void; onCreated(): void; draft?: boolean }) {
  const { site } = useSite(); const s = site!;
  const refs = useAsync(async () => ({ products: await list("products", s.$id), customers: await list("customers", s.$id) }), [s.$id]);
  const [customerId, setCustomerId] = useState("");
  const [items, setItems] = useState<LineItem[]>([]);
  const [paid, setPaid] = useState(!draft);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const total = items.reduce((t, i) => t + i.price * i.quantity, 0);

  const add = (pid: string) => {
    const p = refs.data?.products.find(p => p.$id === pid); if (!p) return;
    setItems(it => it.some(i => i.productId === pid) ? it.map(i => i.productId === pid ? { ...i, quantity: i.quantity + 1 } : i)
      : [...it, { productId: p.$id, title: fullTitle(p), price: p.price, quantity: 1 }]);
  };
  const save = async () => {
    const c = refs.data?.customers.find(c => c.$id === customerId);
    if (!c || !items.length) { setErr("Choose a customer and at least one product."); return; }
    setBusy(true);
    try {
      await createOrder(s.$id, { customerId: c.$id, customerName: c.name, customerEmail: c.email ?? "", items, total,
        financialStatus: paid ? "paid" : "pending", fulfillmentStatus: "unfulfilled", paymentProvider: "manual" });
      onCreated();
    } catch (e: any) { setErr(e.message); setBusy(false); }
  };

  return (
    <Modal open title="Create order" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={save}>Create order</Button></>}>
      {refs.loading ? <Loading /> : <>
        {err && <ErrorBox error={err} />}
        <Field label="Customer">
          <Select value={customerId} onChange={e => setCustomerId(e.target.value)}>
            <option value="">Choose…</option>
            {refs.data!.customers.map(c => <option key={c.$id} value={c.$id}>{c.name} ({c.email})</option>)}
          </Select>
        </Field>
        <Field label="Add product">
          <Select value="" onChange={e => add(e.target.value)}>
            <option value="">Choose…</option>
            {refs.data!.products.filter(p => p.status === "active").map(p => <option key={p.$id} value={p.$id}>{fullTitle(p)} — {money(p.price, s.currency)} ({p.inventory} in stock)</option>)}
          </Select>
        </Field>
        {items.length > 0 && (
          <ul className="divide-y divide-zinc-100 rounded-lg border border-zinc-200 text-sm">
            {items.map(li => (
              <li key={li.productId} className="flex items-center gap-2 px-3 py-2">
                <span className="flex-1">{li.title}</span>
                <Input type="number" min={1} value={li.quantity} className="w-16"
                  onChange={e => setItems(it => it.map(i => i.productId === li.productId ? { ...i, quantity: Math.max(1, +e.target.value) } : i))} />
                <button onClick={() => setItems(it => it.filter(i => i.productId !== li.productId))} className="p-1 text-zinc-400 hover:text-red-600" aria-label="Remove"><Trash2 className="size-4" /></button>
              </li>
            ))}
            <li className="flex justify-between px-3 py-2 font-semibold"><span>Total</span><span>{money(total, s.currency)}</span></li>
          </ul>
        )}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={paid} onChange={e => setPaid(e.target.checked)} />Payment received</label>
      </>}
    </Modal>
  );
}
