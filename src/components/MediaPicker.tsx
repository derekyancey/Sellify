import { useRef, useState } from "react";
import { Film, Search, Upload } from "lucide-react";
import { listFiles, uploadFile } from "../lib/files";
import { useAsync } from "../lib/useAsync";
import { Button, ErrorBox, Input, Loading, Modal, cx } from "./ui";

export type MediaKind = "image" | "video";

/** Choose an image or video: from the store's Files, by uploading (button or drop), or by link. */
export function MediaPicker({ siteId, kind, onPick, onClose }: { siteId: string; kind: MediaKind; onPick(url: string, name: string): void; onClose(): void }) {
  const files = useAsync(() => listFiles(siteId), [siteId]);
  const [q, setQ] = useState("");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const rows = (files.data ?? []).filter(f => f.mime.startsWith(kind + "/") && f.name.toLowerCase().includes(q.toLowerCase()));
  const linkOk = /^(https?:\/\/|\/)\S+$/.test(link.trim());

  const upload = async (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith(kind + "/")) { setErr(`That isn't ${kind === "image" ? "an image" : "a video"}.`); return; }
    setBusy(true); setErr(null);
    try { const up = await uploadFile(siteId, f); onPick(up.url, up.name); }
    catch (e: any) { setErr(`Upload failed: ${e.message}`); setBusy(false); }
  };

  return (
    <Modal open wide title={kind === "image" ? "Choose an image" : "Choose a video"} onClose={onClose}>
      {(err || files.error) && <ErrorBox error={err || files.error!} />}
      <div onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={e => { e.preventDefault(); setDrag(false); upload(e.dataTransfer.files[0]); }}
        className={cx("flex flex-wrap items-center justify-center gap-3 rounded-xl border-2 border-dashed p-5 text-sm text-zinc-500", drag ? "border-brand-500 bg-brand-50" : "border-zinc-300")}>
        Drop {kind === "image" ? "an image" : "an MP4 video"} here or
        <Button type="button" loading={busy} onClick={() => input.current?.click()}><Upload className="size-4" />Upload</Button>
        <input ref={input} type="file" hidden accept={kind === "image" ? "image/*" : "video/mp4"} onChange={e => { upload(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      <div className="flex gap-2">
        <Input value={link} onChange={e => setLink(e.target.value)} placeholder={`Or paste a link to ${kind === "image" ? "an image" : "a video file"}`} aria-label="Link" className="flex-1" />
        <Button type="button" disabled={!linkOk} onClick={() => onPick(link.trim(), "")}>Use link</Button>
      </div>
      <div className="flex items-center gap-2"><Search className="size-4 text-zinc-400" /><Input value={q} onChange={e => setQ(e.target.value)} placeholder="Search your files" aria-label="Search your files" className="max-w-xs" /></div>
      {files.loading ? <Loading /> : rows.length ? (
        <div className="grid max-h-[45vh] grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-5">
          {rows.map(f => (
            <button key={f.id} type="button" title={f.name} onClick={() => onPick(f.url, f.name)} className="overflow-hidden rounded-lg border border-zinc-200 text-left hover:border-zinc-900">
              {kind === "image" ? <img src={f.url} alt="" loading="lazy" className="aspect-square w-full bg-zinc-100 object-cover" />
                : <span className="grid aspect-square w-full place-items-center bg-zinc-100 text-zinc-500"><Film className="size-6" /></span>}
              <span className="block truncate px-2 py-1 text-xs">{f.name}</span>
            </button>
          ))}
        </div>
      ) : <p className="py-4 text-center text-sm text-zinc-500">{q ? "No files match." : `No ${kind}s in Files yet.`}</p>}
    </Modal>
  );
}
