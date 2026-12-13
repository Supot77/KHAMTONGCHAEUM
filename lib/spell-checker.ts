import { validateAnalysis } from './word-analysis.ts';
import type { WordAnalysis } from './word-analysis.ts';

const thaiSegmenter = new Intl.Segmenter('th', { granularity: 'word' });

// Thai Kedmanee keyboard horizontal neighbors for common 1-key slip detection.
const KEDMANEE_ROWS = [
  'ๆไำพะัีรนยบลฃ',
  'ฟหกดเ้่าสวง',
  'ผปแอิืทมใฝ',
  'ภถคตจขช',
];
const KEDMANEE_NEIGHBORS = new Map<string, string>();
for (const row of KEDMANEE_ROWS) {
  for (let i = 0; i < row.length; i++) {
    const ch = row[i];
    const adj = (i > 0 ? row[i - 1] : '') + (i + 1 < row.length ? row[i + 1] : '');
    KEDMANEE_NEIGHBORS.set(ch, (KEDMANEE_NEIGHBORS.get(ch) ?? '') + adj);
  }
}

export function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0)
  );
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[m][n];
}

function segmentCount(word: string): number {
  let count = 0;
  for (const s of thaiSegmenter.segment(word)) {
    if (s.isWordLike) count++;
  }
  return count;
}

function consonantSkeleton(word: string): string {
  return word.replace(/[^ก-ฮ]/g, '');
}

export function hasThaiOrthographyAnomaly(word: string): boolean {
  // Duplicate tone marks or unpaired leading vowels (avoids flagging valid words like ทัพพี).
  if (/[่้๊๋]{2}/.test(word)) return true;
  if (/[เแโใไ]$/.test(word) || /[เแโใไ]{2}/.test(word)) return true;
  return false;
}

function isKedmaneeAdjacentSub(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diffIndex = -1;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      if (diffIndex !== -1) return false;
      diffIndex = i;
    }
  }
  if (diffIndex === -1) return false;
  const ca = a[diffIndex];
  const cb = b[diffIndex];
  return Boolean(
    KEDMANEE_NEIGHBORS.get(ca)?.includes(cb) ||
      KEDMANEE_NEIGHBORS.get(cb)?.includes(ca)
  );
}

type BKNode = {
  word: string;
  children: Map<number, BKNode>;
};

export class BKTree {
  private root: BKNode | null = null;
  readonly words = new Set<string>();

  constructor(initialWords: string[] = []) {
    for (const w of initialWords) this.add(w);
  }

  add(raw: string): void {
    const word = raw.normalize('NFC').trim();
    if (!word || this.words.has(word)) return;
    this.words.add(word);
    if (!this.root) {
      this.root = { word, children: new Map() };
      return;
    }
    let node = this.root;
    while (true) {
      const dist = damerauLevenshtein(word, node.word);
      if (dist === 0) return;
      const next = node.children.get(dist);
      if (!next) {
        node.children.set(dist, { word, children: new Map() });
        return;
      }
      node = next;
    }
  }

  search(query: string, maxDist: number): { word: string; dist: number }[] {
    if (!this.root) return [];
    const results: { word: string; dist: number }[] = [];
    const stack: BKNode[] = [this.root];
    while (stack.length) {
      const node = stack.pop()!;
      const dist = damerauLevenshtein(query, node.word);
      if (dist <= maxDist) {
        results.push({ word: node.word, dist });
      }
      const low = Math.max(1, dist - maxDist);
      const high = dist + maxDist;
      for (const [edgeDist, child] of node.children) {
        if (edgeDist >= low && edgeDist <= high) {
          stack.push(child);
        }
      }
    }
    return results.sort((a, b) => a.dist - b.dist || a.word.localeCompare(b.word, 'th'));
  }
}

function hasRepeatedCharTypo(longer: string, shorter: string): boolean {
  if (longer.length !== shorter.length + 1) return false;
  for (let i = 1; i < longer.length; i++) {
    if (longer[i] === longer[i - 1]) {
      const removed = longer.slice(0, i) + longer.slice(i + 1);
      if (removed === shorter) return true;
    }
  }
  return false;
}

/**
 * Checks whether an unknown Thai word is a high-confidence typo of an existing noun
 * in the room's dictionary using BK-Tree edit distance + Thai structural signals.
 */
export function checkSpellingLocally(
  word: string,
  vocabulary: string[] | BKTree,
  options?: { excludeSelf?: boolean; requireCleanerSegments?: boolean }
): WordAnalysis | null {
  const clean = word.normalize('NFC').trim();
  if (clean.length < 4 || !/^[\u0E00-\u0E7F]+$/u.test(clean)) return null;

  const tree = vocabulary instanceof BKTree ? vocabulary : new BKTree(vocabulary);
  if (!options?.excludeSelf && tree.words.has(clean)) return null;

  const maxDist = clean.length >= 7 ? 2 : 1;
  const matches = tree
    .search(clean, maxDist)
    .filter((m) => m.word.length >= 4 && m.word !== clean);
  if (!matches.length) return null;

  const cleanSegs = segmentCount(clean);
  const cleanSkel = consonantSkeleton(clean);
  const anomaly = hasThaiOrthographyAnomaly(clean);

  const confident = matches.filter((m) => {
    const candSegs = segmentCount(m.word);
    if (options?.requireCleanerSegments && !(cleanSegs > candSegs)) {
      return false;
    }
    const sameSkel = cleanSkel === consonantSkeleton(m.word);
    if (m.dist === 1) {
      return (
        sameSkel ||
        anomaly ||
        hasRepeatedCharTypo(clean, m.word) ||
        (cleanSegs >= candSegs && isKedmaneeAdjacentSub(clean, m.word))
      );
    }
    return clean.length >= 7 && sameSkel && cleanSegs >= candSegs;
  });

  if (!confident.length) return null;

  const suggestions = confident.slice(0, 3).map((m) => m.word);
  return validateAnalysis(clean, {
    syllables: [clean],
    category: 'uncertain',
    nounType: 'none',
    reason: `คำนี้อาจสะกดผิด (ใกล้เคียงกับ “${suggestions[0]}”) คุณหมายถึงคำนี้หรือไม่`,
    suggestions,
    titleContext: '',
    misspelled: true,
  });
}
