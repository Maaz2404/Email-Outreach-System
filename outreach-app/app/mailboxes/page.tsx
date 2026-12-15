"use client";
import { useRef, useState } from "react";
import { api, fmtRel, useData, usePending } from "@/components/api";
import { Avatar } from "@/components/avatar";
import { UsageLine } from "@/components/cards";
import { Icon } from "@/components/icons";
import { LinkInsertButton } from "@/components/LinkInsert";
import { Badge, Button, confirmDialog, EmptyState, ErrorBar, Field, Modal, MoreMenu, PageHeader, Skeleton, toast } from "@/components/ui";

interface Mailbox {
  id: number; label: string; email: string; display_name: string; smtp_host: string; smtp_port: number; smtp_secure: number;
  imap_host: string; imap_port: number; username: string; imap_username: string | null; has_imap_password: boolean; signature: string; save_to_sent: number; status: string; last_error: string | null;
  imap_last_poll: string | null; campaigns: { id: number; name: string }[];
  daily_limit: number; followup_share: number; hard_cap: number | null; sent_today: number; followups_sent_today: number; planned_today: number;
}
type Preset = { smtp_host: string; smtp_port: number; smtp_secure: number; imap_host: string; imap_port: number; save_to_sent: number };

const EMPTY = { label: "", email: "", display_name: "Maaz Ahmad", smtp_host: "", smtp_port: 465, smtp_secure: 1, imap_host: "", imap_port: 993, username: "", password: "", separate_imap: false, imap_username: "", imap_password: "", has_imap_password: false, signature: "", save_to_sent: 0, daily_limit: 30, followup_share: 15, hard_cap: null as number | null };
type Form = typeof EMPTY & { id?: number };

export default function MailboxesPage() {
  const { data, error, reload } = useData<{ mailboxes: Mailbox[]; presets: Record<string, Preset> }>("/api/mailboxes", 60_000);
  const [form, setForm] = useState<Form | null>(null);
  const [testResult, setTestResult] = useState<Record<number, { ok: boolean; text: string }>>({});
  const pend = usePending();

  async function test(id: number) {
    await pend.run(`test:${id}`, async () => {
      try {
        const r = await api<{ smtp: string; imap: string }>(`/api/mailboxes/${id}/test`, { body: {} });
        const ok = r.smtp === "ok" && r.imap === "ok";
        setTestResult((t) => ({ ...t, [id]: { ok, text: ok ? "SMTP and IMAP connected" : `SMTP: ${r.smtp} · IMAP: ${r.imap}` } }));
        if (ok) toast.success("Connection works"); else toast.error("Connection test failed");
        await reload();
      } catch (e) {
        toast.error((e as Error).message);
      }
    });
  }

  async function remove(m: Mailbox) {
    const ok = await confirmDialog({ tone: "danger", title: `Delete ${m.email}?`, confirmLabel: "Delete mailbox",
      body: m.campaigns.length ? `It is used by ${m.campaigns.map((c) => c.name).join(", ")}. Its stored password is deleted too.` : "Its stored password is deleted too." });
    if (!ok) return;
    await pend.run(`del:${m.id}`, async () => {
      try {
        await api(`/api/mailboxes/${m.id}`, { method: "DELETE" });
        toast.success("Mailbox deleted");
        await reload();
      } catch (e) {
        toast.error((e as Error).message);
      }
    });
  }

  return (
    <div>
      <PageHeader title="Mailboxes" subtitle="The inboxes campaigns send from. Inboxes are checked for replies about every 90 seconds."
        actions={<Button variant="primary" icon="plus" onClick={() => setForm({ ...EMPTY })}>Connect a mailbox</Button>} />
      <ErrorBar error={error} onRetry={() => void reload()} />
      {!data && !error && <div className="cards"><Skeleton h={190} r={14} /><Skeleton h={190} r={14} /></div>}
      {data?.mailboxes.length === 0 && (
        <div className="card"><EmptyState icon="mail" title="No mailboxes yet" action={<Button variant="primary" icon="plus" onClick={() => setForm({ ...EMPTY })}>Connect a mailbox</Button>}>
          Connect Gmail, Hostinger or any SMTP/IMAP inbox. Passwords are stored encrypted.
        </EmptyState></div>
      )}
      {data && data.mailboxes.length > 0 && (
        <div className="cards">
          {data.mailboxes.map((m) => {
            const tr = testResult[m.id];
            return (
              <div key={m.id} className="card mb-card">
                <div className="row between" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
                  <div className="row tight" style={{ minWidth: 0, flexWrap: "nowrap" }}>
                    <Avatar name={m.email} size={36} round />
                    <div style={{ minWidth: 0 }}>
                      <div className="cell-strong truncate">{m.email}</div>
                      <div className="card-sub truncate">{m.display_name}{m.label && m.label !== m.email ? ` · ${m.label}` : ""}{m.imap_username && m.imap_username !== m.email ? ` · IMAP: ${m.imap_username}` : ""}</div>
                    </div>
                  </div>
                  <MoreMenu items={[
                    { label: m.status === "error" ? "Test & re-enable" : "Test connection", icon: "refresh", onClick: () => void test(m.id) },
                    { label: "Edit settings", icon: "edit", onClick: () => setForm({ ...EMPTY, ...m, password: "", separate_imap: Boolean(m.imap_username || m.has_imap_password), imap_username: m.imap_username ?? "", imap_password: "", has_imap_password: m.has_imap_password }) },
                    "sep",
                    { label: "Delete mailbox…", icon: "trash", danger: true, onClick: () => void remove(m) },
                  ]} />
                </div>
                <div className="row">
                  <Badge value={m.status} />
                  <span className="muted small-text">{m.imap_last_poll ? `Inbox checked ${fmtRel(m.imap_last_poll)}` : "Inbox not checked yet"}</span>
                </div>
                {m.last_error && <div className="callout bad" style={{ margin: 0 }}><Icon name="alert" className="callout-icon" /><div className="grow small-text">{m.last_error}</div>
                  <Button size="sm" pending={pend.is(`test:${m.id}`)} onClick={() => test(m.id)}>Test & re-enable</Button></div>}
                {tr && <div className="small-text row tight" style={{ color: tr.ok ? "var(--good)" : "var(--bad)" }}><Icon name={tr.ok ? "check" : "alert"} size={14} />{tr.text}</div>}
                <div>
                  <div className="row between small-text mb-3" style={{ marginBottom: 6 }}><span className="text-2" style={{ fontWeight: 550 }}>Today</span><span className="muted">follow-ups {m.followups_sent_today}/{m.followup_share}</span></div>
                  <UsageLine m={m} />
                </div>
                <div className="row between small-text" style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
                  <span className="muted truncate">{m.campaigns.length ? <>Used by {m.campaigns.map((c) => c.name).join(", ")}</> : "Not in a campaign"}</span>
                  {pend.is(`test:${m.id}`) || pend.is(`del:${m.id}`) ? <span className="row tight muted"><span className="spinner" style={{ width: 12, height: 12 }} />{pend.is(`del:${m.id}`) ? "Deleting" : "Testing"}</span> : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="muted small-text mt-4">Gmail: turn on 2-Step Verification, then create an app password at myaccount.google.com/apppasswords. Hostinger: use the mailbox password.</p>

      {form && <MailboxForm initial={form} presets={data?.presets ?? {}} onClose={() => setForm(null)}
        onSaved={async (newId) => { setForm(null); await reload(); if (newId) void test(newId); }} />}
    </div>
  );
}

function MailboxForm({ initial, presets, onClose, onSaved }: { initial: Form; presets: Record<string, Preset>; onClose: () => void; onSaved: (newId?: number) => void }) {
  const [f, setF] = useState<Form>(initial);
  const [preset, setPreset] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const sigRef = useRef<HTMLTextAreaElement>(null);
  const set = (p: Partial<Form>) => setF((x) => ({ ...x, ...p }));
  const editing = Boolean(f.id);

  const problems: string[] = [];
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) problems.push("Enter a valid email address.");
  if (!editing && !f.password) problems.push("Enter the password or app password.");
  if (f.separate_imap) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.imap_username.trim())) problems.push("Enter a valid IMAP email address.");
    if (!f.has_imap_password && !f.imap_password) problems.push("Enter the IMAP password or app password.");
  }
  if (!f.smtp_host.trim() || !f.imap_host.trim()) problems.push("Pick a provider or fill in the SMTP and IMAP hosts.");
  if (!(f.smtp_port > 0) || !(f.imap_port > 0)) problems.push("Ports must be numbers.");
  if (!(f.daily_limit >= 1)) problems.push("Daily limit must be at least 1.");
  if (f.hard_cap !== null && !(f.hard_cap >= 1 && f.hard_cap <= 500)) problems.push("Hard cap must be 1–500, or blank.");
  if (f.followup_share < 0 || f.followup_share > f.daily_limit) problems.push("Follow-up share must be between 0 and the Daily limit.");

  async function save() {
    if (problems.length || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const { id, has_imap_password: _, ...body } = f;
      const payload = {
        ...body,
        username: body.username || body.email,
        password: body.password || undefined,
        separate_imap: body.separate_imap,
        imap_username: body.separate_imap ? body.imap_username.trim() : null,
        imap_password: body.separate_imap ? (body.imap_password || undefined) : null,
      };
      if (id) {
        await api(`/api/mailboxes/${id}`, { method: "PATCH", body: payload });
        toast.success("Mailbox saved");
        onSaved();
      } else {
        const r = await api<{ id: number }>("/api/mailboxes", { body: payload });
        toast.success("Mailbox connected · testing…");
        onSaved(r.id);
      }
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal title={editing ? `Edit ${f.email}` : "Connect a mailbox"} onClose={onClose} wide busy={busy}
      footer={<>
        {problems.length > 0 && <span className="small-text muted grow">{problems[0]}</span>}
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="primary" pending={busy} disabled={problems.length > 0} onClick={save}>{editing ? "Save changes" : "Connect & test"}</Button>
      </>}>
      <ErrorBar error={err} onClose={() => setErr(null)} />
      {!editing && Object.keys(presets).length > 0 && (
        <>
          <div className="field"><label>Provider</label></div>
          <div className="preset-tiles" style={{ marginTop: -8 }}>
            {Object.entries(presets).map(([name, p]) => (
              <button key={name} type="button" className={preset === name ? "on" : ""} onClick={() => { set(p); setPreset(name); }}>{name}</button>
            ))}
            <button type="button" className={preset === "custom" ? "on" : ""} onClick={() => setPreset("custom")}>Other (SMTP/IMAP)</button>
          </div>
        </>
      )}
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="grid2" style={{ gap: "0 16px" }}>
          <Field label="Email address" htmlFor="mb-email"><input id="mb-email" type="email" value={f.email} disabled={editing} onChange={(e) => set({ email: e.target.value })} autoComplete="off" /></Field>
          <Field label={editing ? "Password / app password" : "Password / app password"} htmlFor="mb-pw" hint={editing ? "Leave blank to keep the current one." : "Stored encrypted."}>
            <input id="mb-pw" type="password" value={f.password} onChange={(e) => set({ password: e.target.value })} autoComplete="new-password" />
          </Field>
          <Field label="From name" htmlFor="mb-dn"><input id="mb-dn" value={f.display_name} onChange={(e) => set({ display_name: e.target.value })} /></Field>
          <Field label="Label" htmlFor="mb-lb" hint="Optional, for your own reference."><input id="mb-lb" value={f.label} onChange={(e) => set({ label: e.target.value })} /></Field>
        </div>

        <div className="field">
          <label className="check-label">
            <input type="checkbox" checked={f.separate_imap} onChange={(e) => set({ separate_imap: e.target.checked })} />
            Set separate IMAP settings
          </label>
          <div className="hint">Use a different email and app password for IMAP when SMTP and IMAP are on different servers.</div>
        </div>

        {f.separate_imap && (
          <div className="grid2" style={{ gap: "0 16px" }}>
            <Field label="IMAP email" htmlFor="mb-iu"><input id="mb-iu" type="email" value={f.imap_username} onChange={(e) => set({ imap_username: e.target.value })} autoComplete="off" /></Field>
            <Field label="IMAP password / app password" htmlFor="mb-ipw" hint={editing && f.has_imap_password ? "Leave blank to keep the current one." : "Stored encrypted."}>
              <input id="mb-ipw" type="password" value={f.imap_password} onChange={(e) => set({ imap_password: e.target.value })} autoComplete="new-password" />
            </Field>
          </div>
        )}

        <h4 className="muted" style={{ fontSize: 11.5, textTransform: "uppercase", letterSpacing: "0.05em", margin: "8px 0 12px" }}>Signature (optional)</h4>
        <div className="field">
          <div className="row between" style={{ marginBottom: 4 }}>
            <label htmlFor="mb-sig" style={{ margin: 0 }}>Appended automatically at send time</label>
            <LinkInsertButton textareaRef={sigRef} value={f.signature} onChange={(signature) => set({ signature })} />
          </div>
          <textarea ref={sigRef} id="mb-sig" value={f.signature} onChange={(e) => set({ signature: e.target.value })} style={{ minHeight: 74 }} placeholder={"e.g.\nMaaz Ahmad\nFounder, [Synconnekt](https://synconnekt.com)"} />
          <div className="hint">Supports embedded links like [Website](https://...). Leave blank for no signature.</div>
        </div>

        <h4 className="muted" style={{ fontSize: 11.5, textTransform: "uppercase", letterSpacing: "0.05em", margin: "8px 0 12px" }}>Sending limits</h4>
        <div className="grid3">
          <Field label="Daily limit" htmlFor="mb-dl" hint="Warns above this many per Pakistan day."><input id="mb-dl" type="number" min={1} value={f.daily_limit} onChange={(e) => set({ daily_limit: Number(e.target.value) })} /></Field>
          <Field label="Hard cap" htmlFor="mb-hc" hint="Never sends more; extras wait for tomorrow. Blank = none."><input id="mb-hc" type="number" min={1} max={500} value={f.hard_cap ?? ""} placeholder="none" onChange={(e) => set({ hard_cap: e.target.value === "" ? null : Number(e.target.value) })} /></Field>
          <Field label="Follow-up share" htmlFor="mb-fs" hint="Follow-ups drafted per day."><input id="mb-fs" type="number" min={0} value={f.followup_share} onChange={(e) => set({ followup_share: Number(e.target.value) })} /></Field>
        </div>

        <details open={editing || preset === "custom" || f.separate_imap} className="mt-2">
          <summary>Server settings</summary>
          <div className="grid2 mt-3" style={{ gap: "0 16px" }}>
            <Field label="SMTP host" htmlFor="mb-sh"><input id="mb-sh" value={f.smtp_host} onChange={(e) => set({ smtp_host: e.target.value })} /></Field>
            <div className="row" style={{ alignItems: "flex-start", gap: 16 }}>
              <Field label="SMTP port" htmlFor="mb-sp"><input id="mb-sp" className="narrow" type="number" value={f.smtp_port} onChange={(e) => set({ smtp_port: Number(e.target.value) })} /></Field>
              <Field label="Security"><label className="check-label" style={{ height: 34 }}><input type="checkbox" checked={Boolean(f.smtp_secure)} onChange={(e) => set({ smtp_secure: e.target.checked ? 1 : 0 })} /> SSL/TLS</label></Field>
            </div>
            <Field label="IMAP host" htmlFor="mb-ih"><input id="mb-ih" value={f.imap_host} onChange={(e) => set({ imap_host: e.target.value })} /></Field>
            <Field label="IMAP port" htmlFor="mb-ip"><input id="mb-ip" className="narrow" type="number" value={f.imap_port} onChange={(e) => set({ imap_port: Number(e.target.value) })} /></Field>
            <Field label="Login username" htmlFor="mb-un" hint={f.separate_imap ? "Defaults to the SMTP email address." : "Defaults to the email address."}><input id="mb-un" value={f.username} onChange={(e) => set({ username: e.target.value })} autoComplete="off" /></Field>
            <Field label="Sent folder">
              <label className="check-label" style={{ minHeight: 34 }}><input type="checkbox" checked={Boolean(f.save_to_sent)} onChange={(e) => set({ save_to_sent: e.target.checked ? 1 : 0 })} /> Copy sent emails into Sent over IMAP</label>
              <div className="hint">On for Hostinger; Gmail does this itself.</div>
            </Field>
          </div>
        </details>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
