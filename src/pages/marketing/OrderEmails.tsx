import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Mail } from "lucide-react";
import { useSite, useStorePath } from "../../context/Site";
import { create, list } from "../../lib/data";
import { useAsync } from "../../lib/useAsync";
import { defaultOrderEmail, ORDER_EMAIL_KINDS, type OrderEmailKind } from "../../lib/orderEmails";
import { Button, Card, ErrorBox, Loading, PageHeader } from "../../components/ui";

/** The emails customers (and you) get about an order. Each one can be redesigned in the drag-and-drop editor. */
export default function OrderEmails() {
  const { site } = useSite(); const s = site!;
  const sp = useStorePath();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { data, loading, error } = useAsync(() => list("templates", s.$id).then(r => r.filter(t => t.kind)), [s.$id]);

  const open = async (kind: OrderEmailKind, subject: string, label: string) => {
    setBusy(kind); setErr(null);
    try {
      const existing = data!.find(t => t.kind === kind);
      const row = existing ?? await create("templates", { siteId: s.$id, kind, name: label, subject, html: defaultOrderEmail(kind) });
      navigate(sp(`/marketing/designer/${row.$id}`));
    } catch (e: any) { setErr(e.message); setBusy(null); }
  };

  return (
    <>
      <PageHeader title="Order emails" subtitle="Redesign the emails sent about orders. Until you edit one, the built-in design is used." />
      {(error || err) && <ErrorBox error={error ?? err!} />}
      {s.emailStatus !== "verified" && <div className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">These won't send until email setup is finished (Store settings → Email).</div>}
      {loading ? <Loading /> : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {ORDER_EMAIL_KINDS.map(k => {
            const custom = data!.some(t => t.kind === k.kind);
            return (
              <Card key={k.kind}>
                <div className="flex items-center gap-2 font-medium"><Mail className="size-4 text-zinc-500" />{k.label}</div>
                <p className="mt-1 text-sm text-zinc-500">{k.when}</p>
                <p className="mt-2 text-xs text-zinc-400">{custom ? "Using your design" : "Using the built-in design"}</p>
                <Button className="mt-3" variant={custom ? "secondary" : "primary"} loading={busy === k.kind} onClick={() => open(k.kind, k.subject, k.label)}>{custom ? "Edit design" : "Customize"}</Button>
              </Card>
            );
          })}
        </div>
      )}
      <p className="mt-4 text-sm text-zinc-500">Digital orders always include their download links, even if your design leaves out the <code>{"{{downloads}}"}</code> block.</p>
    </>
  );
}
