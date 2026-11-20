"use client";
import { useEffect, type ReactNode } from "react";

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? "wide" : ""}`} role="dialog" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="ghost" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ErrorBar({ error, onClose }: { error: string | null; onClose?: () => void }) {
  if (!error) return null;
  return (
    <div className="error-bar">
      <span>{error}</span>
      {onClose && <button className="ghost" onClick={onClose}>dismiss</button>}
    </div>
  );
}

const STATUS_CLASS: Record<string, string> = {
  generating: "info", draft: "muted", confirmed: "info", scheduled: "info", sending: "warn",
  sent: "good", bounced: "bad", failed: "bad", cancelled: "muted",
  setup: "muted", running: "good", paused: "warn", archived: "muted",
  ok: "good", error: "bad",
  interested: "good", not_now: "warn", not_interested: "bad", wrong_person: "warn", out_of_office: "muted", bounce: "bad",
};

export function Badge({ value }: { value: string | null | undefined }) {
  if (!value) return <span className="badge muted">unclassified</span>;
  return <span className={`badge ${STATUS_CLASS[value] ?? "muted"}`}>{value.replace(/_/g, " ")}</span>;
}
