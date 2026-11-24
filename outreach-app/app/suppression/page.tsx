"use client";
import { useMemo, useState } from "react";
import { api, fmtRel, plural, useData, usePending } from "@/components/api";
import { Icon } from "@/components/icons";
import { Button, confirmDialog, EmptyState, ErrorBar, PageHeader, SkeletonRows, toast } from "@/components/ui";

interface Item { id: number; value: string; type: string; reason: string; created_at: string }

export default function SuppressionPage() {
  const { data, error, reload } = useData<{ items: Item[] }>("/api/suppression");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [q, setQ] = useState("");
  const pend = usePending();
  const items = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (data?.items ?? []).filter((i) => !n || i.value.toLowerCase().includes(n) || (i.reason ?? "").toLowerCase().includes(n));
  }, [data, q]);
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$|^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(value.trim());

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    await pend.run("add", async () => {
      try {
        await api("/api/suppression", { body: { value: value.trim(), reason } });
        toast.success(`${value.trim()} will never be emailed`);
        setValue("");
        setReason("");
        await reload();
      } catch (e) {
        toast.error((e as Error).message);
      }
    });
  }

  async function remove(i: Item) {
    const ok = await confirmDialog({ tone: "danger", title: `Remove ${i.value}?`, confirmLabel: "Remove",
      body: `${i.type === "domain" ? "Everyone at this domain" : "This address"} can be emailed again by any campaign.${i.reason ? `\n\nIt was added because: ${i.reason}` : ""}` });
    if (!ok) return;
    await pend.run(`del:${i.id}`, async () => {
      try {
        await api(`/api/suppression?id=${i.id}`, { method: "DELETE" });
        toast.success(`${i.value} removed from the list`);
        await reload();
      } catch (e) {
        toast.error((e as Error).message);
      }
    });
  }

  return (
    <div>
      <PageHeader title="Suppression list" subtitle="Never emailed again, from any mailbox or campaign. Adding one cancels anything still waiting to go out to it." />
      <ErrorBar error={error} onRetry={() => void reload()} />
      <form className="card card-pad mb-3" onSubmit={add}>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <div className="field grow" style={{ margin: 0, minWidth: 220 }}>
            <label htmlFor="sp-v">Address or domain</label>
            <input id="sp-v" className="w-full" placeholder="name@company.com or company.com" value={value} onChange={(e) => setValue(e.target.value)} />
          </div>
          <div className="field grow" style={{ margin: 0, minWidth: 180 }}>
            <label htmlFor="sp-r">Reason <span className="muted">(optional)</span></label>
            <input id="sp-r" className="w-full" placeholder="e.g. asked not to be contacted" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <Button variant="primary" icon="plus" type="submit" pending={pend.is("add")} disabled={!valid}>Add</Button>
        </div>
        <div className="hint small-text muted mt-2">An address blocks one person; a domain blocks the whole company.</div>
      </form>

      {!data && !error && <SkeletonRows rows={5} cols={4} />}
      {data && data.items.length === 0 && <div className="card"><EmptyState icon="shield" title="No one suppressed">Bounces and not-interested replies are added here automatically.</EmptyState></div>}
      {data && data.items.length > 0 && (
        <>
          <div className="toolbar">
            <div className="input-icon search"><Icon name="search" /><input placeholder="Search the list…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the suppression list" /></div>
            <span className="grow" />
            <span className="muted small-text">{q ? `${items.length} of ${data.items.length}` : plural(data.items.length, "entry", "entries")}</span>
          </div>
          <div className="card table-card"><div className="table-scroll">
            <table>
              <thead><tr><th>Address or domain</th><th>Type</th><th>Reason</th><th>Added</th><th aria-label="Actions" /></tr></thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id}>
                    <td className="mono">{i.value}</td>
                    <td><span className={`pill ${i.type === "domain" ? "accent" : ""}`}><span className="dot" />{i.type === "domain" ? "Domain" : "Address"}</span></td>
                    <td className="text-2 small-text">{i.reason || <span className="muted">—</span>}</td>
                    <td className="small-text muted nowrap" title={i.created_at}>{fmtRel(i.created_at)}</td>
                    <td style={{ textAlign: "right" }}><Button size="sm" variant="ghost" icon="trash" aria-label={`Remove ${i.value}`} pending={pend.is(`del:${i.id}`)} onClick={() => remove(i)} /></td>
                  </tr>
                ))}
                {items.length === 0 && <tr><td colSpan={5} className="muted">No entries match “{q}”.</td></tr>}
              </tbody>
            </table>
          </div></div>
        </>
      )}
    </div>
  );
}
