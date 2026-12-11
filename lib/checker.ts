import { duplicates, normalize, validateSpellingExplanation, validateSyllables, validateWord } from './game.ts';
import { isSpellingPrompt, nounDecision } from './word-analysis.ts';
import type { WordAnalysis } from './word-analysis.ts';

export type CheckerStatus =
  | 'waiting_analysis'
  | 'waiting_previous'
  | 'valid'
  | 'duplicate'
  | 'not_noun'
  | 'review'
  | 'manual'
  | 'error';

export type CheckerItem = {
  id: string;
  playNumber: number;
  text: string;
  speaker?: string;
  isSeed?: boolean;
  syllables: string[] | null;
  analysis?: WordAnalysis;
  analysisSource?: 'database' | 'model';
  languageStatus?: 'queued' | 'analyzing' | 'ready' | 'uncertain' | 'error';
  manualOverride?: boolean;
  spellingResolved?: boolean;
  spellingExplanation?: string;
  at: number;
  status: CheckerStatus;
  inChain: boolean;
  duplicateKind?: 'word' | 'syllable';
  repeated: string[];
  matchedItemId?: string;
  matchedPlayNumber?: number;
  matchedText?: string;
  matchedSpeaker?: string;
};

export type CheckerEvaluation = {
  items: CheckerItem[];
  activeChain: CheckerItem[];
  activeAnchor: CheckerItem | null;
  activeCount: number;
  rejectedCount: number;
  pendingCount: number;
};

export function validateSpeaker(input: unknown): string | undefined {
  if (typeof input !== 'string') return undefined;
  const clean = normalize(input).replace(/[\u0000-\u001f\u007f]/g, '');
  if (!clean) return undefined;
  if (clean.length > 20) throw new Error('ชื่อผู้พูดต้องไม่เกิน 20 ตัวอักษร');
  return clean;
}

export function isCheckerSpellingPrompt(item: CheckerItem): boolean {
  return Boolean(
    !item.manualOverride &&
      !item.spellingResolved &&
      item.analysis &&
      isSpellingPrompt(item.analysis) &&
      item.analysis.suggestions.some((s) => normalize(s) !== normalize(item.text))
  );
}

export function evaluateCheckerChain(
  rawItems: CheckerItem[],
  manualMode: boolean
): CheckerEvaluation {
  const activeChain: CheckerItem[] = [];
  let rejectedCount = 0;
  let pendingCount = 0;

  const items: CheckerItem[] = rawItems.map((source) => {
    const item: CheckerItem = {
      ...source,
      repeated: [],
      duplicateKind: undefined,
      matchedItemId: undefined,
      matchedPlayNumber: undefined,
      matchedText: undefined,
      matchedSpeaker: undefined,
    };

    if (item.isSeed) {
      item.status = item.manualOverride || manualMode ? 'manual' : 'valid';
      item.inChain = true;
      item.languageStatus = item.analysis ? 'ready' : item.languageStatus;
      activeChain.push(item);
      return item;
    }

    const lastActive = activeChain.at(-1) ?? null;

    if (item.manualOverride) {
      item.status = 'manual';
      item.inChain = true;
      activeChain.push(item);
      return item;
    }

    const exact = activeChain.find(
      (prev) => normalize(prev.text) === normalize(item.text)
    );
    if (exact) {
      item.status = 'duplicate';
      item.inChain = false;
      item.duplicateKind = 'word';
      item.repeated = [item.text];
      item.matchedItemId = exact.id;
      item.matchedPlayNumber = exact.playNumber;
      item.matchedText = exact.text;
      item.matchedSpeaker = exact.speaker;
      rejectedCount++;
      return item;
    }

    if (!manualMode && item.analysis) {
      const decision = nounDecision(item.analysis);
      item.languageStatus =
        item.analysis.category === 'uncertain' ? 'uncertain' : 'ready';

      if (decision === 'reject') {
        item.status = 'not_noun';
        item.inChain = false;
        rejectedCount++;
        return item;
      }

      if (decision === 'review') {
        item.status = 'review';
        item.inChain = true;
        if (lastActive?.syllables && item.syllables) {
          const rep = duplicates(lastActive.syllables, item.syllables);
          if (rep.length > 0) {
            item.repeated = rep;
            item.duplicateKind = 'syllable';
            item.matchedItemId = lastActive.id;
            item.matchedPlayNumber = lastActive.playNumber;
            item.matchedText = lastActive.text;
            item.matchedSpeaker = lastActive.speaker;
          }
        }
        activeChain.push(item);
        return item;
      }
    }

    if (manualMode) {
      if (item.syllables && lastActive?.syllables) {
        const rep = duplicates(lastActive.syllables, item.syllables);
        if (rep.length > 0) {
          item.status = 'duplicate';
          item.inChain = false;
          item.duplicateKind = 'syllable';
          item.repeated = rep;
          item.matchedItemId = lastActive.id;
          item.matchedPlayNumber = lastActive.playNumber;
          item.matchedText = lastActive.text;
          item.matchedSpeaker = lastActive.speaker;
          rejectedCount++;
          return item;
        }
      }
      item.status = 'manual';
      item.inChain = true;
      activeChain.push(item);
      return item;
    }

    if (item.syllables) {
      if (lastActive) {
        if (!lastActive.syllables) {
          item.status = 'waiting_previous';
          item.inChain = true;
          pendingCount++;
          activeChain.push(item);
          return item;
        }
        const rep = duplicates(lastActive.syllables, item.syllables);
        if (rep.length > 0) {
          item.status = 'duplicate';
          item.inChain = false;
          item.duplicateKind = 'syllable';
          item.repeated = rep;
          item.matchedItemId = lastActive.id;
          item.matchedPlayNumber = lastActive.playNumber;
          item.matchedText = lastActive.text;
          item.matchedSpeaker = lastActive.speaker;
          rejectedCount++;
          return item;
        }
      }
      item.status = 'valid';
      item.inChain = true;
      activeChain.push(item);
      return item;
    }

    item.status = item.languageStatus === 'error' ? 'error' : 'waiting_analysis';
    item.inChain = true;
    pendingCount++;
    activeChain.push(item);
    return item;
  });

  return {
    items,
    activeChain,
    activeAnchor: activeChain.at(-1) ?? null,
    activeCount: activeChain.length,
    rejectedCount,
    pendingCount,
  };
}

export function nextCheckerPlayNumber(items: CheckerItem[]): number {
  return (
    items.reduce((max, item) => Math.max(max, item.playNumber), 0) + 1
  );
}

export function createSeedItem(
  seed: { text: string; analysis?: WordAnalysis; manual?: boolean },
  now = Date.now()
): CheckerItem {
  const text = validateWord(seed.text);
  const syllables = seed.analysis
    ? validateSyllables(text, seed.analysis.syllables)
    : null;
  return {
    id: crypto.randomUUID(),
    playNumber: 0,
    text,
    isSeed: true,
    syllables,
    analysis: seed.analysis,
    analysisSource: seed.analysis ? 'database' : undefined,
    languageStatus: seed.analysis ? 'ready' : undefined,
    manualOverride: Boolean(seed.manual),
    at: now,
    status: seed.manual ? 'manual' : 'valid',
    inChain: true,
    repeated: [],
  };
}

export function appendCheckerWord(
  items: CheckerItem[],
  input: {
    text: unknown;
    speaker?: unknown;
    cachedAnalysis?: WordAnalysis;
    manualMode: boolean;
  },
  now = Date.now()
): { item: CheckerItem; evaluation: CheckerEvaluation } {
  const text = validateWord(input.text);
  const speaker = validateSpeaker(input.speaker);
  const analysis = input.manualMode ? undefined : input.cachedAnalysis;
  const syllables = analysis ? validateSyllables(text, analysis.syllables) : null;
  const item: CheckerItem = {
    id: crypto.randomUUID(),
    playNumber: nextCheckerPlayNumber(items),
    text,
    ...(speaker ? { speaker } : {}),
    syllables,
    analysis,
    analysisSource: analysis ? 'database' : undefined,
    languageStatus: input.manualMode
      ? undefined
      : analysis
        ? analysis.category === 'uncertain'
          ? 'uncertain'
          : 'ready'
        : 'queued',
    at: now,
    status: input.manualMode ? 'manual' : 'waiting_analysis',
    inChain: true,
    repeated: [],
  };
  const evaluation = evaluateCheckerChain([...items, item], input.manualMode);
  return {
    item: evaluation.items.at(-1)!,
    evaluation,
  };
}

export function applyCheckerAnalyses(
  items: CheckerItem[],
  analyses: Record<string, WordAnalysis>,
  manualMode: boolean,
  sourceMap?: Record<string, 'database' | 'model'>
): CheckerEvaluation {
  const updated = items.map((item) => {
    if (item.isSeed || item.manualOverride || item.analysis) return item;
    const found = analyses[item.text];
    if (!found) return item;
    return {
      ...item,
      analysis: found,
      syllables: found.syllables,
      analysisSource: sourceMap?.[item.text] ?? item.analysisSource ?? 'model',
      languageStatus: (found.category === 'uncertain' ? 'uncertain' : 'ready') as CheckerItem['languageStatus'],
    };
  });
  return evaluateCheckerChain(updated, manualMode);
}

export function markCheckerWordsAnalyzing(
  items: CheckerItem[],
  words: string[]
): CheckerItem[] {
  const set = new Set(words);
  return items.map((item) =>
    !item.isSeed && !item.manualOverride && !item.analysis && set.has(item.text)
      ? { ...item, languageStatus: 'analyzing' }
      : item
  );
}

export function markCheckerWordsError(
  items: CheckerItem[],
  words: string[],
  manualMode: boolean
): CheckerEvaluation {
  const set = new Set(words);
  const updated = items.map((item) =>
    !item.isSeed && !item.manualOverride && !item.analysis && set.has(item.text)
      ? { ...item, languageStatus: 'error' as const }
      : item
  );
  return evaluateCheckerChain(updated, manualMode);
}

export function retryCheckerErrorWords(
  items: CheckerItem[],
  manualMode: boolean
): CheckerEvaluation {
  const updated = items.map((item) =>
    item.languageStatus === 'error' && !item.analysis
      ? { ...item, languageStatus: 'queued' as const }
      : item
  );
  return evaluateCheckerChain(updated, manualMode);
}

export function overrideCheckerItem(
  items: CheckerItem[],
  id: string,
  manualMode: boolean,
  syllables?: string[]
): CheckerEvaluation {
  const updated = items.map((item) => {
    if (item.id !== id) return item;
    const nextSyllables = syllables
      ? validateSyllables(item.text, syllables)
      : item.syllables;
    return {
      ...item,
      syllables: nextSyllables,
      manualOverride: true,
    };
  });
  return evaluateCheckerChain(updated, manualMode);
}

export function editCheckerItem(
  items: CheckerItem[],
  id: string,
  nextInput: unknown,
  manualMode: boolean,
  speakerInput?: unknown,
  cachedAnalysis?: WordAnalysis
): CheckerEvaluation {
  const nextText = validateWord(nextInput);
  const nextSpeaker =
    speakerInput === undefined ? undefined : validateSpeaker(speakerInput);
  const updated = items.map((item) => {
    if (item.id !== id) return item;
    const sameWord = normalize(nextText) === normalize(item.text);
    const analysis = sameWord
      ? item.analysis
      : manualMode
        ? undefined
        : cachedAnalysis;
    const syllables = sameWord
      ? item.syllables
      : analysis
        ? validateSyllables(nextText, analysis.syllables)
        : null;
    return {
      ...item,
      text: nextText,
      ...(speakerInput !== undefined ? { speaker: nextSpeaker } : {}),
      syllables,
      analysis,
      analysisSource: sameWord
        ? item.analysisSource
        : analysis
          ? ('database' as const)
          : undefined,
      languageStatus: sameWord
        ? item.languageStatus
        : manualMode
          ? undefined
          : analysis
            ? ((analysis.category === 'uncertain' ? 'uncertain' : 'ready') as CheckerItem['languageStatus'])
            : ('queued' as const),
      manualOverride: sameWord ? item.manualOverride : false,
      spellingResolved: sameWord ? item.spellingResolved : false,
      spellingExplanation: sameWord ? item.spellingExplanation : undefined,
    };
  });
  return evaluateCheckerChain(updated, manualMode);
}

export function confirmCheckerSpelling(
  items: CheckerItem[],
  id: string,
  suggestedInput: unknown,
  manualMode: boolean,
  cachedAnalysis?: WordAnalysis
): CheckerEvaluation {
  const nextText = validateWord(suggestedInput);
  const target = items.find((i) => i.id === id);
  if (!target) throw new Error('ไม่พบคำที่ต้องการยืนยัน');
  if (
    normalize(nextText) === normalize(target.text) ||
    !target.analysis?.suggestions.some((s) => normalize(s) === normalize(nextText))
  ) {
    throw new Error('คำที่เลือกไม่ตรงกับคำแนะนำของโมเดล');
  }
  const updated = items.map((item) => {
    if (item.id !== id) return item;
    const analysis = manualMode ? undefined : cachedAnalysis;
    return {
      ...item,
      text: nextText,
      syllables: analysis ? validateSyllables(nextText, analysis.syllables) : null,
      analysis,
      analysisSource: analysis ? ('database' as const) : undefined,
      languageStatus: manualMode
        ? undefined
        : analysis
          ? ((analysis.category === 'uncertain' ? 'uncertain' : 'ready') as CheckerItem['languageStatus'])
          : ('queued' as const),
      manualOverride: false,
      spellingResolved: true,
      spellingExplanation: undefined,
    };
  });
  return evaluateCheckerChain(updated, manualMode);
}

export function applyCheckerSpellingExplanation(
  items: CheckerItem[],
  id: string,
  explanationInput: unknown,
  revisedAnalysis: WordAnalysis | undefined,
  manualMode: boolean
): CheckerEvaluation {
  const explanation = validateSpellingExplanation(explanationInput);
  const updated = items.map((item) => {
    if (item.id !== id) return item;
    if (revisedAnalysis) {
      return {
        ...item,
        spellingResolved: true,
        spellingExplanation: explanation,
        analysis: revisedAnalysis,
        syllables: revisedAnalysis.syllables,
        analysisSource: 'model' as const,
        languageStatus: (revisedAnalysis.category === 'uncertain' ? 'uncertain' : 'ready') as CheckerItem['languageStatus'],
      };
    }
    return {
      ...item,
      spellingResolved: true,
      spellingExplanation: explanation,
      analysis: item.analysis
        ? {
            ...item.analysis,
            category: 'uncertain' as const,
            nounType: 'none' as const,
            misspelled: undefined,
            reason: `คำอธิบายจากกรรมการ: ${explanation}`,
          }
        : undefined,
      languageStatus: 'uncertain' as const,
    };
  });
  return evaluateCheckerChain(updated, manualMode);
}

export function removeCheckerItem(
  items: CheckerItem[],
  id: string,
  manualMode: boolean
): CheckerEvaluation {
  return evaluateCheckerChain(
    items.filter((item) => item.id !== id),
    manualMode
  );
}

export function undoLastCheckerItem(
  items: CheckerItem[],
  manualMode: boolean
): CheckerEvaluation {
  if (!items.length) return evaluateCheckerChain(items, manualMode);
  return evaluateCheckerChain(items.slice(0, -1), manualMode);
}

export function checkerWordsNeedingCheck(
  items: CheckerItem[],
  manualMode: boolean
): string[] {
  if (manualMode) return [];
  const words: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (item.isSeed || item.manualOverride || item.analysis || !item.inChain) continue;
    if (item.languageStatus === 'error') continue;
    if (!seen.has(item.text)) {
      seen.add(item.text);
      words.push(item.text);
    }
  }
  return words;
}

export function checkerStatusLabel(item: CheckerItem): string {
  if (item.isSeed) return 'คำตั้งต้น';
  if (item.manualOverride) return 'อนุโลมผ่าน';
  if (item.status === 'duplicate') {
    return item.duplicateKind === 'word' ? 'ซ้ำคำเต็ม' : 'ซ้ำพยางค์';
  }
  if (item.status === 'not_noun') return 'ไม่ใช่คำนาม';
  if (item.status === 'waiting_previous') return 'รอผลคำก่อนหน้า';
  if (isCheckerSpellingPrompt(item)) return 'อาจสะกดผิด · รอยืนยัน';
  if (item.status === 'review') return 'ยังไม่แน่ใจ · รอทบทวน';
  if (item.status === 'valid') return 'ผ่าน';
  if (item.status === 'manual') return 'ตรวจเอง';
  if (item.languageStatus === 'error' || item.status === 'error') {
    return 'ตรวจไม่สำเร็จ';
  }
  if (item.languageStatus === 'analyzing') return 'กำลังให้ AI ตรวจ…';
  return 'รอ AI ตรวจ…';
}
