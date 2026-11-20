"use client";
import { useState } from "react";
import { api, fmtDate, useData } from "@/components/api";
import { ErrorBar } from "@/components/ui";

interface Item { id: number; value: string; type: string; reason: string; created_at: string }

export default function SuppressionPage() {
  const { data, error, reload } = useData<{ items: Item[] }>("/api/suppression");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api("/api/suppression", { body: { value, reason } });
      setValue("");
      setReason("");
      await reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function remove(id: number) {
    try {
      await api(`/api/suppression?id=${id}`, { method: "DELETE" });
      await reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  return (
    <div>
      <h1>Suppression list</h1>
      <p className="muted">Never emailed again, from any Mailbox or campaign. An address blocks one person; a domain (e.g. example.com) blocks the whole company. Adding one cancels anything still waiting to go out to it.</p>
      <ErrorBar error={error || err} onClose={() => setErr(null)} />
      <form className="panel row" onSubmit={add}>
        <input placeholder="address@company.com or company.com" value={value} onChange={(e) => setValue(e.target.value)} className="grow" />
        <input placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} />
        <button className="primary" disabled={!value.trim()}>Add</button>
      </form>
      <table>
        <thead><tr><th>Value</th><th>Type</th><th>Reason</th><th>Added</th><th /></tr></thead>
        <tbody>
          {data?.items.map((i) => (
            <tr key={i.id}>
              <td>{i.value}</td><td className="muted">{i.type}</td><td>{i.reason}</td><td className="small-text">{fmtDate(i.created_at)}</td>
              <td><button className="small danger" onClick={() => remove(i.id)}>Remove</button></td>
            </tr>
          ))}
          {data?.items.length === 0 && <tr><td colSpan={5} className="muted">Empty.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
