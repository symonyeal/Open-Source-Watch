// Event tags: icon and colour, shared by the event list, the map markers and the legend.
export const TAG_STYLE: Record<string, { icon: string; color: string }> = {
  MISSILE: { icon: '🚀', color: '#ff3366' },
  AIRSTRIKE: { icon: '💥', color: '#ff3366' },
  STRIKE: { icon: '✦', color: '#ff6600' },
  ROCKET: { icon: '🎯', color: '#ff6600' },
  DRONE: { icon: '✈', color: '#ffaa00' },
  INTERCEPTION: { icon: '🛡', color: '#00ff88' },
  NUCLEAR: { icon: '☢', color: '#aa66ff' },
  REPORT: { icon: '📰', color: '#00aaff' },
};

export const tagStyle = (t: string) => TAG_STYLE[t] ?? TAG_STYLE.REPORT;

/** Deterministic offset in [-0.075, 0.075] degrees from a key, so markers at one named place do not stack and do not move on re-render. */
export function jitter(key: string): [number, number] {
  let h = 2166136261;
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const u = (h >>> 0) / 2 ** 32;
  const v = (Math.imul(h, 2654435761) >>> 0) / 2 ** 32;
  return [(u - 0.5) * 0.15, (v - 0.5) * 0.15];
}
