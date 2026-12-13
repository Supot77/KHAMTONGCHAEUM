import { ANALYSIS_POLICY, CATEGORIES, NOUN_TYPES, validateAnalysis } from './word-analysis.ts';
import type { WordAnalysis } from './word-analysis.ts';
import { alignReadingToWritten } from './sound-unit-aligner.ts';
import { transliterateMixedFallback } from './english-translit.ts';
import { analyzeLocally } from './local-analyzer.ts';
import { BKTree, checkSpellingLocally, hasThaiOrthographyAnomaly } from './spell-checker.ts';

export type AuditRowInput = {
  word: string;
  analysis: string;
  source: string;
  model: string;
  policy: string;
  updated_at: number;
};

export type AuditIssueCode =
  | 'invalid_json'
  | 'invalid_analysis'
  | 'stale_policy'
  | 'latin_in_syllables'
  | 'color_rule_mismatch'
  | 'possible_typo'
  | 'coarse_long_syllable'
  | 'missing_sound_unit_split'
  | 'uncertain_entry';

export type AuditRepair = {
  word: string;
  source: 'local-aligner' | 'local-translit' | 'local-rules' | 'model-reanalyze';
  before: string;
  after: WordAnalysis;
  reason: string;
};

export type AuditedEntry = {
  word: string;
  source: string;
  model: string;
  policy: string;
  updatedAt: number;
  issues: AuditIssueCode[];
  validationError: string | null;
  current: WordAnalysis | null;
  repair: AuditRepair | null;
  typoSuggestions: string[];
  needsModelReview: boolean;
};

export type AuditSummary = {
  total: number;
  clean: number;
  withIssues: number;
  protectedPlayers: number;
  localRepairable: number;
  needsModelReview: number;
  issueCounts: Record<AuditIssueCode, number>;
  samples: Record<AuditIssueCode, { word: string; detail: string }[]>;
};

function safeFallbackAnalysis(raw: Partial<WordAnalysis>): WordAnalysis {
  const category = CATEGORIES.includes(raw.category!) ? raw.category! : 'uncertain';
  const nounType =
    category === 'noun' && NOUN_TYPES.includes(raw.nounType!) && raw.nounType !== 'none'
      ? raw.nounType!
      : category === 'noun'
        ? 'common'
        : 'none';
  return {
    syllables: Array.isArray(raw.syllables)
      ? raw.syllables.filter((s): s is string => typeof s === 'string')
      : [],
    category,
    nounType,
    reason: typeof raw.reason === 'string' && raw.reason.trim() ? raw.reason.slice(0, 500) : 'ซ่อมแซมจากข้อมูลเดิม',
    suggestions: Array.isArray(raw.suggestions)
      ? raw.suggestions.filter((s): s is string => typeof s === 'string').slice(0, 3)
      : [],
    titleContext: typeof raw.titleContext === 'string' ? raw.titleContext.slice(0, 300) : '',
  };
}

function thaiBaseLength(syllable: string): number {
  return syllable.replace(/[\p{M}์]/gu, '').length;
}

function hasCoarseThaiSyllable(syllables: string[]): boolean {
  return syllables.some(
    (s) => /^[\u0E00-\u0E7F]+$/.test(s) && thaiBaseLength(s) >= 7
  );
}

const KNOWN_SOUND_UNIT_REWRITES: [string, string[]][] = [
  ['โทร', ['โท', 'ร']],
  ['มหา', ['ม', 'หา']],
  ['สมุทร', ['ส', 'มุทร']],
  ['นคร', ['น', 'คร']],
  ['สนาม', ['ส', 'นาม']],
  ['ถนน', ['ถ', 'นน']],
];

function repairMissingSoundUnits(syllables: string[]): string[] | null {
  let changed = false;
  const out: string[] = [];

  for (let i = 0; i < syllables.length; i++) {
    const cur = syllables[i];
    const next = syllables[i + 1];

    const unsplit = KNOWN_SOUND_UNIT_REWRITES.find(([unit]) => cur === unit);
    if (unsplit) {
      out.push(...unsplit[1]);
      changed = true;
      continue;
    }

    out.push(cur);

    // Detect missing boundary linking-consonant echo between adjacent units.
    if (next) {
      if ((cur === 'วิท' || cur === 'ทิต') && next.startsWith('ยา')) {
        out.push('ท');
        changed = true;
      } else if (cur === 'วิท' && next.startsWith('ยุ')) {
        out.push('ท');
        changed = true;
      } else if (cur === 'จิต' && next === 'วิท') {
        out.push('ต');
        changed = true;
      } else if (cur === 'ภาพ' && next.startsWith('ยน')) {
        out.push('พ');
        changed = true;
      } else if (cur === 'วัย' && next === 'วะ') {
        out.push('ย');
        changed = true;
      } else if ((cur === 'ศาส' || cur === 'วาส' || cur === 'ทัศ') && next.startsWith('นา')) {
        out.push('ส');
        changed = true;
      }
    }
  }

  return changed ? out : null;
}

/**
 * Inspect all rows from `word_dictionary`, detect schema/syllable/rule/typo anomalies,
 * and compute safe local repairs without mutating `source = 'players'` entries.
 */
export async function auditDictionaryRows(rows: AuditRowInput[]): Promise<AuditedEntry[]> {
  type ParsedRow = {
    row: AuditRowInput;
    raw: Partial<WordAnalysis> | null;
    jsonError: string | null;
    valid: WordAnalysis | null;
    validationError: string | null;
  };

  const parsedRows: ParsedRow[] = [];
  const validByWord: Record<string, WordAnalysis> = {};
  const nounWords: string[] = [];

  for (const row of rows) {
    let raw: Partial<WordAnalysis> | null = null;
    let jsonError: string | null = null;
    let valid: WordAnalysis | null = null;
    let validationError: string | null = null;

    try {
      raw = JSON.parse(String(row.analysis)) as Partial<WordAnalysis>;
    } catch (error) {
      jsonError = error instanceof Error ? error.message : 'Invalid JSON';
    }

    if (raw && typeof raw === 'object') {
      try {
        valid = validateAnalysis(row.word, raw);
        validByWord[row.word] = valid;
        if (valid.category === 'noun' && !valid.misspelled) {
          nounWords.push(row.word);
        }
      } catch (error) {
        validationError = error instanceof Error ? error.message : 'Invalid WordAnalysis';
      }
    }

    parsedRows.push({ row, raw, jsonError, valid, validationError });
  }

  const bkTree = new BKTree(nounWords);
  const inMemoryLookup = async (words: string[]): Promise<Record<string, WordAnalysis>> => {
    const out: Record<string, WordAnalysis> = {};
    for (const w of words) {
      if (validByWord[w]) out[w] = validByWord[w];
    }
    return out;
  };

  const results: AuditedEntry[] = [];

  for (const item of parsedRows) {
    const { row, raw, jsonError, valid, validationError } = item;
    const issues: AuditIssueCode[] = [];
    const protectedPlayer = row.source === 'players';
    let repair: AuditRepair | null = null;
    let typoSuggestions: string[] = [];

    if (jsonError) issues.push('invalid_json');
    if (!jsonError && validationError) issues.push('invalid_analysis');
    if (row.policy !== ANALYSIS_POLICY) issues.push('stale_policy');

    const current = valid ?? (raw ? safeFallbackAnalysis(raw) : null);

    if (current) {
      if (/[A-Za-z]/.test(row.word) && /[A-Za-z]/.test(current.syllables.join(''))) {
        issues.push('latin_in_syllables');
      }
      if (current.category === 'uncertain') {
        issues.push('uncertain_entry');
      }
      if (hasCoarseThaiSyllable(current.syllables)) {
        issues.push('coarse_long_syllable');
      }
      const soundUnitFix = repairMissingSoundUnits(current.syllables);
      if (soundUnitFix) {
        issues.push('missing_sound_unit_split');
      }
    }

    // Check spelling / orthography anomalies on non-player noun entries.
    if (!protectedPlayer && valid && valid.category === 'noun' && !valid.misspelled) {
      if (hasThaiOrthographyAnomaly(row.word)) {
        issues.push('possible_typo');
      } else {
        const typo = checkSpellingLocally(row.word, bkTree, {
          excludeSelf: true,
          requireCleanerSegments: true,
        });
        if (typo && typo.suggestions.some((s) => s !== row.word)) {
          issues.push('possible_typo');
          typoSuggestions = typo.suggestions;
        }
      }
    }

    // Check Tier-1 local rules (colors, การ/ความ, lexicon English/mixed nouns).
    const localCandidate = !protectedPlayer ? await analyzeLocally(row.word, inMemoryLookup) : null;
    if (localCandidate && current) {
      const ruleDiffers =
        localCandidate.category !== current.category ||
        localCandidate.nounType !== current.nounType ||
        JSON.stringify(localCandidate.syllables) !== JSON.stringify(current.syllables);

      const isColorEntry = row.word.startsWith('สี') || localCandidate.category === 'adjective';
      if (isColorEntry && ruleDiffers) {
        issues.push('color_rule_mismatch');
      }

      if (ruleDiffers && (isColorEntry || validationError || issues.includes('latin_in_syllables') || issues.includes('coarse_long_syllable'))) {
        repair = {
          word: row.word,
          source: 'local-rules',
          before: row.analysis,
          after: localCandidate,
          reason: `ซ่อมตามกฎโลคัล (${localCandidate.category}/${localCandidate.nounType})`,
        };
      }
    }

    // Repair missing implicit-a splits or boundary echoes locally.
    if (!protectedPlayer && !repair && current && issues.includes('missing_sound_unit_split')) {
      const fixedUnits = repairMissingSoundUnits(current.syllables);
      if (fixedUnits) {
        try {
          const fixed = validateAnalysis(row.word, { ...current, syllables: fixedUnits });
          repair = {
            word: row.word,
            source: 'local-aligner',
            before: row.analysis,
            after: fixed,
            reason: `เติมหน่วยเสียงเชื่อม/สระแฝงตามกติกา: ${fixedUnits.join(' / ')}`,
          };
        } catch {
          // Defer to model reanalysis if strict written validation rejects.
        }
      }
    }

    // Repair untransliterated English / mixed syllables locally when metadata is usable.
    if (!protectedPlayer && !repair && current && issues.includes('latin_in_syllables')) {
      const existingThai = current.syllables.filter((s) => /^[\u0E00-\u0E7F]+$/.test(s));
      const fixedSyllables = transliterateMixedFallback(row.word, existingThai);
      if (fixedSyllables) {
        try {
          const fixed = validateAnalysis(row.word, { ...current, syllables: fixedSyllables });
          repair = {
            word: row.word,
            source: 'local-translit',
            before: row.analysis,
            after: fixed,
            reason: `ถอดเสียงทับศัพท์เป็นไทยอัตโนมัติ: ${fixedSyllables.join(' / ')}`,
          };
        } catch {
          // Keep unresolved if metadata itself is broken.
        }
      }
    }

    // Repair invalid historical phonetic syllables using alignReadingToWritten.
    if (!protectedPlayer && !repair && validationError && raw && Array.isArray(raw.syllables)) {
      const rawSyls = raw.syllables.filter((s): s is string => typeof s === 'string' && s.trim().length > 0);
      const aligned = rawSyls.length ? alignReadingToWritten(row.word, rawSyls) : null;
      if (aligned) {
        try {
          const fixed = validateAnalysis(row.word, { ...safeFallbackAnalysis(raw), syllables: aligned });
          repair = {
            word: row.word,
            source: 'local-aligner',
            before: row.analysis,
            after: fixed,
            reason: `จัดรูปพยางค์เดิมด้วย aligner: ${aligned.join(' / ')}`,
          };
        } catch {
          // Metadata requires model reanalysis.
        }
      }
    }

    const needsModelReview =
      !protectedPlayer &&
      !repair &&
      issues.some((c) =>
        [
          'invalid_json',
          'invalid_analysis',
          'latin_in_syllables',
          'coarse_long_syllable',
          'missing_sound_unit_split',
          'possible_typo',
          'uncertain_entry',
        ].includes(c)
      );

    results.push({
      word: row.word,
      source: row.source,
      model: row.model,
      policy: row.policy,
      updatedAt: Number(row.updated_at),
      issues,
      validationError,
      current,
      repair,
      typoSuggestions,
      needsModelReview,
    });
  }

  return results;
}

export function summarizeAudit(entries: AuditedEntry[]): AuditSummary {
  const issueCounts: Record<AuditIssueCode, number> = {
    invalid_json: 0,
    invalid_analysis: 0,
    stale_policy: 0,
    latin_in_syllables: 0,
    color_rule_mismatch: 0,
    possible_typo: 0,
    coarse_long_syllable: 0,
    missing_sound_unit_split: 0,
    uncertain_entry: 0,
  };
  const samples: Record<AuditIssueCode, { word: string; detail: string }[]> = {
    invalid_json: [],
    invalid_analysis: [],
    stale_policy: [],
    latin_in_syllables: [],
    color_rule_mismatch: [],
    possible_typo: [],
    coarse_long_syllable: [],
    missing_sound_unit_split: [],
    uncertain_entry: [],
  };

  let clean = 0;
  let withIssues = 0;
  let protectedPlayers = 0;
  let localRepairable = 0;
  let needsModelReview = 0;

  for (const e of entries) {
    if (e.source === 'players') protectedPlayers++;
    if (e.issues.length === 0) clean++;
    else withIssues++;
    if (e.repair) localRepairable++;
    if (e.needsModelReview) needsModelReview++;

    for (const code of e.issues) {
      issueCounts[code]++;
      if (samples[code].length < 10) {
        const detail =
          e.validationError ??
          (code === 'possible_typo' && e.typoSuggestions.length
            ? `-> ${e.typoSuggestions.join(', ')}`
            : e.current
              ? `[${e.current.syllables.join('/')}] (${e.current.category})`
              : '');
        samples[code].push({ word: e.word, detail });
      }
    }
  }

  return {
    total: entries.length,
    clean,
    withIssues,
    protectedPlayers,
    localRepairable,
    needsModelReview,
    issueCounts,
    samples,
  };
}
