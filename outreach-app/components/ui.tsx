"use client";
import {
  useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore,
  type ButtonHTMLAttributes, type ReactNode,
} from "react";
import { Icon, type IconName } from "./icons";

// ---------- buttons ----------

type Variant = "primary" | "secondary" | "ghost" | "danger" | "danger-solid";
export function Button({ variant = "secondary", size, pending, icon, children, className = "", disabled, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm"; pending?: boolean; icon?: IconName }) {
  return (
    <button {...rest} disabled={disabled || pending} data-pending={pending || undefined} aria-busy={pending || undefined}
      className={`btn ${variant} ${size ?? ""} ${!children ? "icon-only" : ""} ${className}`}>
      {pending ? <Spinner /> : icon ? <Icon name={icon} size={size === "sm" ? 14 : 16} /> : null}
      {children && <span>{children}</span>}
    </button>
  );
}

export function Spinner({ size = 14 }: { size?: number }) {
  return <span className="spinner" style={{ width: size, height: size }} aria-hidden="true" />;
}

// ---------- modal ----------

export function Modal({ title, onClose, children, wide, footer, busy }: {
  title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean; footer?: ReactNode; busy?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current!;
    const first = el.querySelector<HTMLElement>("[data-autofocus], .modal-body input:not([disabled]):not([type=checkbox]):not([type=radio]), .modal-body textarea, .modal-foot .btn:last-child");
    (first ?? el).focus();
    document.body.style.overflow = "hidden";
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); close.current(); }
      if (e.key !== "Tab") return;
      const f = [...el.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex='-1'])")];
      if (!f.length) return;
      const [a, b] = [f[0], f[f.length - 1]];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); b.focus(); }
      else if (!e.shiftKey && document.activeElement === b) { e.preventDefault(); a.focus(); }
    };
    el.addEventListener("keydown", k);
    return () => {
      el.removeEventListener("keydown", k);
      document.body.style.overflow = "";
      prev?.focus?.();
    };
  }, []);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div ref={ref} tabIndex={-1} className={`modal ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="modal-head">
          <h3 id={titleId}>{title}</h3>
          <Button variant="ghost" size="sm" icon="x" onClick={onClose} aria-label="Close" disabled={busy} />
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

// ---------- callouts ----------

export function Callout({ tone = "info", title, children, onClose, action }: {
  tone?: "info" | "warn" | "bad" | "good"; title?: ReactNode; children?: ReactNode; onClose?: () => void; action?: ReactNode;
}) {
  const icon: IconName = tone === "bad" || tone === "warn" ? "alert" : tone === "good" ? "check" : "info";
  return (
    <div className={`callout ${tone}`} role={tone === "bad" ? "alert" : undefined}>
      <Icon name={icon} size={16} className="callout-icon" />
      <div className="grow">
        {title && <div className="callout-title">{title}</div>}
        {children && <div className="callout-body">{children}</div>}
      </div>
      {action}
      {onClose && <Button variant="ghost" size="sm" icon="x" onClick={onClose} aria-label="Dismiss" />}
    </div>
  );
}

export function ErrorBar({ error, onClose, onRetry }: { error: string | null | undefined; onClose?: () => void; onRetry?: () => void }) {
  if (!error) return null;
  return <Callout tone="bad" onClose={onClose} action={onRetry && <Button size="sm" icon="refresh" onClick={onRetry}>Retry</Button>}>{error}</Callout>;
}

// ---------- status pills ----------

type Tone = "good" | "warn" | "bad" | "info" | "muted" | "accent";
const STATUS: Record<string, [string, Tone, boolean?]> = {
  generating: ["Writing…", "accent", true], draft: ["Draft", "muted"], confirmed: ["Confirmed", "info"],
  scheduled: ["Scheduled", "info"], sending: ["Sending", "warn", true], sent: ["Sent", "good"],
  bounced: ["Bounced", "bad"], failed: ["Failed", "bad"], cancelled: ["Cancelled", "muted"],
  setup: ["Setting up", "muted"], running: ["Live", "good", true], paused: ["Paused", "warn"], archived: ["Archived", "muted"],
  ok: ["Connected", "good"], error: ["Error", "bad"],
  interested: ["Interested", "good"], not_now: ["Not now", "warn"], not_interested: ["Not interested", "bad"],
  wrong_person: ["Wrong person", "warn"], out_of_office: ["Out of office", "muted"], bounce: ["Bounce", "bad"],
  flagged: ["Flagged", "warn"], followup: ["Follow-up", "accent"], replied: ["Replied", "good"],
};

export function Badge({ value, fallback = "Unclassified" }: { value: string | null | undefined; fallback?: string }) {
  const [label, tone, live] = (value && STATUS[value]) || [value ? value.replace(/_/g, " ") : fallback, "muted" as Tone];
  return <span className={`pill ${tone} ${live ? "live" : ""}`}><span className="dot" />{label}</span>;
}

export function FitBadge({ fit }: { fit: string | undefined }) {
  const f = (fit ?? "").trim();
  if (!f) return <span className="muted small-text">—</span>;
  const low = f.toLowerCase();
  const cls =
    low === "hot" || /top match|🔥/.test(low) ? "hot" :
    low === "warm" || /strong fit|✅/.test(low) ? "warm" :
    low === "cold" || /good fit|🟡/.test(low) ? "cold" :
    "muted";
  return <span className={`fit ${cls}`}>{f}</span>;
}

// ---------- layout pieces ----------

export function PageHeader({ title, subtitle, actions, children }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <header className="page-head">
      <div className="page-head-text">
        <h1>{title}</h1>
        {subtitle && <p className="subtitle">{subtitle}</p>}
        {children}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

export function EmptyState({ icon = "inbox", title, children, action }: { icon?: IconName; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon"><Icon name={icon} size={20} /></div>
      <div className="empty-title">{title}</div>
      {children && <div className="empty-body">{children}</div>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export function Skeleton({ h = 14, w = "100%", r }: { h?: number; w?: number | string; r?: number }) {
  return <span className="skeleton" style={{ height: h, width: w, borderRadius: r }} />;
}

export function SkeletonRows({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="card table-card" aria-busy="true" aria-label="Loading">
      <div className="skel-table">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="skel-row">
            {Array.from({ length: cols }, (_, j) => <Skeleton key={j} h={12} w={j === 0 ? "70%" : `${40 + ((i * 7 + j * 13) % 45)}%`} />)}
          </div>
        ))}
      </div>
    </div>
  );
}

export function SkeletonCards({ n = 3, h = 120 }: { n?: number; h?: number }) {
  return <div className="stack" aria-busy="true" aria-label="Loading">{Array.from({ length: n }, (_, i) => <Skeleton key={i} h={h} r={12} />)}</div>;
}

export function Stat({ label, value, hint, tone }: { label: ReactNode; value: ReactNode; hint?: ReactNode; tone?: Tone }) {
  return (
    <div className={`stat ${tone ?? ""}`}>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  );
}

export function Tabs<K extends string>({ value, onChange, items }: { value: K; onChange: (k: K) => void; items: { key: K; label: ReactNode; count?: number }[] }) {
  return (
    <div className="tabs" role="tablist">
      {items.map((t) => (
        <button key={t.key} role="tab" aria-selected={value === t.key} className={value === t.key ? "active" : ""} onClick={() => onChange(t.key)}>
          {t.label}{t.count !== undefined && <span className="tab-count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Segmented<K extends string>({ value, onChange, items, label }: { value: K; onChange: (k: K) => void; items: { key: K; label: ReactNode }[]; label: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {items.map((t) => (
        <button key={t.key} role="radio" aria-checked={value === t.key} className={value === t.key ? "on" : ""} onClick={() => onChange(t.key)}>{t.label}</button>
      ))}
    </div>
  );
}

export function Field({ label, hint, children, htmlFor }: { label: ReactNode; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="field">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

/** Meter for usage against a limit, with an optional hard-cap marker. */
export function Meter({ value, queued = 0, limit, cap }: { value: number; queued?: number; limit: number; cap?: number | null }) {
  const max = Math.max(limit, cap ?? 0, value + queued, 1);
  const over = value + queued > limit;
  return (
    <div className={`meter ${over ? "over" : ""}`} role="meter" aria-valuenow={value + queued} aria-valuemax={limit} aria-label="Today's usage">
      <span className="meter-sent" style={{ width: `${(value / max) * 100}%` }} />
      <span className="meter-queued" style={{ width: `${(queued / max) * 100}%` }} />
      <span className="meter-mark" style={{ left: `${(limit / max) * 100}%` }} title={`Daily limit ${limit}`} />
      {cap ? <span className="meter-mark cap" style={{ left: `${(cap / max) * 100}%` }} title={`Hard cap ${cap}`} /> : null}
    </div>
  );
}

// ---------- popovers & menus ----------

/** A small floating panel anchored to a point/element, clamped to the viewport; Escape or outside click closes. */
export function Popover({ anchor, onClose, children, className = "", align = "start" }: {
  anchor: { x: number; y: number } | HTMLElement; onClose: () => void; children: ReactNode; className?: string; align?: "start" | "end";
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const el = ref.current!;
    const r = anchor instanceof HTMLElement ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y };
    const w = el.offsetWidth, h = el.offsetHeight, pad = 8;
    let left = align === "end" ? r.right - w : r.left;
    let top = r.bottom + 6;
    if (top + h > window.innerHeight - pad) top = Math.max(pad, r.top - h - 6);
    left = Math.min(Math.max(pad, left), window.innerWidth - w - pad);
    setPos({ left, top });
  }, [anchor, align]);
  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (ref.current?.contains(e.target as Node)) return;
      if (anchor instanceof HTMLElement && anchor.contains(e.target as Node)) return;
      close.current();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    const scroll = (e: Event) => { if (!ref.current?.contains(e.target as Node)) close.current(); };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", close.current);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
      window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", close.current);
    };
  }, [anchor]);
  return (
    <div ref={ref} className={`popover ${className}`} style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: -9999 }} role="dialog">
      {children}
    </div>
  );
}

export type MenuItem = { label: ReactNode; icon?: IconName; onClick: () => void; danger?: boolean; disabled?: boolean } | "sep";

export function MenuList({ items, onClose }: { items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.querySelector<HTMLButtonElement>("button:not([disabled])")?.focus(); }, []);
  const key = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const b = [...ref.current!.querySelectorAll<HTMLButtonElement>("button:not([disabled])")];
    const i = b.indexOf(document.activeElement as HTMLButtonElement);
    b[(i + (e.key === "ArrowDown" ? 1 : -1) + b.length) % b.length]?.focus();
  };
  return (
    <div ref={ref} className="menu" role="menu" onKeyDown={key}>
      {items.map((it, i) => it === "sep" ? <div key={i} className="menu-sep" /> : (
        <button key={i} role="menuitem" className={it.danger ? "danger" : ""} disabled={it.disabled} onClick={() => { onClose(); it.onClick(); }}>
          {it.icon && <Icon name={it.icon} size={15} />}<span>{it.label}</span>
        </button>
      ))}
    </div>
  );
}

/** "⋯" button that opens a menu. */
export function MoreMenu({ items, label = "More actions" }: { items: MenuItem[]; label?: string }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  return (
    <>
      <Button icon="more" aria-label={label} aria-haspopup="menu" aria-expanded={!!el} onClick={(e) => setEl(el ? null : e.currentTarget)} />
      {el && <Popover anchor={el} align="end" onClose={() => setEl(null)}><MenuList items={items} onClose={() => setEl(null)} /></Popover>}
    </>
  );
}

// ---------- toasts & dialogs (module store, rendered once by <Overlays/>) ----------

type Toast = { id: number; tone: "good" | "bad" | "info"; msg: ReactNode; action?: { label: string; onClick: () => void } };
type Dialog =
  | { id: number; kind: "confirm"; title: ReactNode; body?: ReactNode; confirmLabel?: string; tone?: "danger"; resolve: (v: boolean) => void }
  | { id: number; kind: "prompt"; title: ReactNode; label?: string; initial?: string; hint?: ReactNode; confirmLabel?: string; resolve: (v: string | null) => void };

let toasts: Toast[] = [];
let dialogs: Dialog[] = [];
let nextId = 1;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => subs.delete(f); };

function pushToast(t: Omit<Toast, "id">, ms = 4500) {
  const id = nextId++;
  toasts = [...toasts.slice(-3), { ...t, id }];
  emit();
  setTimeout(() => dismissToast(id), ms);
}
function dismissToast(id: number) { toasts = toasts.filter((t) => t.id !== id); emit(); }

export const toast = {
  success: (msg: ReactNode, action?: Toast["action"]) => pushToast({ tone: "good", msg, action }, action ? 7000 : 4000),
  error: (msg: ReactNode) => pushToast({ tone: "bad", msg }, 7000),
  info: (msg: ReactNode) => pushToast({ tone: "info", msg }),
};

export function confirmDialog(o: { title: ReactNode; body?: ReactNode; confirmLabel?: string; tone?: "danger" }): Promise<boolean> {
  return new Promise((resolve) => { dialogs = [...dialogs, { ...o, id: nextId++, kind: "confirm", resolve }]; emit(); });
}
export function promptDialog(o: { title: ReactNode; label?: string; initial?: string; hint?: ReactNode; confirmLabel?: string }): Promise<string | null> {
  return new Promise((resolve) => { dialogs = [...dialogs, { ...o, id: nextId++, kind: "prompt", resolve }]; emit(); });
}
function closeDialog(id: number) { dialogs = dialogs.filter((d) => d.id !== id); emit(); }

export function Overlays() {
  const ts = useSyncExternalStore(subscribe, () => toasts, () => toasts);
  const ds = useSyncExternalStore(subscribe, () => dialogs, () => dialogs);
  const d = ds[0];
  return (
    <>
      <div className="toasts" aria-live="polite">
        {ts.map((t) => (
          <div key={t.id} className={`toast ${t.tone}`}>
            <Icon name={t.tone === "bad" ? "alert" : t.tone === "good" ? "check" : "info"} size={16} />
            <span className="grow">{t.msg}</span>
            {t.action && <button className="toast-action" onClick={() => { dismissToast(t.id); t.action!.onClick(); }}>{t.action.label}</button>}
            <button className="toast-x" aria-label="Dismiss" onClick={() => dismissToast(t.id)}><Icon name="x" size={14} /></button>
          </div>
        ))}
      </div>
      {d && <DialogView key={d.id} d={d} />}
    </>
  );
}

function DialogView({ d }: { d: Dialog }) {
  const [v, setV] = useState(d.kind === "prompt" ? d.initial ?? "" : "");
  const done = useCallback((ok: boolean) => {
    closeDialog(d.id);
    if (d.kind === "confirm") d.resolve(ok);
    else d.resolve(ok && v.trim() ? v.trim() : null);
  }, [d, v]);
  const danger = d.kind === "confirm" && d.tone === "danger";
  return (
    <Modal title={d.title} onClose={() => done(false)}
      footer={<>
        <Button onClick={() => done(false)}>Cancel</Button>
        <Button variant={danger ? "danger-solid" : "primary"} disabled={d.kind === "prompt" && !v.trim()} onClick={() => done(true)} data-autofocus={d.kind === "confirm" ? "" : undefined}>
          {d.confirmLabel ?? (d.kind === "prompt" ? "Save" : "Confirm")}
        </Button>
      </>}>
      {d.kind === "confirm" ? (d.body && <div className="dialog-text">{d.body}</div>) : (
        <form onSubmit={(e) => { e.preventDefault(); if (v.trim()) done(true); }}>
          <Field label={d.label ?? "Name"} hint={d.hint}><input autoFocus value={v} onChange={(e) => setV(e.target.value)} className="w-full" /></Field>
        </form>
      )}
    </Modal>
  );
}
