// Announced provider pauses, shown on every panel the provider feeds. Each entry
// cites the provider's own notice and the date it was read; remove it when the
// provider resumes. `match` is a prefix of source ids (cycle::SourceRow.id).

export interface Notice { match: string; provider: string; text: string; url: string; read: string; from: string }

export const NOTICES: Notice[] = [
  {
    match: 'context:PortWatch', provider: 'IMF PortWatch',
    text: 'Updates will be suspended from early 2027 while PortWatch changes AIS data provider.',
    url: 'https://portwatch.imf.org/', read: '2026-12-29', from: '2027-01-01',
  },
];

/** Announced notices for a source id, whether or not the pause has started. */
export function noticesFor(id: string): Notice[] {
  return NOTICES.filter(n => id.startsWith(n.match));
}

/** Whether the pause is in effect at t. */
export function inEffect(n: Notice, t: number): boolean {
  return t >= Date.parse(n.from);
}
