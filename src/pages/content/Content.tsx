import { useState } from "react";
import { Download, Plus, Search } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useSite, useStorePath } from "../../context/Site";
import { list, ops } from "../../lib/data";
import { date } from "../../lib/format";
import { useAsync } from "../../lib/useAsync";
import { Badge, Button, Card, ErrorBox, Input, Loading, PageHeader, Select, Table, Td } from "../../components/ui";
import { blogsOf, contentBase, isArticle, pathOf, type Kind } from "./ContentEditor";

/** Blog posts (/blogs/{blog}/{handle}) and pages (/pages/{handle}): the same URLs as on Shopify. */
export default function Content({ kind }: { kind: Kind }) {
  const { site } = useSite(); const s = site!;
  const { data, loading, error, reload } = useAsync(() => list(kind, s.$id), [s.$id, kind]);
  const [q, setQ] = useState("");
  const [blog, setBlog] = useState("all");
  const sp = useStorePath(); const nav = useNavigate();
  const base = contentBase(kind);
  const [importing, setImporting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const label = kind === "articles" ? "Blog posts" : "Pages";
  const blogs = blogsOf(data ?? []);
  const rows = (data ?? []).filter(r => (blog === "all" || (isArticle(r) && r.blogHandle === blog))
    && (!q || r.title.toLowerCase().includes(q.toLowerCase()) || r.handle.includes(q.toLowerCase())))
    .sort((a, b) => (b.publishedAt ?? b.$createdAt).localeCompare(a.publishedAt ?? a.$createdAt));

  const importShopify = async () => {
    if (!s.shopifyDomain) { setErr("Add your Shopify store's domain under Content → URL redirects first."); return; }
    setImporting(true); setErr(null); setMsg(null);
    try {
      const r = await ops<any>("/import/content", { siteId: s.$id, shopifyDomain: s.shopifyDomain, kind });
      setMsg(`Imported ${r.written} of ${r.found} ${label.toLowerCase()} from ${s.shopifyDomain}, keeping their URLs.` +
        (r.problems?.length ? ` ${r.problems.map((p: any) => `${p.key}: ${p.error}`).join(" ")}` : ""));
      await reload();
    } catch (e: any) { setErr(e.message); } finally { setImporting(false); }
  };
  return (
    <>
      <PageHeader title={label} subtitle={kind === "articles"
        ? <>Posts live at <code>/blogs/{"{blog}"}/{"{handle}"}</code>, the same URLs as on Shopify. Storefronts read them with <code>Yancey.blog()</code> and <code>Yancey.article()</code>.</>
        : <>Pages live at <code>/pages/{"{handle}"}</code>, the same URLs as on Shopify. Storefronts read them with <code>Yancey.page()</code>.</>}
        actions={<>
          <Button loading={importing} onClick={importShopify} title={s.shopifyDomain ? `From ${s.shopifyDomain}` : "Set the Shopify domain on URL redirects first"}><Download className="size-4" />Import from Shopify</Button>
          <Button variant="primary" onClick={() => nav(sp(`${base}/new`), { state: { ids: rows.map(x => x.$id) } })}><Plus className="size-4" />{kind === "articles" ? "Create post" : "Create page"}</Button>
        </>} />
      {err && <div className="mb-4"><ErrorBox error={err} /></div>}
      {msg && <p className="mb-4 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-900">{msg}</p>}
      <Card>
        {error && <ErrorBox error={error} hint="If the table is missing, re-run appwrite/setup.py." />}
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Search className="size-4 text-zinc-400" /><Input placeholder="Search by title or handle" value={q} onChange={e => setQ(e.target.value)} className="max-w-xs" />
          {kind === "articles" && blogs.length > 1 && <Select value={blog} onChange={e => setBlog(e.target.value)} className="w-48">
            <option value="all">All blogs</option>{blogs.map(([h, t]) => <option key={h} value={h}>{t} (/blogs/{h})</option>)}</Select>}
        </div>
        {loading ? <Loading /> : (
          <Table head={["Title", "URL", ...(kind === "articles" ? ["Blog"] : []), "Status", "Published"]} empty={!rows.length}>
            {rows.map(r => (
              <tr key={r.$id} className="cursor-pointer hover:bg-zinc-50" onClick={() => nav(sp(`${base}/${r.$id}`), { state: { ids: rows.map(x => x.$id) } })}>
                <Td className="max-w-xs truncate font-medium"><Link to={sp(`${base}/${r.$id}`)} state={{ ids: rows.map(x => x.$id) }} onClick={e => e.stopPropagation()} className="hover:underline">{r.title}</Link></Td>
                <Td className="max-w-xs truncate font-mono text-xs text-zinc-600">{pathOf(r)}</Td>
                {isArticle(r) && <Td>{r.blogTitle || r.blogHandle}</Td>}
                <Td><Badge tone={r.published === false ? "gray" : "green"}>{r.published === false ? "Hidden" : "Visible"}</Badge></Td>
                <Td>{r.publishedAt ? date(r.publishedAt) : "–"}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
