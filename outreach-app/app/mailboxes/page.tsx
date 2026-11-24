"use client";
import { useState } from "react";
import { api, fmtDate, useData } from "@/components/api";
import { Badge, ErrorBar, Modal } from "@/components/ui";

interface Mailbox {
  id: number; label: string; email: string; display_name: string; smtp_host: string; smtp_port: number; smtp_secure: number;
  imap_host: string; imap_port: number; username: string; save_to_sent: number; status: string; last_error: string | null;
  imap_last_poll: string | null; campaigns: { id: number; name: string }[];
  daily_limit: number; followup_share: number; hard_cap: number | null; sent_today: number; followups_sent_today: number; planned_today: number;
}
type Preset = { smtp_host: string; smtp_port: number; smtp_secure: number; imap_host: string; imap_port: number; save_to_sent: number };

const EMPTY = { label: "", email: "", display_name: "Maaz Ahmad", smtp_host: "", smtp_port: 465, smtp_secure: 1, imap_host: "", imap_port: 993, username: "", password: "", save_to_sent: 0, daily_limit: 30, followup_share: 15, hard_cap: null as number | null };

export default function MailboxesPage() {
  const { data, error, reload } = useData<{ mailboxes: Mailbox[]; presets: Record<string, Preset> }>("/api/mailboxes");
  const [err, setErr] = useState<string | null>(null);
  const [form, setForm] = useState<(typeof EMPTY & { id?: number }) | null>(null);
  const [testing, setTesting] = useState<number | null>(null);
  const [testResult, setTestResult] = useState<Record<number, string>>({});

  async function save() {
    if (!form) return;
    try {
      const { id, ...body } = form;
      const payload = { ...body, username: body.username || body.email, password: body.password || undefined };
      if (id) await api(`/api/mailboxes/${id}`, { method: "PATCH", body: payload });
      else {
        const r = await api<{ id: number }>("/api/mailboxes", { body: payload });
        void test(r.id);
      }
      setForm(null);
      await reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function test(id: number) {
    setTesting(id);
    try {
      const r = await api<{ smtp: string; imap: string }>(`/api/mailboxes/${id}/test`, { body: {} });
      setTestResult((t) => ({ ...t, [id]: r.smtp === "ok" && r.imap === "ok" ? "SMTP and IMAP OK" : `SMTP: ${r.smtp} · IMAP: ${r.imap}` }));
      await reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setTesting(null);
    }
  }

  async function remove(id: number) {
    if (!confirm("Delete this Mailbox?")) return;
    try {
      await api(`/api/mailboxes/${id}`, { method: "DELETE" });
      await reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  const f = form;
  const set = (p: Partial<typeof EMPTY>) => setForm((x) => x && { ...x, ...p });

  return (
    <div>
      <div className="row between">
        <h1>Mailboxes</h1>
        <button className="primary" onClick={() => setForm({ ...EMPTY })}>Connect a Mailbox</button>
      </div>
      <ErrorBar error={error || err} onClose={() => setErr(null)} />
      <table>
        <thead><tr><th>Mailbox</th><th>Status</th><th>Servers</th><th>Campaign</th><th>Today (sent · queued) / Daily limit</th><th>Hard cap</th><th>Last inbox check</th><th /></tr></thead>
        <tbody>
          {data?.mailboxes.map((m) => (
            <tr key={m.id}>
              <td><strong>{m.email}</strong><div className="muted small-text">{m.display_name}{m.label !== m.email ? ` · ${m.label}` : ""}</div></td>
              <td><Badge value={m.status} />{m.last_error && <div className="small-text" style={{ color: "var(--bad)" }}>{m.last_error}</div>}{testResult[m.id] && <div className="small-text muted">{testResult[m.id]}</div>}</td>
              <td className="small-text muted">{m.smtp_host}:{m.smtp_port} · {m.imap_host}:{m.imap_port}{m.save_to_sent ? " · copies to Sent" : ""}</td>
              <td className="small-text">{m.campaigns.length ? m.campaigns.map((c) => c.name).join(", ") : <span className="muted">none</span>}</td>
              <td className="small-text">
                <span style={m.planned_today > m.daily_limit ? { color: "var(--bad)", fontWeight: 600 } : undefined}
                  title={m.planned_today > m.daily_limit ? "Above the Daily limit: still sends unless a Hard cap is set" : undefined}>
                  {m.sent_today} · {m.planned_today - m.sent_today} / {m.daily_limit}{m.planned_today > m.daily_limit ? " ⚠" : ""}
                </span>
                <div className="muted">Follow-ups {m.followups_sent_today}/{m.followup_share}</div>
              </td>
              <td className="small-text">{m.hard_cap ?? <span className="muted">none</span>}</td>
              <td className="small-text">{fmtDate(m.imap_last_poll)}</td>
              <td className="row">
                <button className="small" disabled={testing === m.id} onClick={() => test(m.id)}>{testing === m.id ? "Testing…" : m.status === "error" ? "Test & re-enable" : "Test"}</button>
                <button className="small" onClick={() => setForm({ ...EMPTY, ...m, password: "" })}>Edit</button>
                <button className="small danger" onClick={() => remove(m.id)}>Delete</button>
              </td>
            </tr>
          ))}
          {data?.mailboxes.length === 0 && <tr><td colSpan={8} className="muted">No Mailboxes yet.</td></tr>}
        </tbody>
      </table>
      <p className="muted small-text">Gmail: turn on 2-Step Verification, then create an app password at myaccount.google.com/apppasswords. Hostinger: use the mailbox password. Passwords are stored encrypted.</p>

      {f && (
        <Modal title={f.id ? `Edit ${f.email}` : "Connect a Mailbox"} onClose={() => setForm(null)} wide>
          {!f.id && (
            <div className="row">
              <span className="muted">Preset:</span>
              {Object.entries(data?.presets ?? {}).map(([name, p]) => <button key={name} className="small" onClick={() => set(p)}>{name}</button>)}
            </div>
          )}
          <div className="grid2">
            <div><label>Email address</label><input value={f.email} disabled={Boolean(f.id)} onChange={(e) => set({ email: e.target.value })} style={{ width: "100%" }} /></div>
            <div><label>Display name (From)</label><input value={f.display_name} onChange={(e) => set({ display_name: e.target.value })} style={{ width: "100%" }} /></div>
            <div><label>Label (optional)</label><input value={f.label} onChange={(e) => set({ label: e.target.value })} style={{ width: "100%" }} /></div>
            <div><label>Login username (defaults to the address)</label><input value={f.username} onChange={(e) => set({ username: e.target.value })} style={{ width: "100%" }} /></div>
            <div><label>{f.id ? "Password / app password (leave blank to keep)" : "Password / app password"}</label><input type="password" value={f.password} onChange={(e) => set({ password: e.target.value })} style={{ width: "100%" }} autoComplete="new-password" /></div>
            <div />
            <div><label>SMTP host</label><input value={f.smtp_host} onChange={(e) => set({ smtp_host: e.target.value })} style={{ width: "100%" }} /></div>
            <div className="row" style={{ alignItems: "flex-end" }}>
              <div><label>SMTP port</label><input type="number" value={f.smtp_port} onChange={(e) => set({ smtp_port: Number(e.target.value) })} style={{ width: 90 }} /></div>
              <label className="inline"><input type="checkbox" checked={Boolean(f.smtp_secure)} onChange={(e) => set({ smtp_secure: e.target.checked ? 1 : 0 })} /> SSL/TLS (465)</label>
            </div>
            <div><label>IMAP host</label><input value={f.imap_host} onChange={(e) => set({ imap_host: e.target.value })} style={{ width: "100%" }} /></div>
            <div><label>IMAP port</label><input type="number" value={f.imap_port} onChange={(e) => set({ imap_port: Number(e.target.value) })} style={{ width: 90 }} /></div>
            <div><label>Daily limit (warning only: you get warned above this many emails per Pakistan day, first emails + Follow-ups)</label><input type="number" min={1} value={f.daily_limit} onChange={(e) => set({ daily_limit: Number(e.target.value) })} style={{ width: 90 }} /></div>
            <div><label>Hard cap (optional: never send more than this per day; extras move to tomorrow. Blank = no cap)</label><input type="number" min={1} value={f.hard_cap ?? ""} placeholder="none" onChange={(e) => set({ hard_cap: e.target.value === "" ? null : Number(e.target.value) })} style={{ width: 90 }} /></div>
            <div><label>Follow-up share (Follow-ups drafted per day; with a Hard cap, also the most sent per day)</label><input type="number" min={0} value={f.followup_share} onChange={(e) => set({ followup_share: Number(e.target.value) })} style={{ width: 90 }} /></div>
          </div>
          <label className="inline" style={{ marginTop: 10 }}>
            <input type="checkbox" checked={Boolean(f.save_to_sent)} onChange={(e) => set({ save_to_sent: e.target.checked ? 1 : 0 })} />
            Copy sent emails into the Sent folder over IMAP (on for Hostinger; Gmail does this itself)
          </label>
          <div className="row" style={{ marginTop: 14 }}>
            <button className="primary" onClick={save}>{f.id ? "Save" : "Connect & test"}</button>
            <button onClick={() => setForm(null)}>Cancel</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
