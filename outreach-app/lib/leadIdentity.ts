// A Lead is identified by Website (domain) + Contact (name). See GLOSSARY.md.

export function normalizeDomain(website: string): string {
  let s = (website || "").trim().toLowerCase();
  s = s.replace(/^[a-z]+:\/\//, "");
  s = s.replace(/^www\./, "");
  s = s.split(/[/?#]/)[0];
  return s.replace(/:\d+$/, "");
}

export function normalizeName(contact: string): string {
  return (contact || "").trim().toLowerCase().replace(/\s+/g, " ");
}

export function leadKey(website: string, contact: string): string {
  return `${normalizeDomain(website)}|${normalizeName(contact)}`;
}

const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[a-z]{2,}$/i;

export function isValidEmail(value: string): boolean {
  return EMAIL_RE.test((value || "").trim());
}

export function normalizeEmail(value: string): string {
  return (value || "").trim().toLowerCase();
}

export function emailDomain(address: string): string {
  const at = address.lastIndexOf("@");
  return at === -1 ? "" : address.slice(at + 1).toLowerCase();
}

// Mailbox providers: same-domain matching is meaningless for these.
export const FREE_MAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.uk", "hotmail.com", "hotmail.co.uk",
  "outlook.com", "live.com", "msn.com", "icloud.com", "me.com", "aol.com", "proton.me",
  "protonmail.com", "gmx.com", "zoho.com", "yandex.com", "mail.com",
]);
