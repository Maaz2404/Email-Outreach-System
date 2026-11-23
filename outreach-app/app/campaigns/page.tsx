"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, useData } from "@/components/api";
import { Badge, ErrorBar } from "@/components/ui";

interface Row { id: number; name: string; status: string; method: string; drafts: number; queued: number; sent: number; mailboxes: string | null; period_end: string | null }

export default function CampaignsPage() {
  const { data, error } = useData<{ campaigns: Row[] }>("/api/campaigns");
  const [name, setName] = useState("");
  const [copyFrom, setCopyFrom] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const router = useRouter();

  async function create(e: React.FormEvent) {
    e.preventDefault();
    try {
      const { id } = await api<{ id: number }>("/api/campaigns", { body: { name, copyFrom: copyFrom || null } });
      router.push(`/campaigns/${id}`);
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  return (
    <div>
      <h1>Campaigns</h1>
      <ErrorBar error={error || err} />
      <form className="panel row" onSubmit={create}>
        <input placeholder="New campaign name, e.g. Gulf B2B UK — Nov" value={name} onChange={(e) => setName(e.target.value)} className="grow" />
        <select value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)} aria-label="Copy settings from">
          <option value="">Blank brief</option>
          {data?.campaigns.map((c) => <option key={c.id} value={c.id}>Copy settings from: {c.name}</option>)}
        </select>
        <button className="primary" disabled={!name.trim()}>Create</button>
      </form>
      <table>
        <thead><tr><th>Name</th><th>Status</th><th>Brief</th><th>Mailboxes</th><th>Drafts</th><th>Queued</th><th>Sent</th></tr></thead>
        <tbody>
          {data?.campaigns.map((c) => (
            <tr key={c.id}>
              <td><Link href={`/campaigns/${c.id}`}>{c.name}</Link></td>
              <td><Badge value={c.status} /></td>
              <td className="muted">{c.method === "four_step" ? "4-step" : "Example email"}</td>
              <td className="small-text">{c.mailboxes || <span className="muted">none</span>}</td>
              <td className="stat-num">{c.drafts}</td>
              <td className="stat-num">{c.queued}</td>
              <td className="stat-num">{c.sent}</td>
            </tr>
          ))}
          {data?.campaigns.length === 0 && <tr><td colSpan={7} className="muted">No campaigns yet.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
