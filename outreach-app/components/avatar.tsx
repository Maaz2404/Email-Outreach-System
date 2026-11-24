export function initials(s: string): string {
  const w = s.replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] ?? "?") + (w[1]?.[0] ?? "")).toUpperCase();
}

export function avatarColor(s: string): string {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `hsl(${h} 52% 48%)`;
}

/** Coloured initials square; the colour is stable per name. */
export function Avatar({ name, size = 30, round }: { name: string; size?: number; round?: boolean }) {
  return (
    <span className="avatar" title={name}
      style={{ background: avatarColor(name || "?"), width: size, height: size, fontSize: Math.round(size * 0.38), borderRadius: round ? "50%" : Math.round(size * 0.27) }}>
      {initials(name || "?")}
    </span>
  );
}
