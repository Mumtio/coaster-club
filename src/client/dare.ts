// "Challenge others": a shared link carries who dared and the score to beat.
// Share data is untrusted (anyone can edit a link), so it only ever shows a
// friendly line; it never touches ranking.

export type Dare = { by: string; score: number; park: string };

export function encodeDare(d: Dare): string {
  return JSON.stringify({ t: 'dare', by: d.by, s: d.score, p: d.park });
}

export function parseDare(raw: string | null | undefined, park: string): Dare | null {
  if (!raw || raw.length > 1024) return null;
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    if (o.t !== 'dare' || o.p !== park) return null;
    if (typeof o.by !== 'string' || !/^[\w-]{1,24}$/.test(o.by)) return null;
    if (typeof o.s !== 'number' || !Number.isInteger(o.s) || o.s < 0 || o.s > 100) return null;
    return { by: o.by, score: o.s, park };
  } catch {
    return null;
  }
}
