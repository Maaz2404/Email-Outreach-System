"use client";
import { useEffect, useMemo, useState } from "react";
import { api, fmtRel, useData, usePending } from "@/components/api";
import { Icon } from "@/components/icons";
import {
  Badge, Button, confirmDialog, EmptyState, ErrorBar, Field, Modal, MoreMenu, PageHeader,
  Segmented, Skeleton, toast,
} from "@/components/ui";

interface Preset {
  id: number; slug: string; name: string; industry: string; locations: string;
  headcount_min: number; headcount_max: number; est_revenue: string;
  titles: string; exclusions: string; offer: string; hot_signals: string;
  target_tab: string; created_at: string;
}

interface FinderRun {
  id: number; preset_id: number | null; preset_name: string; target_tab: string;
  batch_size: number; budget_mode: "free" | "subpenny"; extra_notes: string;
  prompt: string; status: "queued" | "running" | "done" | "cancelled";
  summary: string; hot_count: number; warm_count: number; spend_usd: number;
  created_at: string; completed_at: string | null;
}

const EMPTY_PRESET = {
  name: "", target_tab: "", industry: "", locations: "Tier 1 GCC (UAE, Saudi Arabia, Qatar, Kuwait, Oman, Bahrain) & Tier 2 SEA (Singapore, Malaysia)",
  headcount_min: 5, headcount_max: 25, est_revenue: "$300K–$3M",
  titles: "Founder, Owner, CEO, Managing Director, Operations Manager",
  exclusions: "<5 staff or >25–30 staff; enterprise chains; catch-all emails",
  offer: "", hot_signals: "",
};
type PresetForm = typeof EMPTY_PRESET & { id?: number };

function previewPrompt(p: Preset, batchSize: number, budgetMode: "free" | "subpenny", extraNotes: string): string {
  const budget = budgetMode === "subpenny"
    ? "Exhaust BOTH Treg :free daily pools (resets 00:00 UTC) and Monid $0.00 free endpoints fully first, then pre-approved for small paid overflow (Apify initial mass scrape, Treg paid overflow without :free capped via max_cost_usd, or sub-penny Monid calls) on qualified Hot/Warm leads."
    : "Strictly $0.00 FREE pools only — combine BOTH Treg :free daily endpoints and Monid $0.00 endpoints fully first (ask before any paid Apify/overflow call).";
  return [
    `Run lead-router to find ${batchSize} signal-verified leads for preset "${p.name}" and save them to the existing "${p.target_tab}" tab in Lead Engine (A:Y format, dedupe across all tabs first).`,
    "",
    "ICP Filters:",
    `- Industry / Keywords: ${p.industry}`,
    `- Locations: ${p.locations}`,
    `- Headcount: ${p.headcount_min}–${p.headcount_max} employees (hard-exclude <${p.headcount_min} and >${p.headcount_max + 5})`,
    p.est_revenue ? `- Est. Revenue: ${p.est_revenue}` : "",
    p.titles ? `- Decision-Maker Titles: ${p.titles}` : "",
    p.exclusions ? `- Hard Exclusions: ${p.exclusions}` : "",
    p.offer ? `- Core Offer / Angle: ${p.offer}` : "",
    p.hot_signals ? `- Hot Signals to Prioritize: ${p.hot_signals}` : "",
    extraNotes.trim() ? `- Extra Focus for This Run: ${extraNotes.trim()}` : "",
    "",
    "3-Stage Funnel & Tooling (Combine Treg :free + Monid $0.00 Daily Pools):",
    "1. Mass Initial List: Start by pulling a broad candidate list via Apify (Google Maps / directory scraper) or bulk search (treg.google.serp.maps:free, treg.companies.search:free, Monid apollo /mixed_people/api_search).",
    "2. Qualify & Discard First: Enforce headcount/revenue/geo/exclusions via $0.00 endpoints (treg.companies.enrich:free, hunter.companies.enrich:free, treg.people.search:free, treg.people.enrich:free, parallel.people.search:free, crawl4ai.web.extract.structured:free, treg.web.extract:free, Monid tinyfish /free/fetch) and DISCARD irrelevant rows before spending nourishment calls.",
    "3. Nourish Qualified Leads Only:",
    "   - LinkedIn (endpoint FIRST, before preview/Chrome browser): treg.linkedin.user.profile:free, treg.linkedin.user.posts:free, treg.linkedin.company.profile:free, treg.linkedin.company.posts:free + Monid sft /free/linkedin/*. Only fall back to preview browser if endpoints miss or daily free pools run out.",
    "   - Buying signals & hooks ($0.00): treg.google.maps.reviews:free, crawl4ai.trustpilot.business.reviews:free, treg.meta-ads.library.advertiser:free, treg.meta-ads.library.search:free, scrapecreators.v1-google-company-ads:free, treg.instagram.user.profile:free & posts:free (+ Monid sft /free/instagram/*), hirebase.companies.jobs:free, anyapi.linkedin.search.jobs:free, treg.google.serp.news:free, treg.web.search.news:free, and treg.youtube.search.videos:free / treg.x.user.posts:free / treg.reddit.search.posts:free for Column R.",
    "   - Email find, SMTP verify & catch-all resolution ($0.00): treg.people.email.find:free, blitzapi.people.email.find:free, thecompaniesapi.companies.email_pattern:free + Monid sft /free/people/enrich → verify via treg.people.email.verify:free, tomba.people.email.verify:free (50/day), millionverifier.people.email.verify:free → resolve catch-alls via filtrat.people.email.verify.resolve_catchall:free.",
    "",
    "Execution & Hygiene Rules:",
    `- Spend policy: ${budget}`,
    `- Direct decision-maker work email first; resolve catch-alls via filtrat.people.email.verify.resolve_catchall:free and NEVER include unresolved catch-all addresses. If only a generic inbox exists, flag as "Generic business inbox" and cap Fit at Warm (never Hot).`,
    `- Confirm an active LinkedIn /in/ profile (cross-check against website to drop fake/copycat profiles) and fill column R ("Personal hook / common ground") on every row.`,
  ].filter((l, i, arr) => l !== "" || (i > 0 && arr[i - 1] !== "")).join("\n").trim();
}

export default function FinderPage() {
  const { data: presetsData, error: pErr, reload: reloadPresets } = useData<{ presets: Preset[] }>("/api/finder/presets");
  const { data: runsData, error: rErr, reload: reloadRuns } = useData<{ runs: FinderRun[] }>("/api/finder/runs", 30_000);
  const { data: tabsData } = useData<{ tabs: { title: string }[] }>("/api/tabs");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [batchSize, setBatchSize] = useState(15);
  const [budgetMode, setBudgetMode] = useState<"free" | "subpenny">("free");
  const [extraNotes, setExtraNotes] = useState("");
  const [editing, setEditing] = useState<PresetForm | null>(null);
  const pend = usePending();

  const presets = presetsData?.presets ?? [];
  const runs = runsData?.runs ?? [];
  const tabs = (tabsData?.tabs ?? []).map((t) => t.title);

  useEffect(() => {
    if (selectedId === null && presets.length > 0) setSelectedId(presets[0].id);
  }, [presets, selectedId]);

  const active = presets.find((p) => p.id === selectedId) ?? presets[0] ?? null;
  const promptText = useMemo(
    () => (active ? previewPrompt(active, batchSize, budgetMode, extraNotes) : ""),
    [active, batchSize, budgetMode, extraNotes],
  );

  async function copyText(text: string, label = "Prompt copied — paste into T3 Code to run") {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(label);
    } catch {
      toast.error("Could not copy automatically — select the prompt text manually");
    }
  }

  async function queueAndCopy() {
    if (!active) return;
    await pend.run("queue", async () => {
      try {
        const { run } = await api<{ run: FinderRun }>("/api/finder/runs", {
          body: { presetId: active.id, batchSize, budgetMode, extraNotes },
        });
        await reloadRuns();
        await copyText(run.prompt, `Run #${run.id} queued & prompt copied — paste in T3 Code (or say "run queued finder")`);
      } catch (e) {
        toast.error((e as Error).message);
      }
    });
  }

  async function removePreset(p: Preset) {
    const ok = await confirmDialog({
      tone: "danger",
      title: `Delete preset “${p.name}”?`,
      body: "Your Google Sheet tab and existing leads are not touched.",
      confirmLabel: "Delete preset",
    });
    if (!ok) return;
    await pend.run(`del:${p.id}`, async () => {
      try {
        await api(`/api/finder/presets/${p.id}`, { method: "DELETE" });
        if (selectedId === p.id) setSelectedId(null);
        await reloadPresets();
        toast.success("Preset deleted");
      } catch (e) {
        toast.error((e as Error).message);
      }
    });
  }

  async function setRunStatus(r: FinderRun, status: FinderRun["status"]) {
    await pend.run(`run:${r.id}`, async () => {
      try {
        await api(`/api/finder/runs/${r.id}`, { method: "PATCH", body: { status } });
        await reloadRuns();
        toast.success(`Run #${r.id} marked ${status}`);
      } catch (e) {
        toast.error((e as Error).message);
      }
    });
  }

  async function removeRun(r: FinderRun) {
    await pend.run(`delrun:${r.id}`, async () => {
      try {
        await api(`/api/finder/runs/${r.id}`, { method: "DELETE" });
        await reloadRuns();
      } catch (e) {
        toast.error((e as Error).message);
      }
    });
  }

  return (
    <div>
      <PageHeader
        title="Find leads"
        subtitle="Pick an ICP preset or create a new one, then queue & run it in T3 Code using combined Treg :free + Monid MCP daily pools."
        actions={<Button variant="primary" icon="plus" onClick={() => setEditing({ ...EMPTY_PRESET })}>New ICP preset</Button>}
      />
      <ErrorBar error={pErr || rErr} onRetry={() => { void reloadPresets(); void reloadRuns(); }} />

      <h2 style={{ marginTop: 4 }}>ICP Presets</h2>
      {!presetsData && !pErr && <div className="cards"><Skeleton h={170} r={14} /><Skeleton h={170} r={14} /></div>}
      {presetsData && presets.length === 0 && (
        <div className="card">
          <EmptyState icon="sparkle" title="No ICP presets yet" action={<Button variant="primary" icon="plus" onClick={() => setEditing({ ...EMPTY_PRESET })}>Create preset</Button>}>
            Save your target industry, locations, headcount, and revenue filters as reusable presets.
          </EmptyState>
        </div>
      )}
      {presets.length > 0 && (
        <div className="cards">
          {presets.map((p) => {
            const on = active?.id === p.id;
            return (
              <div
                key={p.id}
                className="card mb-card"
                style={{
                  cursor: "pointer",
                  borderColor: on ? "var(--accent)" : undefined,
                  boxShadow: on ? "var(--ring)" : undefined,
                }}
                onClick={() => setSelectedId(p.id)}
              >
                <div className="row between" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="row tight">
                      <strong className="truncate">{p.name}</strong>
                      {on && <span className="pill accent"><span className="dot" />Selected</span>}
                    </div>
                    <div className="card-sub truncate">Tab: <strong>{p.target_tab}</strong></div>
                  </div>
                  <div onClick={(e) => e.stopPropagation()}>
                    <MoreMenu items={[
                      { label: "Edit preset", icon: "edit", onClick: () => setEditing({ ...p }) },
                      "sep",
                      { label: "Delete preset…", icon: "trash", danger: true, onClick: () => void removePreset(p) },
                    ]} />
                  </div>
                </div>
                <div className="row tight">
                  <span className="chip plain">{p.headcount_min}–{p.headcount_max} staff</span>
                  {p.est_revenue && <span className="chip plain">{p.est_revenue}</span>}
                </div>
                <div className="small-text text-2" style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                  <strong>Locations:</strong> {p.locations || "—"}
                </div>
                <div className="small-text muted" style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                  <strong>Industry:</strong> {p.industry || "—"}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {active && (
        <div className="card card-pad mt-4">
          <div className="row between mb-3">
            <div>
              <h3>Run in T3 Code · {active.name}</h3>
              <div className="card-sub">Writes deduped, signal-verified leads straight into <strong>{active.target_tab}</strong> using combined Treg :free + Monid MCP pools.</div>
            </div>
            <div className="row tight">
              <Button size="sm" icon="copy" onClick={() => void copyText(promptText)}>Copy prompt only</Button>
              <Button variant="primary" icon="sparkle" pending={pend.is("queue")} onClick={() => void queueAndCopy()}>Queue & copy for T3 Code</Button>
            </div>
          </div>

          <div className="grid3 mb-3">
            <Field label="Batch size" htmlFor="fn-batch" hint="Number of qualified leads to source (no hard cap).">
              <input id="fn-batch" type="number" min={1} value={batchSize} onChange={(e) => setBatchSize(Math.max(1, Math.trunc(Number(e.target.value) || 1)))} />
            </Field>
            <Field label="Spend mode" hint="Uses combined Treg :free + Monid $0 pools fully first.">
              <Segmented label="Spend mode" value={budgetMode} onChange={setBudgetMode} items={[
                { key: "free", label: "Free only ($0)" },
                { key: "subpenny", label: "Free + Small paid" },
              ]} />
            </Field>
            <Field label="Extra focus (optional)" htmlFor="fn-note" hint="Narrow to specific cities, sub-vertical, or angle.">
              <input id="fn-note" value={extraNotes} onChange={(e) => setExtraNotes(e.target.value)} placeholder="e.g. Dubai & Riyadh dental clinics only" />
            </Field>
          </div>

          <details>
            <summary className="small-text muted" style={{ cursor: "pointer" }}>Preview generated T3 Code prompt</summary>
            <pre className="mono small-text mt-2" style={{ whiteSpace: "pre-wrap", background: "var(--surface-2)", padding: 12, borderRadius: "var(--r-sm)", margin: "8px 0 0", overflowX: "auto" }}>
              {promptText}
            </pre>
          </details>
        </div>
      )}

      <h2>Run Queue & History</h2>
      {runs.length === 0 ? (
        <div className="card"><EmptyState icon="clock" title="No runs queued yet">Pick a preset above and click <strong>Queue & copy for T3 Code</strong>, then paste in T3 Code or say <code>run queued finder</code>.</EmptyState></div>
      ) : (
        <div className="card table-card">
          <div className="table-scroll free">
            <table>
              <thead>
                <tr><th>#</th><th>Preset & Tab</th><th>Batch / Mode</th><th>Status</th><th>Results</th><th>When</th><th /></tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id}>
                    <td className="num muted small-text">#{r.id}</td>
                    <td>
                      <div className="cell-strong">{r.preset_name}</div>
                      <div className="cell-sub">Tab: {r.target_tab}{r.extra_notes ? ` · ${r.extra_notes}` : ""}</div>
                    </td>
                    <td className="small-text nowrap">{r.batch_size} leads · {r.budget_mode === "subpenny" ? "Sub-penny" : "Free ($0)"}</td>
                    <td><Badge value={r.status === "done" ? "ok" : r.status === "queued" ? "scheduled" : r.status} /></td>
                    <td className="small-text">
                      {r.status === "done"
                        ? <>{r.hot_count} Hot · {r.warm_count} Warm · ${r.spend_usd.toFixed(3)}{r.summary ? <div className="cell-sub truncate" style={{ maxWidth: 240 }}>{r.summary}</div> : null}</>
                        : <span className="muted">Waiting for T3 Code</span>}
                    </td>
                    <td className="small-text muted nowrap">{fmtRel(r.created_at)}</td>
                    <td>
                      <div className="row tight" style={{ flexWrap: "nowrap", justifyContent: "flex-end" }}>
                        <Button size="sm" variant="ghost" icon="copy" title="Copy prompt" onClick={() => void copyText(r.prompt)} />
                        {r.status !== "done" && (
                          <Button size="sm" variant="ghost" icon="check" title="Mark done" pending={pend.is(`run:${r.id}`)} onClick={() => void setRunStatus(r, "done")} />
                        )}
                        <Button size="sm" variant="ghost" icon="trash" title="Delete run" pending={pend.is(`delrun:${r.id}`)} onClick={() => void removeRun(r)} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {editing && (
        <PresetModal
          initial={editing}
          tabs={tabs}
          onClose={() => setEditing(null)}
          onSaved={async (p) => { setEditing(null); await reloadPresets(); setSelectedId(p.id); }}
        />
      )}
    </div>
  );
}

function PresetModal({ initial, tabs, onClose, onSaved }: {
  initial: PresetForm; tabs: string[]; onClose: () => void; onSaved: (p: Preset) => void;
}) {
  const [f, setF] = useState<PresetForm>(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (patch: Partial<PresetForm>) => setF((x) => ({ ...x, ...patch }));
  const isEdit = Boolean(f.id);

  async function save() {
    if (!f.name.trim() || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const { id, ...body } = f;
      const res = id
        ? await api<{ preset: Preset }>(`/api/finder/presets/${id}`, { method: "PATCH", body })
        : await api<{ preset: Preset }>("/api/finder/presets", { body });
      toast.success(isEdit ? "Preset saved" : "Preset created");
      onSaved(res.preset);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={isEdit ? `Edit ${f.name}` : "New ICP preset"}
      onClose={onClose}
      wide
      busy={busy}
      footer={<>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="primary" pending={busy} disabled={!f.name.trim()} onClick={save}>{isEdit ? "Save preset" : "Create preset"}</Button>
      </>}
    >
      <ErrorBar error={err} onClose={() => setErr(null)} />
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="grid2" style={{ gap: "0 16px" }}>
          <Field label="Preset name" htmlFor="ip-name">
            <input id="ip-name" autoFocus value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. GCC Boutique Dental Clinics" />
          </Field>
          <Field label="Target Lead Engine tab" htmlFor="ip-tab" hint="Pick an existing tab or type a new tab name.">
            <input id="ip-tab" list="sheet-tabs-list" value={f.target_tab} onChange={(e) => set({ target_tab: e.target.value })} placeholder="e.g. Healthcare Clinics" />
            <datalist id="sheet-tabs-list">{tabs.map((t) => <option key={t} value={t} />)}</datalist>
          </Field>
        </div>
        <Field label="Industry / keywords" htmlFor="ip-ind">
          <textarea id="ip-ind" value={f.industry} onChange={(e) => set({ industry: e.target.value })} style={{ minHeight: 64 }} placeholder="e.g. Private dental, dermatology, aesthetics, physio clinics" />
        </Field>
        <div className="grid3">
          <Field label="Min headcount" htmlFor="ip-hmin">
            <input id="ip-hmin" type="number" min={1} value={f.headcount_min} onChange={(e) => set({ headcount_min: Number(e.target.value) })} />
          </Field>
          <Field label="Max headcount" htmlFor="ip-hmax">
            <input id="ip-hmax" type="number" min={1} value={f.headcount_max} onChange={(e) => set({ headcount_max: Number(e.target.value) })} />
          </Field>
          <Field label="Est. revenue" htmlFor="ip-rev">
            <input id="ip-rev" value={f.est_revenue} onChange={(e) => set({ est_revenue: e.target.value })} placeholder="e.g. $300K–$3M" />
          </Field>
        </div>
        <Field label="Locations" htmlFor="ip-loc">
          <input id="ip-loc" value={f.locations} onChange={(e) => set({ locations: e.target.value })} placeholder="e.g. UAE, Saudi Arabia, Qatar, Singapore, Malaysia" />
        </Field>
        <Field label="Decision-maker titles" htmlFor="ip-tit">
          <input id="ip-tit" value={f.titles} onChange={(e) => set({ titles: e.target.value })} placeholder="e.g. Founder, Owner, Clinic Director, CEO" />
        </Field>
        <Field label="Hard exclusions" htmlFor="ip-exc">
          <textarea id="ip-exc" value={f.exclusions} onChange={(e) => set({ exclusions: e.target.value })} style={{ minHeight: 60 }} placeholder="e.g. <5 staff, >30 staff, hospitals, enterprise chains, catch-all emails" />
        </Field>
        <Field label="Core offer / workflow leak" htmlFor="ip-off">
          <textarea id="ip-off" value={f.offer} onChange={(e) => set({ offer: e.target.value })} style={{ minHeight: 60 }} />
        </Field>
        <Field label="Hot signals to prioritize" htmlFor="ip-sig">
          <textarea id="ip-sig" value={f.hot_signals} onChange={(e) => set({ hot_signals: e.target.value })} style={{ minHeight: 60 }} />
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
