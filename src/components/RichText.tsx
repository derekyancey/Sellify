import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, Code2, Image as ImageIcon, IndentDecrease, IndentIncrease, Italic,
  Link2, List, ListOrdered, RemoveFormatting, Table2, Underline, Baseline,
} from "lucide-react";
import { Menu, cx } from "./ui";

/**
 * A Shopify-style rich text editor for product descriptions.
 *
 * The editable page is a sandboxed iframe (same origin, no scripts): imported HTML keeps every tag and <style> it had,
 * nothing in it can run in the admin, and its styles can't leak into the dashboard. The `</>` button switches to the
 * raw HTML, which is saved exactly as typed.
 */
const BLOCKS: [string, string][] = [["p", "Paragraph"], ["h1", "Heading 1"], ["h2", "Heading 2"], ["h3", "Heading 3"], ["h4", "Heading 4"], ["blockquote", "Quote"], ["pre", "Preformatted"]];

const FRAME_CSS = `
  html { height: 100%; }
  body { margin: 0; padding: 12px 14px; min-height: calc(100% - 24px); font: 14px/1.55 -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif; color: #18181b; outline: none; word-wrap: break-word; }
  body:empty::before { content: attr(data-placeholder); color: #a1a1aa; pointer-events: none; }
  p { margin: 0 0 .75em; } h1, h2, h3, h4 { margin: .6em 0 .4em; line-height: 1.25; } h1 { font-size: 1.6em; } h2 { font-size: 1.35em; } h3 { font-size: 1.15em; }
  img, video, iframe { max-width: 100%; height: auto; border-radius: 8px; }
  a { color: #2563eb; } ul, ol { padding-left: 1.5em; margin: 0 0 .75em; }
  blockquote { margin: 0 0 .75em; padding-left: 12px; border-left: 3px solid #d4d4d8; color: #52525b; }
  pre { background: #f4f4f5; padding: 8px 10px; border-radius: 8px; white-space: pre-wrap; }
  table { border-collapse: collapse; margin: 0 0 .75em; } td, th { border: 1px solid #d4d4d8; padding: 6px 8px; min-width: 60px; }
`;

/** Only plain web, mail and phone links (never javascript:). */
const safeUrl = (u: string | null) => {
  const s = (u ?? "").trim();
  return /^(https?:\/\/|mailto:|tel:|\/|#)/i.test(s) ? s : /^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(s) ? `https://${s}` : null;
};
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

export default function RichText({ value, onChange, placeholder, onUploadImage, minHeight = 220, label = "Description" }: {
  label?: string; value: string; onChange(html: string): void; placeholder?: string; onUploadImage?(file: File): Promise<string>; minHeight?: number;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const emitted = useRef<string | null>(null);   // the last HTML we reported, so our own edits aren't written back
  const [source, setSource] = useState(false);
  const [ready, setReady] = useState(false);
  const [height, setHeight] = useState(minHeight);
  const [state, setState] = useState<{ block: string; on: Record<string, boolean> }>({ block: "p", on: {} });
  const fileInput = useRef<HTMLInputElement>(null);
  const changed = useRef(onChange);
  changed.current = onChange;   // the frame's listeners are added once, so they call the latest onChange through this

  const doc = () => frame.current?.contentDocument ?? null;
  const fit = useCallback(() => {
    const d = doc(); if (!d) return;
    setHeight(Math.min(640, Math.max(minHeight, d.body.scrollHeight)));
  }, [minHeight]);

  const readState = useCallback(() => {
    const d = doc(); if (!d) return;
    const on: Record<string, boolean> = {};
    for (const c of ["bold", "italic", "underline", "insertUnorderedList", "insertOrderedList", "justifyCenter", "justifyRight", "justifyFull"]) {
      try { on[c] = d.queryCommandState(c); } catch { /* unsupported */ }
    }
    let block = "p";
    try { block = String(d.queryCommandValue("formatBlock") || "p").toLowerCase().replace(/[<>]/g, ""); } catch { /* ignore */ }
    setState({ block: BLOCKS.some(b => b[0] === block) ? block : "p", on });
  }, []);

  const emit = useCallback(() => {
    const d = doc(); if (!d) return;
    const html = d.body.innerHTML === "<br>" ? "" : d.body.innerHTML;
    emitted.current = html;
    changed.current(html);
    fit();
  }, [fit]);

  // Set up the editable document once the iframe has loaded.
  const onLoad = () => {
    const d = doc(); if (!d) return;
    const style = d.createElement("style"); style.textContent = FRAME_CSS; d.head.appendChild(style);
    d.body.contentEditable = "true";
    d.body.spellcheck = true;
    if (placeholder) d.body.dataset.placeholder = placeholder;
    d.body.innerHTML = value || "";
    emitted.current = value || "";
    try { d.execCommand("defaultParagraphSeparator", false, "p"); d.execCommand("styleWithCSS", false, "false"); } catch { /* ignore */ }
    d.addEventListener("input", emit);
    d.addEventListener("selectionchange", readState);
    d.addEventListener("keyup", readState);
    d.addEventListener("mouseup", readState);
    // Links inside the editor shouldn't navigate the frame.
    d.addEventListener("click", e => { if ((e.target as HTMLElement).closest("a")) e.preventDefault(); });
    d.querySelectorAll("img").forEach(img => img.addEventListener("load", fit));
    setReady(true);
    fit();
  };

  // Changes from outside (Discard, switching back from HTML) replace the document.
  useEffect(() => {
    const d = doc();
    if (!ready || !d || source || value === emitted.current) return;
    d.body.innerHTML = value || "";
    emitted.current = value || "";
    fit();
  }, [value, ready, source, fit]);

  const run = (cmd: string, arg?: string) => {
    const d = doc(); if (!d) return;
    frame.current?.contentWindow?.focus();
    d.execCommand(cmd, false, arg);
    emit(); readState();
  };
  const insertHtml = (html: string) => run("insertHTML", html);

  const addLink = () => {
    const d = doc(); if (!d) return;
    const sel = d.getSelection()?.toString() ?? "";
    const url = safeUrl(prompt("Link to (https://…, /pages/…, mailto:…)", "https://"));
    if (!url) return;
    if (sel) run("createLink", url); else insertHtml(`<a href="${esc(url)}">${esc(url)}</a>`);
  };
  const addImageUrl = () => {
    const url = safeUrl(prompt("Image URL", "https://"));
    if (url) insertHtml(`<img src="${esc(url)}" alt="">`);
  };
  const uploadImage = async (file: File | undefined) => {
    if (!file || !onUploadImage) return;
    try { const url = await onUploadImage(file); insertHtml(`<img src="${esc(url)}" alt="">`); }
    catch (e: any) { alert(`Upload failed: ${e.message}`); }
  };

  const toggleSource = () => {
    if (source) { setSource(false); return; }  // the effect above writes the edited HTML back into the frame
    setSource(true);
  };

  const Btn = ({ cmd, title, children, onClick, active }: { cmd?: string; title: string; children: ReactNode; onClick?(): void; active?: boolean }) => (
    <button type="button" title={title} aria-label={title} disabled={source} onMouseDown={e => e.preventDefault()}
      onClick={onClick ?? (() => cmd && run(cmd))}
      className={cx("grid size-7 place-items-center rounded-lg text-zinc-700 transition hover:bg-zinc-200/70 disabled:opacity-30 disabled:hover:bg-transparent [&>svg]:size-[18px]",
        (active ?? (cmd ? state.on[cmd] : false)) && "bg-zinc-200 text-zinc-950")}>
      {children}
    </button>
  );
  const Sep = () => <span className="mx-0.5 h-5 w-px bg-zinc-200" />;
  const alignIcon = state.on.justifyCenter ? <AlignCenter /> : state.on.justifyRight ? <AlignRight /> : state.on.justifyFull ? <AlignJustify /> : <AlignLeft />;

  return (
    <div className="overflow-hidden rounded-xl border border-zinc-300 bg-white transition focus-within:border-zinc-900 focus-within:ring-1 focus-within:ring-zinc-900">
      <div className="flex flex-wrap items-center gap-px border-b border-zinc-200 bg-zinc-50 px-1.5 py-1">
        <select value={state.block} disabled={source} aria-label="Text style" onChange={e => run("formatBlock", `<${e.target.value}>`)}
          className="h-7 rounded-lg bg-transparent px-1.5 text-sm text-zinc-800 outline-none hover:bg-zinc-200/70 disabled:opacity-30">
          {BLOCKS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <Sep />
        <Btn cmd="bold" title="Bold"><Bold /></Btn>
        <Btn cmd="italic" title="Italic"><Italic /></Btn>
        <Btn cmd="underline" title="Underline"><Underline /></Btn>
        <label title="Text color" className={cx("relative grid size-7 cursor-pointer place-items-center rounded-lg text-zinc-700 hover:bg-zinc-200/70 [&>svg]:size-[18px]", source && "pointer-events-none opacity-30")}
          onMouseDown={() => frame.current?.contentWindow?.focus()}>
          <Baseline />
          <input type="color" className="absolute inset-0 cursor-pointer opacity-0" aria-label="Text color" onChange={e => run("foreColor", e.target.value)} />
        </label>
        <Sep />
        <div className={cx(source && "pointer-events-none opacity-30")}>
          <Menu chevron className="!h-7 !gap-0.5 !rounded-lg !border-0 !bg-transparent !px-1.5 !shadow-none hover:!bg-zinc-200/70 [&>svg:first-child]:size-[18px]" icon={alignIcon} title="Alignment" align="left" items={[
            { label: "Align left", icon: <AlignLeft />, onClick: () => run("justifyLeft") },
            { label: "Align center", icon: <AlignCenter />, onClick: () => run("justifyCenter") },
            { label: "Align right", icon: <AlignRight />, onClick: () => run("justifyRight") },
            { label: "Justify", icon: <AlignJustify />, onClick: () => run("justifyFull") },
          ]} />
        </div>
        <Sep />
        <Btn title="Insert link" onClick={addLink}><Link2 /></Btn>
        <div className={cx(source && "pointer-events-none opacity-30")}>
          <Menu chevron={false} className="!size-7 !rounded-lg !border-0 !bg-transparent !p-0 !shadow-none hover:!bg-zinc-200/70 [&>svg]:size-[18px]" icon={<ImageIcon />} title="Insert image" align="left" items={[
            !!onUploadImage && { label: "Upload image", onClick: () => fileInput.current?.click() },
            { label: "Insert from URL", onClick: addImageUrl },
          ]} />
        </div>
        <input ref={fileInput} type="file" accept="image/*" hidden onChange={e => { uploadImage(e.target.files?.[0]); e.target.value = ""; }} />
        <Btn title="Insert table" onClick={() => insertHtml("<table><tbody><tr><td>&nbsp;</td><td>&nbsp;</td></tr><tr><td>&nbsp;</td><td>&nbsp;</td></tr></tbody></table><p><br></p>")}><Table2 /></Btn>
        <Sep />
        <Btn cmd="insertUnorderedList" title="Bulleted list"><List /></Btn>
        <Btn cmd="insertOrderedList" title="Numbered list"><ListOrdered /></Btn>
        <Btn cmd="outdent" title="Decrease indent" active={false}><IndentDecrease /></Btn>
        <Btn cmd="indent" title="Increase indent" active={false}><IndentIncrease /></Btn>
        <Sep />
        <Btn cmd="removeFormat" title="Clear formatting" active={false}><RemoveFormatting /></Btn>
        <button type="button" title={source ? "Back to the editor" : "Edit HTML"} aria-label="Show HTML" aria-pressed={source} onClick={toggleSource}
          className={cx("ml-auto grid size-7 place-items-center rounded-lg text-zinc-700 transition hover:bg-zinc-200/70 [&>svg]:size-[18px]", source && "bg-zinc-900 text-white hover:bg-zinc-800")}>
          <Code2 />
        </button>
      </div>
      {source && (
        <textarea value={value} onChange={e => onChange(e.target.value)} spellCheck={false} aria-label={`${label} HTML`}
          className="block w-full resize-y bg-zinc-950 p-3 font-mono text-xs leading-relaxed text-zinc-100 outline-none" style={{ minHeight: Math.max(height, minHeight) }} />
      )}
      <iframe ref={frame} title={`${label} editor`} sandbox="allow-same-origin" srcDoc="<!doctype html><html><head><meta charset='utf-8'></head><body></body></html>"
        onLoad={onLoad} className={cx("block w-full bg-white", source && "hidden")} style={{ height }} />
    </div>
  );
}
