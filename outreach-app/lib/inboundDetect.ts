// Pure detection of bounces and auto-replies on inbound mail.

export interface InboundView {
  from: string; // lower-cased address
  subject: string;
  text: string;
  headers: Map<string, string>; // lower-cased header names
  contentType?: string;
  inReplyTo?: string | null;
  references?: string | string[] | null;
}

/** Message-IDs this mail replies to (In-Reply-To first, then References), deduped. */
export function threadMessageIds(m: InboundView): string[] {
  const refs = !m.references ? [] : Array.isArray(m.references) ? m.references : [m.references];
  const ids = [m.inReplyTo ?? "", ...refs].map((s) => s.trim()).filter(Boolean);
  return [...new Set(ids)];
}

export function isBounce(m: InboundView): boolean {
  const local = m.from.split("@")[0];
  if (/^(mailer-daemon|postmaster|mail-daemon|bounces?)$/i.test(local)) return true;
  const ct = (m.contentType || m.headers.get("content-type") || "").toLowerCase();
  if (ct.includes("multipart/report") && ct.includes("delivery-status")) return true;
  return /^(undeliverable|delivery status notification|mail delivery (failed|subsystem)|returned mail|failure notice)/i.test(
    m.subject.trim(),
  );
}

/** Addresses named as failed recipients in a bounce body (DSN fields first, then any address). */
export function bouncedRecipients(text: string, candidates: Set<string>): string[] {
  const found = new Set<string>();
  const dsn = /(?:final|original)-recipient:\s*rfc822;\s*<?([^\s<>;]+@[^\s<>;]+)>?/gi;
  for (const m of text.matchAll(dsn)) found.add(m[1].toLowerCase());
  if (found.size === 0) {
    for (const m of text.matchAll(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)) {
      const a = m[0].toLowerCase();
      if (candidates.has(a)) found.add(a);
    }
  }
  return [...found];
}

export function isAutoReply(m: InboundView): boolean {
  const auto = (m.headers.get("auto-submitted") || "").toLowerCase();
  if (auto && auto !== "no") return true;
  if (m.headers.has("x-autoreply") || m.headers.has("x-autorespond")) return true;
  const prec = (m.headers.get("precedence") || "").toLowerCase();
  if (prec === "auto_reply") return true;
  return /^(out of (the )?office|automatic reply|auto(matic)?[- ]?reply|auto:|autoreply|away from)/i.test(m.subject.trim());
}
