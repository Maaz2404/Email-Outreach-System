import { NextResponse } from "next/server";

export function ok(data: unknown = { ok: true }, status = 200) {
  return NextResponse.json(data, { status });
}

/** Wrap a route handler: thrown errors become `{error}` JSON with status 400. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<unknown> | unknown) {
  return async (...args: A) => {
    try {
      const out = await fn(...args);
      return out instanceof Response ? out : ok(out ?? { ok: true });
    } catch (e) {
      console.error(e);
      return NextResponse.json({ error: (e as Error).message }, { status: 400 });
    }
  };
}

export async function body<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    return {} as T;
  }
}

export type IdCtx = { params: Promise<{ id: string }> };

export async function idOf(ctx: IdCtx): Promise<number> {
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id)) throw new Error("Bad id");
  return id;
}
