"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export async function api<T = unknown>(url: string, opts: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const res = await fetch(url, {
    method: opts.method ?? (opts.body === undefined ? "GET" : "POST"),
    headers: opts.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    cache: "no-store",
    signal: opts.signal,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `HTTP ${res.status}`);
  return data as T;
}

/**
 * Fetch JSON, optionally re-polling while `pollMs` is set. When `url` changes, the old data is
 * dropped straight away (so the page never shows one tab's rows under another's name) and a late
 * response from an older request is ignored.
 */
export function useData<T>(url: string | null, pollMs?: number | false) {
  const [state, setState] = useState<{ url: string | null; data: T | null }>({ url: null, data: null });
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const urlRef = useRef(url);
  urlRef.current = url;
  const seq = useRef(0);

  const reload = useCallback(async (override?: string) => {
    const base = urlRef.current;
    const u = override ?? base;
    if (!u) return;
    const my = ++seq.current;
    setLoading(true);
    try {
      const d = await api<T>(u);
      if (my !== seq.current || base !== urlRef.current) return;
      setState({ url: base, data: d });
      setError(null);
    } catch (e) {
      if (my === seq.current) setError((e as Error).message);
    } finally {
      if (my === seq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    setState((s) => (s.url === url ? s : { url: null, data: null }));
    setError(null);
    void reload();
  }, [url, reload]);

  useEffect(() => {
    if (!pollMs) return;
    const t = setInterval(() => void reload(), pollMs);
    return () => clearInterval(t);
  }, [pollMs, reload]);

  const data = state.url === url ? state.data : null;
  const setData = useCallback((fn: T | null | ((d: T | null) => T | null)) => {
    setState((s) => ({ ...s, data: typeof fn === "function" ? (fn as (d: T | null) => T | null)(s.data) : fn }));
  }, []);
  return { data, error, loading, reload, setData };
}

/**
 * Pending state per action key: `run(key, fn)` ignores repeat calls while one is in flight,
 * and `is(key)` drives spinners and disabled buttons.
 */
export function usePending() {
  const ref = useRef(new Set<string>());
  const [, force] = useState(0);
  const run = useCallback(async <R,>(key: string, fn: () => Promise<R>): Promise<R | undefined> => {
    if (ref.current.has(key)) return undefined;
    ref.current.add(key);
    force((n) => n + 1);
    try {
      return await fn();
    } finally {
      ref.current.delete(key);
      force((n) => n + 1);
    }
  }, []);
  const is = useCallback((key: string) => ref.current.has(key), []);
  return { run, is, any: ref.current.size > 0 };
}

export function useMedia(query: string): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const m = window.matchMedia(query);
    setOn(m.matches);
    const f = () => setOn(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, [query]);
  return on;
}

export function parseDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(iso.includes("T") ? iso : iso.replace(" ", "T") + "Z");
  return isNaN(d.getTime()) ? null : d;
}

export function fmtDate(iso: string | null | undefined): string {
  const d = parseDate(iso);
  return d ? d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
}

export function fmtTime(iso: string | null | undefined): string {
  const d = parseDate(iso);
  return d ? d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : "";
}

/** "Today", "Tomorrow", "Wed 26 Nov" … */
export function fmtDay(d: Date): string {
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(new Date())) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}

/** "just now", "5m ago", "3h ago", "2d ago", then a date. */
export function fmtRel(iso: string | null | undefined): string {
  const d = parseDate(iso);
  if (!d) return "";
  const s = (Date.now() - d.getTime()) / 1000;
  if (s < 0) return `in ${fmtSpan(-s)}`;
  if (s < 45) return "just now";
  if (s < 7 * 86400) return `${fmtSpan(s)} ago`;
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
function fmtSpan(s: number): string {
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}

export function toLocalInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
