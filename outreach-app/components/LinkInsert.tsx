"use client";
import { useEffect, useState, type RefObject } from "react";
import { api, useData } from "./api";
import { Button, Field, Popover, toast } from "./ui";

export interface SavedLink {
  label: string;
  url: string;
}

/** Insert `[label](url)` into a textarea at the current selection (wrapping selected text as label if any). */
export function insertMarkdownLink(
  el: HTMLTextAreaElement | null,
  currentValue: string,
  label: string,
  url: string,
  onChange: (next: string) => void,
) {
  const start = el ? el.selectionStart ?? currentValue.length : currentValue.length;
  const end = el ? el.selectionEnd ?? currentValue.length : currentValue.length;
  const selected = currentValue.slice(start, end).trim();
  const text = (label.trim() || selected || url).replace(/[\[\]]/g, "");
  const md = `[${text}](${url.trim()})`;
  const next = currentValue.slice(0, start) + md + currentValue.slice(end);
  onChange(next);
  requestAnimationFrame(() => {
    if (!el) return;
    el.focus();
    const pos = start + md.length;
    el.setSelectionRange(pos, pos);
  });
}

export function LinkInsertButton({
  textareaRef,
  value,
  onChange,
  size = "sm",
}: {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (next: string) => void;
  size?: "sm";
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const { data, reload } = useData<{ links: SavedLink[] }>("/api/links");
  const [label, setLabel] = useState("");
  const [url, setUrl] = useState("");
  const [savePreset, setSavePreset] = useState(false);
  const [busy, setBusy] = useState(false);

  const openPopover = (el: HTMLElement) => {
    if (anchor) { setAnchor(null); return; }
    const ta = textareaRef.current;
    if (ta) {
      const sel = value.slice(ta.selectionStart ?? 0, ta.selectionEnd ?? 0).trim();
      setLabel(sel);
    } else {
      setLabel("");
    }
    setUrl("");
    setSavePreset(false);
    setAnchor(el);
  };

  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openPopover(ta);
      }
    };
    ta.addEventListener("keydown", onKey);
    return () => ta.removeEventListener("keydown", onKey);
  });

  const links = data?.links ?? [];

  async function doInsert(l: string, u: string, save: boolean) {
    const cleanUrl = u.trim();
    const cleanLabel = l.trim();
    if (!/^https?:\/\/\S+$/i.test(cleanUrl)) {
      toast.error("URL must start with http:// or https://");
      return;
    }
    if (save) {
      setBusy(true);
      try {
        const next = [...links.filter((x) => x.label.toLowerCase() !== (cleanLabel || cleanUrl).toLowerCase()), { label: cleanLabel || cleanUrl, url: cleanUrl }];
        await api("/api/links", { method: "PUT", body: { links: next } });
        await reload();
        toast.success("Saved link added");
      } catch (e) {
        toast.error((e as Error).message);
      } finally {
        setBusy(false);
      }
    }
    insertMarkdownLink(textareaRef.current, value, cleanLabel, cleanUrl, onChange);
    setAnchor(null);
  }

  async function removeSaved(target: SavedLink) {
    setBusy(true);
    try {
      const next = links.filter((x) => !(x.label === target.label && x.url === target.url));
      await api("/api/links", { method: "PUT", body: { links: next } });
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button type="button" size={size} variant="ghost" icon="external" title="Select words then click (or press Ctrl+K) to embed a link"
        onMouseDown={(e) => e.preventDefault()} onClick={(e) => openPopover(e.currentTarget)}>
        Insert link
      </Button>
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)}>
          <div style={{ width: 310, padding: 12 }} className="stack">
            <div className="small-text" style={{ fontWeight: 600 }}>Embed link</div>
            <Field label="Anchor text" htmlFor="lnk-label">
              <input id="lnk-label" autoFocus value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. 2-min Loom" />
            </Field>
            <Field label="URL" htmlFor="lnk-url">
              <input id="lnk-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..."
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void doInsert(label, url, savePreset); } }} />
            </Field>
            <label className="check-label small-text">
              <input type="checkbox" checked={savePreset} onChange={(e) => setSavePreset(e.target.checked)} />
              Save as reusable link
            </label>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button type="button" size="sm" onClick={() => setAnchor(null)}>Cancel</Button>
              <Button type="button" size="sm" variant="primary" pending={busy} disabled={!url.trim()} onClick={() => void doInsert(label, url, savePreset)}>Insert</Button>
            </div>
            {links.length > 0 && (
              <div style={{ borderTop: "1px solid var(--border)", paddingTop: 10 }}>
                <div className="muted small-text" style={{ marginBottom: 6 }}>Saved links</div>
                <div className="stack" style={{ gap: 6 }}>
                  {links.map((l) => (
                    <div key={`${l.label}:${l.url}`} className="row between tight" style={{ flexWrap: "nowrap" }}>
                      <button type="button" className="btn sm secondary grow" style={{ justifyContent: "flex-start", overflow: "hidden" }}
                        title={l.url} onClick={() => void doInsert(label || l.label, l.url, false)}>
                        <span className="truncate">{l.label}</span>
                      </button>
                      <Button type="button" size="sm" variant="ghost" icon="x" aria-label={`Remove ${l.label}`} disabled={busy} onClick={() => void removeSaved(l)} />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Popover>
      )}
    </>
  );
}
