import { test } from "node:test";
import assert from "node:assert/strict";
import { chat, providers, stripThinking } from "../lib/llm.ts";

function withEnv(env: Record<string, string>, fn: () => Promise<void> | void) {
  const keys = ["EXPERIENTIAL_LABS_API_KEY", "EXPERIENTIAL_LABS_MODELS", "EXPERIENTIAL_LABS_ALLOW_PAID", "GEMINI_API_KEY", "GEMINI_MODELS", "GROQ_API_KEY", "GROQ_MODELS", "GROQ_MODEL", "OPENROUTER_API_KEY", "NVIDIA_API_KEY", "LLM_BASE_URL", "LLM_MODEL"];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  for (const k of keys) delete process.env[k];
  Object.assign(process.env, env);
  return Promise.resolve(fn()).finally(() => {
    for (const k of keys) saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]!);
  });
}

test("experiential models are forced to :free unless paid is allowed", () =>
  withEnv({ EXPERIENTIAL_LABS_API_KEY: "x", EXPERIENTIAL_LABS_MODELS: "gpt-6-luna, gemini-4-neon:free" }, () => {
    assert.deepEqual(providers()[0].models, ["gpt-6-luna:free", "gemini-4-neon:free"]);
    process.env.EXPERIENTIAL_LABS_ALLOW_PAID = "1";
    assert.deepEqual(providers()[0].models, ["gpt-6-luna", "gemini-4-neon:free"]);
  }));

test("order is gemini (gemini-4-hydrogen first), experiential, groq", () =>
  withEnv({ GROQ_API_KEY: "g", GEMINI_API_KEY: "m", EXPERIENTIAL_LABS_API_KEY: "x" }, () => {
    const ps = providers();
    assert.deepEqual(ps.map((p) => p.name), ["gemini", "experiential", "groq"]);
    assert.equal(ps[0].models[0], "gemini-4-hydrogen");
  }));

test("stripThinking removes inline reasoning", () => {
  assert.equal(stripThinking("<think>hmm\nok</think>\nSubject: Hi"), "Subject: Hi");
});

test("falls through 403 / 503 to the next model, and cools the failed ones down", () =>
  withEnv({ EXPERIENTIAL_LABS_API_KEY: "x", GEMINI_API_KEY: "m", GEMINI_MODELS: "busy-model,good-model" }, async () => {
    const calls: string[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      calls.push(body.model);
      if (body.model === "busy-model") return new Response("busy", { status: 503 });
      if (body.model === "good-model") return new Response("promo ended", { status: 403 });
      assert.equal(body.reasoning_effort, "low");
      assert.ok(body.max_tokens >= 4000, "reasoning models get a max_tokens floor");
      return Response.json({ choices: [{ message: { content: "<think>x</think>Hello" } }] });
    }) as typeof fetch;
    try {
      assert.equal(await chat([{ role: "user", content: "hi" }], { maxTokens: 50 }), "Hello");
      assert.deepEqual(calls, ["busy-model", "good-model", "gpt-6-luna:free"]);
      calls.length = 0;
      assert.equal(await chat([{ role: "user", content: "hi" }]), "Hello");
      assert.deepEqual(calls, ["gpt-6-luna:free"], "failed models are skipped while cooling down");
    } finally {
      globalThis.fetch = realFetch;
    }
  }));

test("extractJson tolerates fences and a trailing comma", async () => {
  const { extractJson } = await import("../lib/prompts.ts");
  assert.deepEqual(extractJson('```json\n{"subject":"hi","body":"a, b",\n}\n```'), { subject: "hi", body: "a, b" });
});
