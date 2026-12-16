import { validateSpellingExplanation, validateWord } from './game.ts';
import { AiError } from './gemini.ts';
import type { LanguageProvider } from './gemini.ts';
import type { RoomStore } from './rooms.ts';
import { isSpellingPrompt, validateAnalysis } from './word-analysis.ts';
import type { WordAnalysis } from './word-analysis.ts';

function compactAnalysisForClient(analysis: WordAnalysis): WordAnalysis {
  const needsReason = analysis.category !== 'noun' || isSpellingPrompt(analysis);
  return {
    ...analysis,
    reason: needsReason ? analysis.reason : 'คำนาม',
    titleContext: '',
  };
}

function compactAnalysesForClient(
  entries: Record<string, WordAnalysis>
): Record<string, WordAnalysis> {
  return Object.fromEntries(
    Object.entries(entries).map(([word, analysis]) => [
      word,
      compactAnalysisForClient(analysis),
    ])
  );
}

export type CheckerRequest = {
  action?: unknown;
  words?: unknown;
  word?: unknown;
  original?: unknown;
  explanation?: unknown;
};

function parseWordList(input: unknown, max: number): string[] {
  if (!Array.isArray(input) || !input.length || input.length > max) {
    throw new Error(`ส่งคำตรวจได้ครั้งละ 1–${max} คำ`);
  }
  const seen = new Set<string>();
  const words: string[] = [];
  for (const raw of input) {
    const word = validateWord(raw);
    if (!seen.has(word)) {
      seen.add(word);
      words.push(word);
    }
  }
  return words;
}

export async function checkerCommand(
  store: RoomStore,
  provider: Pick<LanguageProvider, 'configured' | 'model' | 'analyze' | 'reviewAnalysis'>,
  input: CheckerRequest,
  clock: () => number = () => Date.now()
) {
  const action = String(input.action ?? '');

  if (action === 'seed') {
    const noun = await store.randomNoun();
    if (!noun) {
      throw new Error(
        'ฐานคำยังไม่มีคำนามที่ใช้ได้ เลือกพิมพ์คำตั้งต้นเองหรือเริ่มจากว่าง'
      );
    }
    return {
      word: {
        text: noun.text,
        analysis: compactAnalysisForClient(noun.analysis),
      },
      configured: provider.configured,
      model: provider.model,
    };
  }

  if (action === 'lookup') {
    const words = parseWordList(input.words, 20);
    const analyses = await store.analyses(provider.model, words);
    return {
      analyses: compactAnalysesForClient(analyses),
      configured: provider.configured,
      model: provider.model,
    };
  }

  if (action === 'analyze') {
    const words = parseWordList(input.words, 6);
    const entries = await store.analyses(provider.model, words);
    const missing = words.filter((w) => !Object.hasOwn(entries, w));

    if (!missing.length) {
      return {
        analyses: compactAnalysesForClient(entries),
        unresolved: [] as string[],
        error: null as string | null,
        retryAfter: 0,
        configured: provider.configured,
        model: provider.model,
      };
    }

    if (!provider.configured) {
      return {
        analyses: compactAnalysesForClient(entries),
        unresolved: missing,
        error: 'ยังไม่ได้ตั้งค่า Gemini API Key ที่เซิร์ฟเวอร์ — ตรวจคำที่มีในฐานคำให้แล้ว',
        retryAfter: 60000,
        configured: false,
        model: provider.model,
      };
    }

    const claimId = crypto.randomUUID();
    const now = clock();
    const owned = await store.claimAnalyses(missing, claimId, now + 65000, now);
    try {
      Object.assign(entries, await store.analyses(provider.model, owned));
      const freshWords = owned.filter((w) => !Object.hasOwn(entries, w));
      if (freshWords.length) {
        const fresh = await provider.analyze(freshWords);
        await store.saveAnalyses(provider.model, fresh);
      }
      Object.assign(entries, await store.analyses(provider.model, words));
      const unresolved = words.filter((w) => !Object.hasOwn(entries, w));
      return {
        analyses: compactAnalysesForClient(entries),
        unresolved,
        error: unresolved.length
          ? `รับผลคำที่ผ่านแล้ว ยังรอตรวจอีก ${unresolved.length} คำ`
          : null,
        retryAfter: unresolved.length ? 15000 : 0,
        configured: provider.configured,
        model: provider.model,
      };
    } catch (error) {
      Object.assign(entries, await store.analyses(provider.model, words));
      const unresolved = words.filter((w) => !Object.hasOwn(entries, w));
      const message =
        error instanceof Error ? error.message : 'ตรวจคำไม่ได้ชั่วคราว';
      const retryAfter = error instanceof AiError ? error.retryAfter : 30000;
      return {
        analyses: compactAnalysesForClient(entries),
        unresolved,
        error: message,
        retryAfter,
        configured: provider.configured,
        model: provider.model,
      };
    } finally {
      await store.releaseAnalyses(owned, claimId);
    }
  }

  if (action === 'explainSpelling') {
    const word = validateWord(input.word);
    const explanation = validateSpellingExplanation(input.explanation);
    const original = validateAnalysis(word, input.original);
    if (!provider.configured) {
      return {
        analysis: null as WordAnalysis | null,
        configured: false,
        model: provider.model,
      };
    }
    const proposal: WordAnalysis = {
      syllables: original.syllables,
      category: 'noun',
      nounType: 'common',
      reason: explanation,
      suggestions: [],
      titleContext: '',
    };
    const review = await provider.reviewAnalysis({
      word,
      original,
      proposal,
      request: `กรรมการ/ผู้เล่นยืนยันว่าสะกดคำนี้ถูกต้องและไม่ใช่คำอื่น พร้อมอธิบายว่า: ${explanation} กรุณาตรวจสอบคำ “${word}” อีกครั้งว่าเป็นคำนามหรือชื่อเฉพาะที่ใช้ได้หรือไม่`,
    });
    const validated = validateAnalysis(word, review.analysis);
    const { misspelled: _, ...clean } = validated;
    if (clean.category !== 'uncertain') {
      await store.saveAnalyses(provider.model, { [word]: clean });
    }
    return {
      analysis: clean,
      configured: true,
      model: provider.model,
    };
  }

  throw new Error('คำสั่งตรวจคำไม่ถูกต้อง');
}
