import { randomInt } from "node:crypto";

export interface WeightedDrawItem {
  /** Stable customer key — same key never wins twice in one draw. */
  key: string;
  /** Ticket weight (positive integer). */
  weight: number;
}

export interface WeightedDrawPick<T extends WeightedDrawItem> {
  key: string;
  /** Aggregated weight of the winner at draw time. */
  weightAtDraw: number;
  /** Original sample entry for the winning customer. */
  sample: T;
}

export type RandomIntFn = (maxExclusive: number) => number;

/** Default RNG: Node crypto.randomInt (uniform [0, maxExclusive)). */
export const cryptoRandomInt: RandomIntFn = (maxExclusive) =>
  randomInt(maxExclusive);

function positiveWeight(w: number): number {
  if (!Number.isFinite(w)) return 0;
  const n = Math.floor(w);
  return n > 0 ? n : 0;
}

/**
 * Weighted draw WITHOUT replacement — aggregate equal keys first so no
 * customer can win more than one prize in the same draw. Pure: inject `rng`
 * for deterministic tests. Returns at most min(uniqueCustomers, prizeCount).
 */
export function weightedDrawWithoutReplacement<T extends WeightedDrawItem>(
  items: readonly T[],
  prizeCount: number,
  rng: RandomIntFn = cryptoRandomInt,
): Array<WeightedDrawPick<T>> {
  if (prizeCount <= 0 || items.length === 0) return [];

  // Aggregate tickets per key.
  const aggregated = new Map<string, { weight: number; sample: T }>();
  for (const item of items) {
    const w = positiveWeight(item.weight);
    if (w <= 0) continue;
    const prev = aggregated.get(item.key);
    if (prev) prev.weight += w;
    else aggregated.set(item.key, { weight: w, sample: item });
  }
  const pool = [...aggregated.entries()].map(([key, v]) => ({
    key,
    weight: v.weight,
    sample: v.sample,
  }));
  if (pool.length === 0) return [];

  const picks: Array<WeightedDrawPick<T>> = [];
  const remaining = [...pool];
  const count = Math.min(Math.trunc(prizeCount), remaining.length);

  for (let i = 0; i < count; i++) {
    const total = remaining.reduce((s, e) => s + e.weight, 0);
    if (total <= 0) break;
    const r = rng(total);
    if (!Number.isInteger(r) || r < 0 || r >= total) {
      throw new Error("RNG returned an out-of-range value");
    }
    let acc = 0;
    let idx = remaining.length - 1;
    for (let j = 0; j < remaining.length; j++) {
      acc += remaining[j].weight;
      if (r < acc) {
        idx = j;
        break;
      }
    }
    const [picked] = remaining.splice(idx, 1);
    picks.push({
      key: picked.key,
      weightAtDraw: picked.weight,
      sample: picked.sample,
    });
  }
  return picks;
}

const CLAIM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Human-friendly claim code (e.g. "LD-7K9M2Q4X"). */
export function generateLuckyDrawClaimCode(): string {
  let out = "";
  for (let i = 0; i < 8; i++) {
    out += CLAIM_ALPHABET[randomInt(CLAIM_ALPHABET.length)];
  }
  return `LD-${out}`;
}
