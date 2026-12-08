import { useState } from "react";
import { FileArchive, ImageOff, Plus, Upload } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useSort } from "../lib/useSort";
import { storeSlug, useSite, useStorePath } from "../context/Site";
import { list } from "../lib/data";
import { useAsync } from "../lib/useAsync";
import { money } from "../lib/format";
import { missingDeliverable, type Product } from "../lib/types";
import { buttonClass, Badge, Button, Card, ErrorBox, Input, Loading, PageHeader, Select, Table, Td } from "../components/ui";
import { downloadCsv } from "./Orders";
import { statusTone, variantsOf } from "./products/ProductEditor";

const priceLabel = (p: Product, currency: string) => {
  const ps = variantsOf(p).map(v => v.price); const lo = Math.min(...ps), hi = Math.max(...ps);
  return lo === hi ? money(lo, currency) : `${money(lo, currency)}–${money(hi, currency)}`;
};

export default function Products() {
  const { site } = useSite(); const s = site!;
  const sp = useStorePath();
  const { data, loading, error, reload } = useAsync(() => list("products", s.$id), [s.$id]);
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const noFile = (data ?? []).filter(missingDeliverable);
  const rows = (data ?? []).filter(p => (status === "all" || (status === "nofile" ? missingDeliverable(p) : p.status === status))
    && (!q || `${p.title} ${p.subtitle ?? ""} ${p.sku ?? ""} ${p.vendor ?? ""} ${(p.tags ?? []).join(" ")} ${variantsOf(p).map(v => v.sku).join(" ")}`.toLowerCase().includes(q.toLowerCase())));
  const sort = useSort(rows, {
    title: p => p.title, status: p => p.status, type: p => p.productType, price: p => Math.min(...variantsOf(p).map(v => v.price)),
    // untracked products (digital) have no stock count; they sort after tracked ones
    inventory: p => (p.tracksInventory === false ? null : p.inventory),
  }, { id: "products" });

  return (
    <>
      <PageHeader title="Products" subtitle={`${data?.length ?? 0} products`} actions={<>
        <Link to={sp("/import")} className={buttonClass()}><Upload className="size-4" />Import</Link>
        <Button onClick={() => downloadCsv(`${storeSlug(s)}-products.csv`, rows.flatMap(p => variantsOf(p).map(v => ({
          handle: p.handle ?? "", title: p.title, subtitle: p.subtitle ?? "", status: p.status, vendor: p.vendor ?? "", type: p.productType ?? "", tags: (p.tags ?? []).join(", "),
          variant: v.title, sku: v.sku ?? "", downloadFile: v.deliverableName || p.deliverableName || "", price: v.price, compareAtPrice: v.compareAtPrice ?? "", inventory: p.tracksInventory === false ? "not tracked" : v.inventory, image: p.imageUrl ?? "" }))))}>Export</Button>
        <Button variant="primary" onClick={() => nav(sp("/products/new"), { state: { ids: sort.rows.map(p => p.$id) } })}><Plus className="size-4" />Add product</Button>
      </>} />
      <Card>
        <div className="mb-3 flex flex-wrap gap-2">
          <Input placeholder="Search title, SKU, vendor, tag" value={q} onChange={e => setQ(e.target.value)} className="min-w-0 flex-1 sm:max-w-xs" />
          <Select value={status} onChange={e => setStatus(e.target.value)} className="w-40">
            {["all", "active", "unlisted", "draft", "archived"].map(x => <option key={x} value={x}>{x === "all" ? "All statuses" : x[0].toUpperCase() + x.slice(1)}</option>)}
            <option value="nofile">No download file ({noFile.length})</option>
          </Select>
        </div>
        {!loading && noFile.length > 0 && status !== "nofile" && (
          <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {noFile.length} of {data?.length} products have no download file yet. <button className="underline" onClick={() => setStatus("nofile")}>Show them</button>
          </p>
        )}
        {error && <ErrorBox error={error} />}
        {loading ? <Loading /> : (
          <Table head={["", sort.th("Product", "title"), sort.th("Status", "status"), "Download", sort.th("Inventory", "inventory"), sort.th("Type", "type"), sort.th("Price", "price")]} empty={!rows.length}>
            {sort.rows.map(p => {
              const vs = variantsOf(p);
              return (
                <tr key={p.$id} onClick={() => nav(sp(`/products/${p.$id}`), { state: { ids: sort.rows.map(x => x.$id) } })} className="cursor-pointer hover:bg-zinc-50">
                  <Td className="w-12">{p.imageUrl ? <img src={p.imageUrl} alt="" loading="lazy" className="size-9 rounded-md object-cover" /> : <div className="grid size-9 place-items-center rounded-md bg-zinc-100 text-zinc-400"><ImageOff className="size-4" /></div>}</Td>
                  <Td><Link to={sp(`/products/${p.$id}`)} state={{ ids: sort.rows.map(x => x.$id) }} onClick={e => e.stopPropagation()} className="font-medium hover:underline">{p.title}</Link>{p.subtitle && <div className="text-xs text-zinc-500">{p.subtitle}</div>}{vs.length > 1 && <div className="text-xs text-zinc-500">{vs.length} variants</div>}</Td>
                  <Td><Badge tone={statusTone(p.status)}>{p.status[0].toUpperCase() + p.status.slice(1)}</Badge></Td>
                  <Td>{missingDeliverable(p) ? <Badge tone="yellow">No download file</Badge>
                    : <span className="inline-flex max-w-48 items-center gap-1 truncate text-zinc-600" title={p.deliverableName ?? ""}><FileArchive className="size-4 shrink-0" />{p.deliverableName || (vs.length > 1 ? "Per variant" : "File attached")}</span>}</Td>
                  <Td>{p.tracksInventory === false ? <span className="text-zinc-500">Not tracked</span>
                    : <span className={p.inventory < 10 ? "font-medium text-red-600" : ""}>{p.inventory} in stock</span>}</Td>
                  <Td className="text-zinc-500">{p.productType || "–"}</Td>
                  <Td className="whitespace-nowrap tabular-nums">{priceLabel(p, s.currency)}</Td>
                </tr>
              );
            })}
          </Table>
        )}
      </Card>
    </>
  );
}
