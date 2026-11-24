"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, useData } from "@/components/api";
import { CampaignCard, type CampaignRow } from "@/components/cards";
import { Button, EmptyState, ErrorBar, Field, Modal, PageHeader, Segmented, Skeleton } from "@/components/ui";

export default function CampaignsPage() {
  const { data, error, reload } = useData<{ campaigns: CampaignRow[] }>("/api/campaigns");
  const [creating, setCreating] = useState(false);
  const [show, setShow] = useState<"active" | "archived">("active");
  const list = (data?.campaigns ?? []).filter((c) => (show === "archived") === (c.status === "archived"));
  const archived = (data?.campaigns ?? []).filter((c) => c.status === "archived").length;

  return (
    <div>
      <PageHeader title="Campaigns" subtitle="Each campaign has its own drafting brief, mailboxes and send period."
        actions={<Button variant="primary" icon="plus" onClick={() => setCreating(true)}>New campaign</Button>} />
      <ErrorBar error={error} onRetry={() => void reload()} />
      {archived > 0 && (
        <div className="toolbar">
          <Segmented label="Show" value={show} onChange={setShow} items={[{ key: "active", label: "Active" }, { key: "archived", label: `Archived (${archived})` }]} />
        </div>
      )}
      {!data && !error && <div className="cards">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} h={176} r={14} />)}</div>}
      {data && list.length === 0 && (
        <div className="card">
          <EmptyState icon="send" title={show === "archived" ? "No archived campaigns" : "No campaigns yet"}
            action={show === "active" && <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>Create your first campaign</Button>}>
            {show === "active" && "Write a drafting brief once, then draft personalised emails for any leads you select."}
          </EmptyState>
        </div>
      )}
      {list.length > 0 && <div className="cards">{list.map((c) => <CampaignCard key={c.id} c={c} />)}</div>}
      {creating && <NewCampaign campaigns={data?.campaigns ?? []} onClose={() => setCreating(false)} />}
    </div>
  );
}

function NewCampaign({ campaigns, onClose }: { campaigns: CampaignRow[]; onClose: () => void }) {
  const [name, setName] = useState("");
  const [copyFrom, setCopyFrom] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const router = useRouter();

  async function create(e?: React.FormEvent) {
    e?.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const { id } = await api<{ id: number }>("/api/campaigns", { body: { name: name.trim(), copyFrom: copyFrom ? Number(copyFrom) : null } });
      router.push(`/campaigns/${id}`);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal title="New campaign" onClose={onClose} busy={busy}
      footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant="primary" pending={busy} disabled={!name.trim()} onClick={() => create()}>Create campaign</Button></>}>
      <ErrorBar error={err} />
      <form onSubmit={create}>
        <Field label="Name" htmlFor="nc-name"><input id="nc-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Gulf B2B UK — Nov" /></Field>
        <Field label="Start from" htmlFor="nc-copy" hint="Copying takes the drafting brief and subjects only; mailboxes, period and emails stay with the original.">
          <select id="nc-copy" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
            <option value="">A blank brief</option>
            {campaigns.map((c) => <option key={c.id} value={c.id}>Copy of “{c.name}”</option>)}
          </select>
        </Field>
      </form>
    </Modal>
  );
}
