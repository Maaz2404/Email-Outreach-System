// Free OpenAI-compatible LLM endpoints. Every (provider, model) pair is tried in order until one answers.
// Verified 2026-11-21 against live keys:
//   Experiential Labs  gpt-6-luna:free (cost 0; ":free" never bills, it 429s when the allowance is used up)
//   Gemini             gemini-3.5-flash-lite OK; gemini-4-hydrogen free but often 503 (high demand)
//   Groq               qwen/qwen3.8-27b, openai/gpt-oss-120b (llama-3.3-70b is gone)
// Models are comma-separated env lists, so swapping a promo model needs no code change.
import type { ChatMessage } from "./prompts.ts";

export interface Provider {
  name: string;
  baseUrl: string;
  apiKey: string;
  models: string[];
  /** Reasoning models spend output tokens on thinking, so they need a higher max_tokens floor. */
  reasoning: boolean;
  /** Extra / overridden request fields. */
  body: (opts: { temperature: number }) => Record<string, unknown>;
}

const list = (v: string | undefined, fallback: string[]) =>
  v ? v.split(",").map((s) => s.trim()).filter(Boolean) : fallback;

export function providers(): Provider[] {
  const e = process.env;
  const out: Provider[] = [];
  if (e.EXPERIENTIAL_LABS_API_KEY) {
    const allowPaid = e.EXPERIENTIAL_LABS_ALLOW_PAID === "1";
    out.push({
      name: "experiential",
      baseUrl: "https://api.experientiallabs.ai/v1",
      apiKey: e.EXPERIENTIAL_LABS_API_KEY,
      // Force the ":free" suffix unless paid use is explicitly allowed, so this can never spend credits.
      models: list(e.EXPERIENTIAL_LABS_MODELS, ["gpt-6-luna:free"]).map((m) => (allowPaid || m.endsWith(":free") ? m : `${m}:free`)),
      reasoning: true,
      // gpt-6-luna only accepts temperature with reasoning "none"; low effort is the better trade for copy.
      body: () => ({ reasoning_effort: "low" }),
    });
  }
  if (e.GEMINI_API_KEY)
    out.push({
      name: "gemini",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      apiKey: e.GEMINI_API_KEY,
      models: list(e.GEMINI_MODELS, ["gemini-3.5-flash-lite", "gemini-4-hydrogen"]),
      reasoning: true,
      body: ({ temperature }) => ({ reasoning_effort: "low", temperature }),
    });
  if (e.GROQ_API_KEY)
    out.push({
      name: "groq",
      baseUrl: "https://api.groq.com/openai/v1",
      apiKey: e.GROQ_API_KEY,
      models: list(e.GROQ_MODELS || e.GROQ_MODEL, ["qwen/qwen3.8-27b", "openai/gpt-oss-120b"]),
      reasoning: true,
      body: ({ temperature }) => ({ temperature }),
    });
  if (e.OPENROUTER_API_KEY)
    out.push({
      name: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: e.OPENROUTER_API_KEY,
      models: list(e.OPENROUTER_MODELS || e.OPENROUTER_MODEL, ["meta-llama/llama-3.3-70b-instruct:free"]),
      reasoning: false,
      body: ({ temperature }) => ({ temperature }),
    });
  if (e.NVIDIA_API_KEY)
    out.push({
      name: "nvidia",
      baseUrl: "https://integrate.api.nvidia.com/v1",
      apiKey: e.NVIDIA_API_KEY,
      models: list(e.NVIDIA_MODELS || e.NVIDIA_MODEL, ["meta/llama-3.3-70b-instruct"]),
      reasoning: false,
      body: ({ temperature }) => ({ temperature }),
    });
  if (e.LLM_BASE_URL && e.LLM_MODEL)
    out.push({
      name: "custom",
      baseUrl: e.LLM_BASE_URL.replace(/\/$/, ""),
      apiKey: e.LLM_API_KEY || "",
      models: list(e.LLM_MODEL, []),
      reasoning: false,
      body: ({ temperature }) => ({ temperature }),
    });
  return out;
}

// After a 429/503 a model is skipped for a while instead of being hammered on every draft.
const g = globalThis as unknown as { __llmCooldown?: Map<string, number> };
const cooldown = (g.__llmCooldown ??= new Map<string, number>());

/** Reasoning models sometimes inline their thinking; drafts must only contain the answer. */
export function stripThinking(s: string): string {
  return s.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

export async function chat(messages: ChatMessage[], opts: { temperature?: number; maxTokens?: number } = {}): Promise<string> {
  const ps = providers();
  if (ps.length === 0)
    throw new Error("No LLM provider configured (set EXPERIENTIAL_LABS_API_KEY, GEMINI_API_KEY or GROQ_API_KEY).");
  const temperature = opts.temperature ?? 0.7;
  const errors: string[] = [];
  for (const p of ps) {
    for (const model of p.models) {
      const key = `${p.name}/${model}`;
      const until = cooldown.get(key) ?? 0;
      if (until > Date.now()) {
        errors.push(`${key}: cooling down`);
        continue;
      }
      const wanted = opts.maxTokens ?? 800;
      const max_tokens = p.reasoning ? Math.max(wanted, 4000) : wanted;
      try {
        const res = await fetch(`${p.baseUrl}/chat/completions`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${p.apiKey}` },
          body: JSON.stringify({ model, messages, max_tokens, ...p.body({ temperature }) }),
          signal: AbortSignal.timeout(90_000),
        });
        if (!res.ok) {
          if (res.status === 429 || res.status === 503) {
            const retryAfter = Number(res.headers.get("retry-after"));
            cooldown.set(key, Date.now() + (retryAfter > 0 ? retryAfter * 1000 : 120_000));
          } else if (res.status === 403 || res.status === 404) {
            cooldown.set(key, Date.now() + 6 * 3600_000); // promo ended / model gone: don't retry for hours
          }
          errors.push(`${key}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
          continue;
        }
        const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
        const content = stripThinking(data.choices?.[0]?.message?.content ?? "");
        if (content) return content;
        errors.push(`${key}: empty response`);
      } catch (e) {
        errors.push(`${key}: ${(e as Error).message}`);
      }
    }
  }
  throw new Error(`All LLM providers failed. ${errors.join(" | ")}`);
}
