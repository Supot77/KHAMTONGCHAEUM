import { validateSyllables } from './game.ts';

const LEADING_VOWEL = /^[เแโใไ]/;
const THAI_CONSONANT = /^[ก-ฮ]/;
const COMBINING_OR_MARK = /^[\p{M}์]/u;

// Phonetic onset groups for Thai reading-to-written alignment.
const ONSET_GROUP: Record<string, string> = {
  ก: 'K', ข: 'KH', ฃ: 'KH', ค: 'KH', ฅ: 'KH', ฆ: 'KH',
  ง: 'NG',
  จ: 'J',
  ฉ: 'CH', ช: 'CH', ฌ: 'CH',
  ซ: 'S', ศ: 'S', ษ: 'S', ส: 'S',
  ญ: 'Y', ย: 'Y',
  ฎ: 'D', ด: 'D',
  ฏ: 'T', ต: 'T',
  ฐ: 'TH', ฑ: 'TH', ฒ: 'TH', ถ: 'TH', ท: 'TH', ธ: 'TH',
  ณ: 'N', น: 'N',
  บ: 'B',
  ป: 'P',
  ผ: 'PH', พ: 'PH', ภ: 'PH',
  ฝ: 'F', ฟ: 'F',
  ม: 'M',
  ร: 'R',
  ฤ: 'R', ฦ: 'L',
  ล: 'L', ฬ: 'L',
  ว: 'W',
  ห: 'H', ฮ: 'H',
  อ: 'O',
};

const CODA_GROUP: Record<string, string> = {
  ก: 'K', ข: 'K', ค: 'K', ฆ: 'K',
  ด: 'D', จ: 'D', ช: 'D', ซ: 'D', ฎ: 'D', ฏ: 'D', ฐ: 'D', ฑ: 'D', ฒ: 'D', ต: 'D', ถ: 'D', ท: 'D', ธ: 'D', ศ: 'D', ษ: 'D', ส: 'D',
  บ: 'B', ป: 'B', พ: 'B', ฟ: 'B', ภ: 'B',
  น: 'N', ณ: 'N', ญ: 'N', ร: 'N', ล: 'N', ฬ: 'N',
  ง: 'NG',
  ม: 'M',
  ย: 'Y',
  ว: 'W',
};

// Map reading short-a onset to the canonical single consonant used for boundary echo.
const ECHO_CONSONANT_FOR_READING: Record<string, string> = {
  กะ: 'ก', ขะ: 'ข', คะ: 'ค',
  งะ: 'ง', จะ: 'จ', ชะ: 'ช', ซะ: 'ซ', สะ: 'ส',
  ยะ: 'ย', ญะ: 'ญ', ดะ: 'ด', ตะ: 'ต', ถะ: 'ถ', ทะ: 'ท', ธะ: 'ธ',
  นะ: 'น', บะ: 'บ', ปะ: 'ป', ผะ: 'ผ', พะ: 'พ', ฟะ: 'ฟ',
  มะ: 'ม', ระ: 'ร', ละ: 'ล', วะ: 'ว',
  หงะ: 'ง', หญะ: 'ญ', หนะ: 'น', หมะ: 'ม', หยะ: 'ย', หละ: 'ล', หวะ: 'ว',
};

type ReadingInfo = {
  raw: string;
  onsets: string[];
  coda: string;
  isBareShortA: boolean;
  echoChar: string | null;
};

function stripToneMarks(s: string): string {
  return s.replace(/[่้๊๋]/g, '');
}

function stripSilentTail(s: string): string {
  // Remove trailing silent clusters marked by karan (์): 2-char clusters (ตร์, ทร์, กษ์, ตย์, ลย์, ทธิ์) or 1-char C์.
  return s
    .replace(/(?:[ตท]ร|ทน|กษ|ตย|ลย|ทธ)[\u0E30-\u0E3A]?์$/u, '')
    .replace(/[ก-ฮ][\u0E30-\u0E3A]?์$/u, '');
}

function stripSilentFinalShortVowel(clean: string): string {
  // Silent final ิ/ุ on Sanskrit/Pali loanwords like ชาติ, ญาติ, ภูมิ, เหตุ, ธาตุ, เมรุ.
  if (clean.length >= 4 && /[ก-ฮ][าีูเแโ]/.test(clean) && /[ตทปพดรนม][ิุ]$/.test(clean)) {
    return clean.slice(0, -1);
  }
  return clean;
}

function extractCoda(syllable: string): string {
  const clean = stripSilentTail(stripToneMarks(syllable));
  if (!clean) return 'OPEN';
  // Special AI/AU diphthongs: ไ-, ใ-, -ัย -> AI; เ-า -> AU
  if (/^[ใไ]/.test(clean) || /ัย$/.test(clean)) return 'AI';
  if (/^เ[ก-ฮ]{1,2}า$/.test(clean)) return 'AU';
  if (/ำ$/.test(clean)) return 'M';
  if (/รร$/.test(clean)) return 'N_OR_M';
  const stem = stripSilentFinalShortVowel(clean);
  if (/[ะาิีึืุูเแโใไ็อ]$/.test(stem)) return 'OPEN';
  const last = stem[stem.length - 1];
  // Single consonant + อ at end (e.g. รอ, ขอ, พอ) is open, whereas นคร (3+ chars ending in ร) has coda N.
  if (stem.length <= 2 && /^[ก-ฮ]/.test(stem) && last === 'อ') return 'OPEN';
  // Two-char implicit-vowel open syllable? No, 2 consonants like พน / คม / วิท have final consonant.
  // Exception: leading-vowel + consonant like โท, แพ, เม -> last char is the onset consonant!
  if (LEADING_VOWEL.test(stem) && stem.length === 2) return 'OPEN';
  if (LEADING_VOWEL.test(stem) && stem.length === 3 && /^[ก-ฮ]{2}$/.test(stem.slice(1))) {
    // Could be cluster (แปร) or vowel+coda (โตน / ทม / เบน / เขอ -> เ-อ has อ, wait เ-ย is Y).
    if (stem.endsWith('ร') || stem.endsWith('ล') || stem.endsWith('ว')) {
      // Ambiguous (e.g. แปล OPEN vs โอน N), allow either if needed.
      return 'OPEN_OR_' + (CODA_GROUP[last] ?? 'OPEN');
    }
  }
  // Consonant + trailing ร at end of syllable: silent ร (มุทร->D, บัตร->D, จักร->K) or -อน (นคร->N).
  if (stem.length >= 2 && /[กขคฆจชดตถทธบปพภศษส]ร$/.test(stem)) {
    const beforeR = CODA_GROUP[stem[stem.length - 2]];
    if (beforeR) return `${beforeR}_OR_N`;
  }
  return CODA_GROUP[last] ?? 'OPEN';
}

function codaMatches(sliceCoda: string, readingCoda: string): boolean {
  if (sliceCoda === readingCoda) return true;
  if (sliceCoda === 'N_OR_M' && (readingCoda === 'N' || readingCoda === 'M')) return true;
  if (sliceCoda.endsWith('_OR_N') && (readingCoda === 'N' || sliceCoda.startsWith(readingCoda + '_'))) return true;
  if (sliceCoda.startsWith('OPEN_OR_') && (readingCoda === 'OPEN' || sliceCoda.endsWith('_' + readingCoda))) return true;
  return false;
}

function countDistinctVowelAnchors(slice: string): number {
  const clean = stripSilentFinalShortVowel(stripSilentTail(stripToneMarks(slice)));
  const matches = clean.match(/[ะาำิีึืุูเแโใไ]/g);
  if (!matches) return 0;
  // Compound vowels like เ-ีย, เ-ือ, เ-า, เ-อ, เ-าะ, โ-ะ, แ-ะ, ั-ว use 2-3 vowel symbols for 1 syllable.
  if (/^[เแโ].*[ะาิีึืุูอ]/.test(clean) && matches.length <= 3) return 1;
  if (/ั[วย]/.test(clean) && matches.length <= 2) return 1;
  return matches.length;
}

function analyzeReadingSyllable(raw: string): ReadingInfo {
  const clean = stripToneMarks(raw.trim());
  const noLeadVowel = clean.replace(/^[เแโใไ]+/, '');
  const onsets: string[] = [];

  if (noLeadVowel.startsWith('ห') && noLeadVowel.length > 1 && ONSET_GROUP[noLeadVowel[1]]) {
    const second = ONSET_GROUP[noLeadVowel[1]];
    if (['NG', 'Y', 'N', 'M', 'R', 'L', 'W'].includes(second)) {
      onsets.push(second);
    }
  }
  if (noLeadVowel.startsWith('อย') && noLeadVowel.length > 2) {
    onsets.push('Y');
  }
  if (noLeadVowel.startsWith('ทร')) {
    onsets.push('S');
  }
  const firstChar = noLeadVowel[0];
  if (firstChar && ONSET_GROUP[firstChar]) {
    onsets.push(ONSET_GROUP[firstChar]);
  }
  if (onsets.includes('KH')) onsets.push('K');
  if (onsets.includes('TH')) onsets.push('D', 'T');
  if (onsets.includes('PH')) onsets.push('P');
  if (onsets.includes('O')) onsets.push('H');

  const echoChar = ECHO_CONSONANT_FOR_READING[clean] ?? null;
  const isBareShortA =
    /^[ก-ฮ]ะ$/u.test(clean) ||
    /^ห[งญนมยรลว]ะ$/u.test(clean) ||
    /^[ก-ฮ][รลว]ะ$/u.test(clean);

  return {
    raw: clean,
    onsets,
    coda: extractCoda(clean),
    isBareShortA,
    echoChar,
  };
}

function writtenOnsets(slice: string): string[] {
  const clean = stripToneMarks(slice);
  const noLead = clean.replace(/^[เแโใไ]+/, '');
  const result: string[] = [];
  if (noLead.startsWith('ทร')) result.push('S');
  if (noLead.startsWith('อย')) result.push('Y');
  if (noLead.startsWith('ห') && noLead.length > 1 && ONSET_GROUP[noLead[1]]) {
    result.push(ONSET_GROUP[noLead[1]]);
  }
  const c = noLead[0];
  if (c && ONSET_GROUP[c]) result.push(ONSET_GROUP[c]);
  if (c === 'ฑ') result.push('D', 'TH');
  return result;
}

function isBoundarySafe(written: string, pos: number): boolean {
  if (pos === 0 || pos === written.length) return true;
  const next = written[pos];
  if (COMBINING_OR_MARK.test(next) || /^[ะาำๆ]$/u.test(next)) return false;
  if (pos + 1 < written.length && written[pos + 1] === '์') return false;
  if (pos + 2 < written.length && written[pos + 2] === '์') return false;
  return true;
}

function scoreSlice(slice: string, info: ReadingInfo): number | null {
  if (!/^\p{L}[\p{L}\p{M}\p{N}]*$|^\p{N}+$/u.test(slice)) return null;
  if (/^[\u0E00-\u0E7F]/.test(slice) && !/^[ก-ฮเแโใไ๐-๙]/.test(slice)) return null;

  // Reject a slice that obviously contains 2+ separate Thai syllables' vowels.
  if (countDistinctVowelAnchors(slice) > 1) return null;

  const sliceOnsets = writtenOnsets(slice);
  if (!info.onsets.some((o) => sliceOnsets.includes(o))) return null;

  let score = 12;
  const isSingleConsonant = THAI_CONSONANT.test(slice) && slice.length === 1;
  const hasKaran = slice.includes('์');
  const hasLeadingVowel = LEADING_VOWEL.test(slice);

  if (info.isBareShortA) {
    if (isSingleConsonant && !/^[ก-ฮ][รลว]ะ$/u.test(info.raw)) {
      score += 12;
    } else if (slice.endsWith('ะ') && slice.length <= 4) {
      score += 14;
    } else if (slice.length <= 3 && !hasKaran && !hasLeadingVowel && extractCoda(slice) === 'OPEN') {
      score += 6;
    } else {
      return null;
    }
  } else {
    if (isSingleConsonant && info.raw.length > 1) return null;
    const sCoda = extractCoda(slice);
    if (!codaMatches(sCoda, info.coda)) return null;
    score += 14;
    if (hasKaran) score += 6;
    if (hasLeadingVowel && LEADING_VOWEL.test(info.raw) && slice[0] === info.raw[0]) {
      score += 4;
    }
    score -= Math.max(0, slice.length - 5);
  }

  return score;
}

/**
 * Aligns a standard Thai reading (คำอ่านเป็นพยางค์) onto the original written word
 * to produce exact game sound units (including boundary consonant echoes and the วัติ rule).
 * Returns null if no valid alignment exists.
 */
export function alignReadingToWritten(
  word: string,
  readingSyllables: string[]
): string[] | null {
  const cleanWord = word.normalize('NFC').trim();
  if (!cleanWord || /[A-Za-z]/.test(cleanWord) || !readingSyllables.length) {
    return null;
  }

  const written = cleanWord.replace(/[^\p{L}\p{M}\p{N}]/gu, '');
  if (!written) return null;

  const readings = readingSyllables.map(analyzeReadingSyllable);
  if (readings.some((r) => !r.raw)) return null;

  type State = {
    pos: number;
    k: number;
    echo: boolean;
    score: number;
    units: string[];
  };

  const keyOf = (pos: number, k: number, echo: boolean) =>
    `${pos}:${k}:${echo ? 1 : 0}`;
  let frontier = new Map<string, State>();
  frontier.set(keyOf(0, 0, false), {
    pos: 0,
    k: 0,
    echo: false,
    score: 0,
    units: [],
  });

  const completed: State[] = [];

  while (frontier.size > 0) {
    const nextFrontier = new Map<string, State>();
    const pushState = (st: State) => {
      if (st.k === readings.length && st.pos === written.length && !st.echo) {
        completed.push(st);
        return;
      }
      if (st.k >= readings.length) return;
      const key = keyOf(st.pos, st.k, st.echo);
      const prev = nextFrontier.get(key);
      if (!prev || st.score > prev.score) {
        nextFrontier.set(key, st);
      }
    };

    for (const state of frontier.values()) {
      const { pos, k, echo, score, units } = state;
      const info = readings[k];

      // 1) Special วัติ rule: absorbs both [-ัด, ติ] reading syllables into one "วัติ" unit.
      if (
        k + 1 < readings.length &&
        readings[k + 1].raw === 'ติ' &&
        written.startsWith('วัติ', pos) &&
        isBoundarySafe(written, pos + 4)
      ) {
        pushState({
          pos: pos + 4,
          k: k + 2,
          echo: false,
          score: score + 28,
          units: [...units, 'วัติ'],
        });
      }

      // 2) Boundary linking-consonant echo (e.g. ภาพ+พะ -> ภาพ / พ, วิท+ทะ -> วิท / ท).
      if (
        !echo &&
        k > 0 &&
        pos > 0 &&
        pos < written.length &&
        info.echoChar &&
        isBoundarySafe(written, pos)
      ) {
        const nextWrittenOnsets = writtenOnsets(written.slice(pos, pos + 3));
        const writtenHasOnset = info.onsets.some((o) => nextWrittenOnsets.includes(o));
        if (!writtenHasOnset) {
          pushState({
            pos,
            k: k + 1,
            echo: true,
            score: score + 16,
            units: [...units, info.echoChar],
          });
        }
      }

      // 3) Normal written slice consuming written[pos .. end].
      const maxEnd = Math.min(written.length, pos + 14);
      for (let end = pos + 1; end <= maxEnd; end++) {
        if (!isBoundarySafe(written, end)) continue;
        const slice = written.slice(pos, end);
        const sScore = scoreSlice(slice, info);
        if (sScore === null) continue;
        pushState({
          pos: end,
          k: k + 1,
          echo: false,
          score: score + sScore,
          units: [...units, slice],
        });
      }
    }

    frontier = nextFrontier;
  }

  if (!completed.length) return null;
  completed.sort((a, b) => b.score - a.score);

  for (const candidate of completed) {
    try {
      return validateSyllables(cleanWord, candidate.units);
    } catch {
      // Try next-best alignment candidate.
    }
  }
  return null;
}
