// Free OpenAI-compatible LLM endpoints, tried in order until one answers.
import type { ChatMessage } from "./prompts.ts";

interface Provider {
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export function providers(): Provider[] {
  const e = process.env;
  const list: Provider[] = [];
  if (e.NVIDIA_API_KEY)
    list.push({ name: "nvidia", baseUrl: "https://integrate.api.nvidia.com/v1", apiKey: e.NVIDIA_API_KEY, model: e.NVIDIA_MODEL || "meta/llama-3.3-70b-instruct" });
  if (e.GROQ_API_KEY)
    list.push({ name: "groq", baseUrl: "https://api.groq.com/openai/v1", apiKey: e.GROQ_API_KEY, model: e.GROQ_MODEL || "llama-3.3-70b-versatile" });
  if (e.OPENROUTER_API_KEY)
    list.push({ name: "openrouter", baseUrl: "https://openrouter.ai/api/v1", apiKey: e.OPENROUTER_API_KEY, model: e.OPENROUTER_MODEL || "meta-llama/llama-3.3-70b-instruct:free" });
  if (e.LLM_BASE_URL && e.LLM_MODEL)
    list.push({ name: "custom", baseUrl: e.LLM_BASE_URL.replace(/\/$/, ""), apiKey: e.LLM_API_KEY || "", model: e.LLM_MODEL });
  return list;
}

export async function chat(messages: ChatMessage[], opts: { temperature?: number; maxTokens?: number } = {}): Promise<string> {
  const ps = providers();
  if (ps.length === 0) throw new Error("No LLM provider configured (set NVIDIA_API_KEY, GROQ_API_KEY or OPENROUTER_API_KEY).");
  const errors: string[] = [];
  for (const p of ps) {
    try {
      const res = await fetch(`${p.baseUrl}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${p.apiKey}` },
        body: JSON.stringify({ model: p.model, messages, temperature: opts.temperature ?? 0.7, max_tokens: opts.maxTokens ?? 800 }),
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok) {
        errors.push(`${p.name}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
        continue;
      }
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const content = data.choices?.[0]?.message?.content;
      if (content) return content;
      errors.push(`${p.name}: empty response`);
    } catch (e) {
      errors.push(`${p.name}: ${(e as Error).message}`);
    }
  }
  throw new Error(`All LLM providers failed. ${errors.join(" | ")}`);
}
