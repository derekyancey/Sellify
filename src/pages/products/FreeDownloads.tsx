import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { storeSlug, useSite } from "../../context/Site";
import { list } from "../../lib/data";
import { useAsync } from "../../lib/useAsync";
import { SortTable, useSort } from "../../lib/useSort";
import { date, daysAgo, num, pct } from "../../lib/format";
import { byMonth, freeDownloads, personOf, type FreeProduct } from "../../lib/freeDownloads";
import { Badge, Button, Card, ErrorBox, Input, Loading, Modal, PageHeader, Select, Stat, Table, Td } from "../../components/ui";
import { downloadCsv } from "../Orders";

export default function FreeDownloads() {
  const { site } = useSite(); const s = site!;
  const { data, loading, error } = useAsync(async () => {
    const [products, orders, downloads] = await Promise.all([list("products", s.$id), list("orders", s.$id), list("downloads", s.$id)]);
    return freeDownloads(products, orders, downloads, daysAgo(30).toISOString());
  }, [s.$id]);
  const [only, setOnly] = useState("");
  const [open, setOpen] = useState<FreeProduct | null>(null);
  const rows = data?.products ?? [];
  const months = useMemo(() => byMonth(rows.filter(r => !only || r.key === only).flatMap(r => r.claims)), [data, only]);
  const exportAll = (rs: FreeProduct[], name: string) => downloadCsv(`${storeSlug(s)}-${name}.csv`, rs.flatMap(r => r.claims.map(c => ({
    product: r.title, name: c.name, email: c.email, date: c.at, order: c.number, timesDownloaded: c.opened ?? "unknown" }))));

  return (
    <>
      <PageHeader title="Free downloads" subtitle="Who got your free products, on Shopify and here"
        actions={<Button disabled={!data?.total} onClick={() => exportAll(rows, "free-downloads")}>Export</Button>} />
      {error && <ErrorBox error={error} />}
      {loading || !data ? !error && <Loading /> : <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat lead label="People" value={num(data.people)} sub="counted once each, by email" />
          <Stat label="Free downloads" value={num(data.total)} sub={`across ${rows.length} ${rows.length === 1 ? "product" : "products"}`} />
          <Stat label="Last 30 days" value={num(rows.reduce((t, r) => t + r.last30, 0))} sub="free downloads" />
          <Stat label="Went on to buy" value={num(data.bought)} sub={data.people ? `${pct(data.bought / data.people)} of them` : undefined} />
        </div>
        <Card title="Free downloads by month" className="mt-4" actions={
          <Select value={only} onChange={e => setOnly(e.target.value)} className="w-56" aria-label="Product">
            <option value="">All free products</option>{rows.map(r => <option key={r.key} value={r.key}>{r.title}</option>)}
          </Select>}>
          <div className="h-56">
            <ResponsiveContainer>
              <BarChart data={months} margin={{ left: -20, right: 8, top: 8 }}>
                <CartesianGrid stroke="#eff2f0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#5f6368" }} tickLine={false} axisLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#5f6368" }} tickLine={false} axisLine={false} />
                <Tooltip cursor={{ fill: "#eff2f0" }} labelFormatter={(_, p) => p?.[0]?.payload.full ?? ""} formatter={v => [num(Number(v)), "Free downloads"]} />
                <Bar dataKey="downloads" fill="var(--color-brand-500)" radius={[4, 4, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="By product" className="mt-4">
          <SortTable rows={rows} id="free-downloads" empty={!rows.length} cols={[
            { label: "Product", get: r => r.title }, { label: "People", get: r => r.people }, { label: "Downloads", get: r => r.claims.length },
            { label: "Last 30 days", get: r => r.last30 }, { label: "Latest", get: r => r.lastAt }]}>
            {rs => rs.map(r => (
              <tr key={r.key} onClick={() => setOpen(r)} className="cursor-pointer hover:bg-zinc-50">
                <Td><button className="text-left font-medium hover:underline">{r.title}</button>{!r.product && <span className="ml-2"><Badge>deleted</Badge></span>}
                  {r.product && r.product.price > 0 && <span className="ml-2"><Badge>not free now</Badge></span>}{r.product?.subtitle && <div className="text-xs text-zinc-500">{r.product.subtitle}</div>}</Td>
                <Td className="font-medium tabular-nums">{num(r.people)}</Td><Td className="tabular-nums">{num(r.claims.length)}</Td>
                <Td className="tabular-nums">{num(r.last30)}</Td><Td className="text-zinc-500">{r.lastAt ? date(r.lastAt) : "–"}</Td>
              </tr>
            ))}
          </SortTable>
          <p className="mt-3 text-xs text-zinc-500">A download counts when someone checks out with a free product. Click a product to see who.</p>
        </Card>
      </>}
      {open && <People product={open} onClose={() => setOpen(null)} onExport={() => exportAll([open], `${storeSlugOf(open.title)}-downloads`)} />}
    </>
  );
}
const storeSlugOf = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "product";

function People({ product, onClose, onExport }: { product: FreeProduct; onClose(): void; onExport(): void }) {
  const [q, setQ] = useState("");
  const [max, setMax] = useState(100);
  // one line per person: their latest download, and how often they took it
  const people = useMemo(() => {
    const m = new Map<string, { id: string; name: string; email: string; at: string; times: number; opened: number | null }>();
    for (const c of product.claims) {
      const id = personOf(c), p = m.get(id);
      if (!p) m.set(id, { id, name: c.name, email: c.email, at: c.at, times: 1, opened: c.opened });
      else { p.times++; if (c.opened !== null) p.opened = (p.opened ?? 0) + c.opened; }
    }
    return [...m.values()];
  }, [product]);
  const rows = people.filter(p => `${p.name} ${p.email}`.toLowerCase().includes(q.trim().toLowerCase()));
  const sort = useSort(rows, { name: p => p.name, email: p => p.email, at: p => p.at, opened: p => p.opened });
  return (
    <Modal open wide title={`${product.title}: ${num(people.length)} ${people.length === 1 ? "person" : "people"}`} onClose={onClose} footer={<><Button disabled={!people.length} onClick={onExport}>Export</Button><Button variant="primary" onClick={onClose}>Done</Button></>}>
      <Input placeholder="Search name or email" value={q} onChange={e => setQ(e.target.value)} />
      <div className="max-h-[50vh] overflow-y-auto px-4">
        <Table head={[sort.th("Name", "name"), sort.th("Email", "email"), sort.th("Latest", "at"), sort.th("File opened", "opened")]} empty={!rows.length}>
          {sort.rows.slice(0, max).map(p => (
            <tr key={p.id}><Td className="font-medium">{p.name}{p.times > 1 && <span className="ml-1 text-xs font-normal text-zinc-500">got it {p.times} times</span>}</Td><Td className="text-zinc-500">{p.email || "–"}</Td><Td>{date(p.at)}</Td>
              <Td>{p.opened === null ? <span className="text-zinc-400">Unknown</span> : p.opened ? "Yes" : "Not yet"}</Td></tr>
          ))}
        </Table>
        {rows.length > max && <Button className="my-3 w-full" onClick={() => setMax(max + 200)}>Show more ({num(rows.length - max)} left)</Button>}
      </div>
      <p className="text-xs text-zinc-500">“Unknown” is an order from before Yancey: Shopify's export doesn't say whether the file was opened.</p>
    </Modal>
  );
}
