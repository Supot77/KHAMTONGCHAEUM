import { validateAnalysis } from './word-analysis.ts';
import type { WordAnalysis } from './word-analysis.ts';
import { lookupEnglishNounSyllables } from './english-translit.ts';

const ALL_COLOR_SYLLABLES: Record<string, string[]> = {
  แดง: ['แดง'],
  ดำ: ['ดำ'],
  ขาว: ['ขาว'],
  เขียว: ['เขียว'],
  เหลือง: ['เหลือง'],
  ชมพู: ['ชม', 'พู'],
  น้ำเงิน: ['น้ำ', 'เงิน'],
  แสด: ['แสด'],
  ส้ม: ['ส้ม'],
  ฟ้า: ['ฟ้า'],
  ม่วง: ['ม่วง'],
  เทา: ['เทา'],
  น้ำตาล: ['น้ำ', 'ตาล'],
  คราม: ['คราม'],
  ทอง: ['ทอง'],
  เงิน: ['เงิน'],
  กากี: ['กา', 'กี'],
};

// Strictly color adjectives when standalone (excluding dual-meaning nouns like ส้ม, ฟ้า, ทอง, เงิน, น้ำตาล).
const PURE_COLOR_ADJECTIVES = new Set([
  'แดง',
  'ดำ',
  'ขาว',
  'เขียว',
  'เหลือง',
  'ชมพู',
  'น้ำเงิน',
  'แสด',
]);

const NON_COMPOUND_NOUNS = new Set([
  'ฉัน',
  'เรา',
  'เขา',
  'มัน',
  'เธอ',
  'คุณ',
  'ผม',
  'หนู',
  'ท่าน',
  'นี่',
  'นั่น',
  'โน่น',
  'ไหน',
  'ใคร',
  'อะไร',
]);

function isThaiSplitSafe(word: string, pos: number): boolean {
  if (pos < 2 || pos > word.length - 2) return false;
  const next = word[pos];
  if (/^[\p{M}์ะาำๆ]$/u.test(next)) return false;
  if (pos + 1 < word.length && word[pos + 1] === '์') return false;
  if (pos + 2 < word.length && word[pos + 2] === '์') return false;
  return true;
}

/**
 * Tier-1 deterministic local analyzer using game rules (colors, การ/ความ nominalization)
 * and dictionary-backed compound noun composition before falling back to an LLM.
 */
export async function analyzeLocally(
  word: string,
  lookup: (words: string[]) => Promise<Record<string, WordAnalysis>>
): Promise<WordAnalysis | null> {
  const clean = word.normalize('NFC').trim();
  if (!clean) return null;

  // 1) Game color rule: สี + <color> -> noun:common; pure color adjective alone -> adjective.
  if (clean.startsWith('สี') && clean.length > 2) {
    const color = clean.slice(2);
    const colorSyllables = ALL_COLOR_SYLLABLES[color];
    if (colorSyllables) {
      return validateAnalysis(clean, {
        syllables: ['สี', ...colorSyllables],
        category: 'noun',
        nounType: 'common',
        reason: `คำนามชื่อสี (${clean})`,
        suggestions: [],
        titleContext: '',
      });
    }
  }

  if (PURE_COLOR_ADJECTIVES.has(clean)) {
    return validateAnalysis(clean, {
      syllables: ALL_COLOR_SYLLABLES[clean],
      category: 'adjective',
      nounType: 'none',
      reason: `ตามกติกาเกม สีต้องมีคำว่า “สี” นำหน้า (เช่น สี${clean})`,
      suggestions: [`สี${clean}`],
      titleContext: '',
    });
  }

  // 1b) Unambiguous English common nouns / loanwords -> transliterated Thai syllables.
  if (/^[A-Za-z][A-Za-z\s'-]*[A-Za-z]$|^[A-Za-z]+$/.test(clean)) {
    const engSyllables = lookupEnglishNounSyllables(clean);
    if (engSyllables) {
      return validateAnalysis(clean, {
        syllables: engSyllables,
        category: 'noun',
        nounType: 'common',
        reason: `คำนามภาษาอังกฤษ/คำทับศัพท์ (${clean})`,
        suggestions: [],
        titleContext: '',
      });
    }
    return null;
  }

  // 1c) Mixed Thai + English compound nouns (each Thai chunk is known noun:common, each English token is vetted noun).
  if (/[\u0E00-\u0E7F]/.test(clean) && /[A-Za-z]/.test(clean)) {
    const chunks = clean.match(/[\u0E00-\u0E7F]+|[A-Za-z]+(?:'[A-Za-z]+)?/g);
    if (chunks && chunks.length >= 2 && chunks.join('') === clean.replace(/\s+/g, '')) {
      const thaiChunks = [...new Set(chunks.filter((c) => /^[\u0E00-\u0E7F]+$/.test(c)))];
      const engChunks = chunks.filter((c) => /^[A-Za-z]/.test(c));
      const engMap = new Map<string, string[]>();
      let allEngKnown = true;
      for (const ec of engChunks) {
        const hit = lookupEnglishNounSyllables(ec);
        if (!hit) {
          allEngKnown = false;
          break;
        }
        engMap.set(ec, hit);
      }
      if (allEngKnown && thaiChunks.length) {
        const entries = await lookup(thaiChunks);
        const allThaiNouns = thaiChunks.every((tc) => {
          const a = entries[tc];
          return a && !a.misspelled && a.category === 'noun' && a.nounType === 'common';
        });
        if (allThaiNouns) {
          const syllables = chunks.flatMap((c) =>
            /^[\u0E00-\u0E7F]+$/.test(c) ? entries[c].syllables : engMap.get(c)!
          );
          return validateAnalysis(clean, {
            syllables,
            category: 'noun',
            nounType: 'common',
            reason: `คำนามประสมไทย-อังกฤษ (${clean})`,
            suggestions: [],
            titleContext: '',
          });
        }
      }
    }
    return null;
  }

  // Only inspect pure unspaced Thai words for nominalization & dictionary compounding.
  if (/\s|[A-Za-z0-9]/.test(clean) || !/^[\u0E00-\u0E7F]+$/.test(clean)) {
    return null;
  }

  // 2) การ / ความ nominalization when base word is a known verb/adjective/adverb in dictionary.
  for (const prefix of ['ความ', 'การ'] as const) {
    if (clean.startsWith(prefix) && clean.length > prefix.length + 1) {
      const base = clean.slice(prefix.length);
      const found = await lookup([base]);
      const baseAnalysis = found[base];
      if (
        baseAnalysis &&
        !baseAnalysis.misspelled &&
        ['verb', 'adjective', 'adverb'].includes(baseAnalysis.category)
      ) {
        return validateAnalysis(clean, {
          syllables: [prefix, ...baseAnalysis.syllables],
          category: 'noun',
          nounType: 'nominalized',
          reason: `อาการนามจาก “${prefix}” และ “${base}”`,
          suggestions: [],
          titleContext: '',
        });
      }
    }
  }

  // 3) Dictionary-backed 2-part compound noun (noun:common + noun:common).
  if (clean.length >= 4 && clean.length <= 36) {
    const pairs: [string, string][] = [];
    for (let pos = 2; pos <= clean.length - 2; pos++) {
      if (!isThaiSplitSafe(clean, pos)) continue;
      const left = clean.slice(0, pos);
      const right = clean.slice(pos);
      if (NON_COMPOUND_NOUNS.has(left) || NON_COMPOUND_NOUNS.has(right)) continue;
      pairs.push([left, right]);
    }
    if (pairs.length) {
      const candidates = [...new Set(pairs.flat())];
      const entries = await lookup(candidates);
      // Prefer longest left-hand base noun.
      for (let i = pairs.length - 1; i >= 0; i--) {
        const [left, right] = pairs[i];
        const l = entries[left];
        const r = entries[right];
        if (
          l &&
          r &&
          !l.misspelled &&
          !r.misspelled &&
          l.category === 'noun' &&
          r.category === 'noun' &&
          l.nounType === 'common' &&
          r.nounType === 'common'
        ) {
          return validateAnalysis(clean, {
            syllables: [...l.syllables, ...r.syllables],
            category: 'noun',
            nounType: 'common',
            reason: `คำนามประสมจาก “${left}” และ “${right}”`,
            suggestions: [],
            titleContext: '',
          });
        }
      }
    }
  }

  return null;
}
