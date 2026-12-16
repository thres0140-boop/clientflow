"use client";

import { useRef, useState } from "react";

const MAX_LINKS = 5;
const MAX_FILES = 20;
const label = "block text-xs font-semibold text-slate-600 mb-1.5";
// text-base (16px) keeps iOS Safari from zooming in when a field is focused.
const field = "w-full bg-white border border-slate-200 rounded-xl px-3.5 py-3 text-base text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-400";

type RawFile = { url: string; name: string };

export default function ClientImportForm({ token, clientName, clientColor }: { token: string; clientName: string; clientColor: string }) {
  const [title, setTitle] = useState("");
  const [hook, setHook] = useState("");
  const [script, setScript] = useState("");
  const [caption, setCaption] = useState("");
  const [links, setLinks] = useState<string[]>([""]);
  const [files, setFiles] = useState<RawFile[]>([]);
  const [upload, setUpload] = useState<{ current: number; total: number; pct: number } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const hasContent = !!(script.trim() || hook.trim() || files.length || links.some((l) => l.trim()));

  async function putFile(file: File, onPct: (pct: number) => void): Promise<string> {
    const contentType = file.type || "video/mp4";
    const res = await fetch(`/api/client-import/${token}/presign`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filename: file.name, contentType }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.uploadUrl) throw new Error(d.error || "Couldn't start the upload");
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", d.uploadUrl);
      xhr.setRequestHeader("Content-Type", contentType);
      xhr.upload.onprogress = (e) => { if (e.lengthComputable) onPct(Math.round((e.loaded / e.total) * 100)); };
      xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve(d.publicUrl) : reject(new Error(`Upload failed (${xhr.status})`)));
      xhr.onerror = () => reject(new TypeError("network"));
      xhr.send(file);
    });
  }

  // Phones drop connections: retry network errors (a TypeError, from fetch or above) twice.
  async function putWithRetry(file: File, onPct: (pct: number) => void): Promise<string> {
    for (let attempt = 1; ; attempt++) {
      try { return await putFile(file, onPct); }
      catch (e) {
        if (!(e instanceof TypeError) || attempt === 3) throw e;
        onPct(0);
        await new Promise((r) => setTimeout(r, 1200 * attempt));
      }
    }
  }

  async function addFiles(picked: File[]) {
    if (!picked.length) return;
    setError("");
    if (files.length + picked.length > MAX_FILES) { setError(`You can add up to ${MAX_FILES} files.`); return; }
    try {
      for (let i = 0; i < picked.length; i++) {
        const onPct = (pct: number) => setUpload({ current: i + 1, total: picked.length, pct });
        onPct(0);
        const url = await putWithRetry(picked[i], onPct);
        setFiles((prev) => [...prev, { url, name: picked[i].name }]);
      }
    } catch (e) {
      setError(e instanceof TypeError ? "Upload interrupted by a weak connection. Add that file again." : e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUpload(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!hasContent || upload || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch(`/api/client-import/${token}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, hook, script, caption, links, rawUrls: files.map((f) => f.url) }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setError(d.error || "Couldn't submit. Try again."); return; }
      setDone(true);
    } catch {
      setError("No connection. Nothing you typed is lost, so try again.");
    } finally {
      setSubmitting(false);
    }
  }

  function reset() {
    setTitle(""); setHook(""); setScript(""); setCaption(""); setLinks([""]); setFiles([]); setError(""); setDone(false);
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-100">
        <div className="max-w-lg mx-auto px-5 py-4 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl flex items-center justify-center text-white text-sm font-bold flex-shrink-0" style={{ backgroundColor: clientColor }}>
            {clientName[0]}
          </div>
          <div className="min-w-0">
            <p className="text-xs text-slate-500 truncate">{clientName}</p>
            <h1 className="text-sm font-bold text-slate-800">Send in your idea</h1>
          </div>
        </div>
      </header>

      {done ? (
        <div className="max-w-lg mx-auto p-5">
          <div className="bg-white rounded-2xl border border-slate-100 p-8 text-center shadow-sm space-y-3" role="status">
            <div className="text-5xl">✅</div>
            <h2 className="text-base font-bold text-slate-800">Sent!</h2>
            <p className="text-sm text-slate-500">Your idea is with the team. You can close this page.</p>
            <button onClick={reset} className="text-sm font-semibold text-indigo-600 underline">Send another idea</button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="max-w-lg mx-auto p-5 space-y-5">
          <div>
            <label htmlFor="ci-title" className={label}>Title (optional)</label>
            <input id="ci-title" value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)} placeholder="Short title…" className={field} />
          </div>
          <div>
            <label htmlFor="ci-hook" className={label}>Hook (optional)</label>
            <input id="ci-hook" value={hook} maxLength={500} onChange={(e) => setHook(e.target.value)} placeholder="Opening line…" className={field} />
          </div>
          <div>
            <label htmlFor="ci-script" className={label}>Script or idea</label>
            <textarea id="ci-script" value={script} maxLength={20000} onChange={(e) => setScript(e.target.value)} rows={7} placeholder="Write or paste it here…" className={`${field} resize-y`} />
          </div>
          <div>
            <label htmlFor="ci-caption" className={label}>Caption (optional)</label>
            <textarea id="ci-caption" value={caption} maxLength={5000} onChange={(e) => setCaption(e.target.value)} rows={2} placeholder="Caption, if you have one…" className={`${field} resize-y`} />
          </div>

          <div>
            <p className={label}>Raw content (optional)</p>
            {files.length > 0 && (
              <ul className="space-y-1.5 mb-2">
                {files.map((f) => (
                  <li key={f.url} className="flex items-center justify-between gap-2 bg-green-50 border border-green-100 rounded-xl px-3.5 py-2.5">
                    <span className="text-sm text-green-700 truncate">✓ {f.name}</span>
                    <button type="button" onClick={() => setFiles((p) => p.filter((x) => x.url !== f.url))} className="text-xs text-slate-500 underline flex-shrink-0">Remove</button>
                  </li>
                ))}
              </ul>
            )}
            <input ref={fileRef} type="file" accept="video/*,image/*" multiple className="hidden" aria-label="Raw content"
              onChange={(e) => addFiles(Array.from(e.target.files || []))} />
            <button type="button" onClick={() => fileRef.current?.click()} disabled={!!upload}
              className="w-full bg-white border border-dashed border-slate-300 rounded-xl px-3.5 py-3.5 text-sm font-medium text-slate-600 disabled:opacity-70">
              {upload
                ? `Uploading${upload.total > 1 ? ` ${upload.current} of ${upload.total}` : ""}… ${upload.pct}%`
                : files.length ? "⬆ Add more videos or photos" : "⬆ Add videos or photos"}
            </button>
            {upload && (
              <div className="mt-2 w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                <div className="h-full bg-indigo-500 rounded-full transition-all duration-300" style={{ width: `${upload.pct}%` }} />
              </div>
            )}
          </div>

          <div>
            <label htmlFor="ci-link-0" className={label}>Example video (optional)</label>
            <div className="space-y-2">
              {links.map((l, i) => (
                <input key={i} id={`ci-link-${i}`} aria-label={i ? `Example video ${i + 1}` : undefined} value={l} inputMode="url" autoCapitalize="none" autoCorrect="off"
                  onChange={(e) => setLinks((p) => p.map((x, j) => (j === i ? e.target.value : x)))}
                  placeholder="Paste an Instagram link…" className={field} />
              ))}
            </div>
            {links.length < MAX_LINKS && links[links.length - 1].trim() && (
              <button type="button" onClick={() => setLinks((p) => [...p, ""])} className="mt-2 text-sm font-semibold text-indigo-600">+ Add another link</button>
            )}
          </div>

          {error && <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-100 rounded-xl px-3.5 py-2.5">{error}</p>}

          <div>
            <button type="submit" disabled={!hasContent || !!upload || submitting}
              className="w-full py-4 rounded-2xl text-white text-base font-bold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50">
              {submitting ? "Sending…" : upload ? "Waiting for upload…" : "Submit"}
            </button>
            {!hasContent && <p className="mt-2 text-center text-xs text-slate-500">Add a script, a video or an example link to submit.</p>}
          </div>
        </form>
      )}
    </div>
  );
}
