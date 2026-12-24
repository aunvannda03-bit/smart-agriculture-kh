// Text search that finds the same word and similar words, in Khmer and English.
// Khmer has no spaces between words, so similarity is measured on short letter groups (bigrams)
// as well as on whole words: "ស្រូវ" finds "ស្រូវប្រាំង", and "fertiliser" finds "fertilizer".

/** Lower-case, drop invisible joiners and punctuation, collapse spaces. */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFC')
    .replace(/[​-‍⁠﻿]/g, '') // zero-width characters often typed inside Khmer words
    .replace(/[.,!?;:()[\]{}"'“”‘’«»។៕៖ៗ/\\|_\-–—]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  const t = s.replace(/\s+/g, '');
  for (let i = 0; i < t.length - 1; i++) {
    const g = t.slice(i, i + 2);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

/** Dice coefficient between the query's bigrams and the best-matching stretch of the text. */
function bigramCover(q: string, text: string): number {
  const qb = bigrams(q);
  const total = [...qb.values()].reduce((a, b) => a + b, 0);
  if (!total) return 0;
  const tb = bigrams(text);
  let hit = 0;
  for (const [g, c] of qb) hit += Math.min(c, tb.get(g) ?? 0);
  return hit / total;
}

/** Edit distance up to a small limit (returns limit + 1 when larger). */
function editDistance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > limit) return limit + 1;
    prev = cur;
  }
  return prev[b.length];
}

export type MatchKind = 'exact' | 'similar';

/**
 * Scores how well `text` matches `query`: 0 = no match, 1 = contains the exact phrase,
 * between 0.5 and 1 = similar words. Use `matchKind` to label results.
 */
export function searchScore(query: string, text: string): number {
  const q = normalize(query), t = normalize(text);
  if (!q) return 1;
  if (!t) return 0;
  if (t.includes(q)) return 1;
  const words = q.split(' ').filter(Boolean);
  const textWords = t.split(' ');
  let sum = 0;
  for (const w of words) {
    if (t.includes(w)) { sum += 1; continue; }
    // A spelling slip in a Latin word: allow 1 change in short words, 2 in long ones.
    const limit = w.length >= 8 ? 2 : w.length >= 4 ? 1 : 0;
    const close = limit > 0 && textWords.some((tw) => editDistance(w, tw, limit) <= limit);
    if (close) { sum += 0.85; continue; }
    // Khmer (or any script without spaces): share of the word's letter pairs found in the text.
    const cover = w.length >= 3 ? bigramCover(w, t) : 0;
    sum += cover >= 0.6 ? cover * 0.8 : 0;
  }
  const score = sum / words.length;
  return score >= 0.5 ? Math.min(0.99, score) : 0;
}

export const matchKind = (score: number): MatchKind => (score >= 1 ? 'exact' : 'similar');

/** Filters and sorts items by how well they match; items with equal scores keep their order. */
export function searchItems<T>(items: T[], query: string, textOf: (item: T) => string): { item: T; score: number }[] {
  if (!normalize(query)) return items.map((item) => ({ item, score: 1 }));
  return items
    .map((item, i) => ({ item, score: searchScore(query, textOf(item)), i }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map(({ item, score }) => ({ item, score }));
}

/**
 * How much two texts share, for finding the app's documents that fit a question. Khmer has no spaces,
 * so it compares 3-letter pieces: the share of the shorter text's pieces found in the other (0…1).
 * "ខ្ញុំចង់ដឹងពីបច្ចេកទេសដាំកៅស៊ូ" and the title "បច្ចេកទេសដាំកៅស៊ូ" → 1.
 */
export function overlapScore(a: string, b: string): number {
  const grams = (s: string) => {
    const t = normalize(s).replace(/\s+/g, ' ');
    const out = new Set<string>();
    for (const part of t.split(' ')) for (let i = 0; i + 3 <= part.length; i++) out.add(part.slice(i, i + 3));
    return out;
  };
  const A = grams(a), B = grams(b);
  if (A.size < 2 || B.size < 2) return 0;
  const [small, big] = A.size <= B.size ? [A, B] : [B, A];
  let hit = 0;
  for (const g of small) if (big.has(g)) hit++;
  return hit / small.size;
}
