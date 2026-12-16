import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createSqlStore } from '../lib/sql-store.ts';
import { checkerCommand } from '../lib/checker-service.ts';
import {
  appendCheckerWord,
  applyCheckerAnalyses,
  applyCheckerSpellingExplanation,
  checkerWordsNeedingCheck,
  confirmCheckerSpelling,
  createSeedItem,
  editCheckerItem,
  evaluateCheckerChain,
  isCheckerSpellingPrompt,
  overrideCheckerItem,
  removeCheckerItem,
  undoLastCheckerItem,
} from '../lib/checker.ts';

const noun = (syllables) => ({
  syllables,
  category: 'noun',
  nounType: 'common',
  reason: 'คำนาม',
  suggestions: [],
  titleContext: '',
});

const verb = (syllables) => ({
  syllables,
  category: 'verb',
  nounType: 'none',
  reason: 'คำกริยา',
  suggestions: ['การวิ่ง'],
  titleContext: '',
});

function createMemoryStore() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../database/schema.sql', import.meta.url), 'utf8'));
  return createSqlStore(
    async (query, parameters) => db.prepare(query).all(...parameters),
    () => 10000,
    async (work) => {
      db.exec('BEGIN');
      try {
        const value = await work(async (q, p) => db.prepare(q).all(...p));
        db.exec('COMMIT');
        return value;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    }
  );
}

test('checker excludes whole-word duplicates and non-nouns automatically while preserving last valid anchor', () => {
  const seed = createSeedItem({ text: 'ทะเล', analysis: noun(['ทะ', 'เล']) });
  let items = [seed];

  // #1 ปลา (speaker ต้น) -> valid
  const step1 = appendCheckerWord(items, {
    text: 'ปลา',
    speaker: 'ต้น',
    cachedAnalysis: noun(['ปลา']),
    manualMode: false,
  });
  items = step1.evaluation.items;
  assert.equal(step1.item.status, 'valid');
  assert.equal(step1.item.inChain, true);
  assert.equal(step1.evaluation.activeAnchor?.text, 'ปลา');

  // #2 ปลาดาว -> syllable duplicate with #1 ปลา -> excluded, anchor stays #1 ปลา!
  const step2 = appendCheckerWord(items, {
    text: 'ปลาดาว',
    speaker: 'มิ้น',
    cachedAnalysis: noun(['ปลา', 'ดาว']),
    manualMode: false,
  });
  items = step2.evaluation.items;
  assert.equal(step2.item.status, 'duplicate');
  assert.equal(step2.item.duplicateKind, 'syllable');
  assert.equal(step2.item.inChain, false);
  assert.deepEqual(step2.item.repeated, ['ปลา']);
  assert.equal(step2.item.matchedText, 'ปลา');
  assert.equal(step2.item.matchedSpeaker, 'ต้น');
  assert.equal(step2.evaluation.activeAnchor?.text, 'ปลา');

  // #3 วิ่ง -> not_noun -> excluded, anchor stays #1 ปลา!
  const step3 = appendCheckerWord(items, {
    text: 'วิ่ง',
    cachedAnalysis: verb(['วิ่ง']),
    manualMode: false,
  });
  items = step3.evaluation.items;
  assert.equal(step3.item.status, 'not_noun');
  assert.equal(step3.item.inChain, false);
  assert.equal(step3.evaluation.activeAnchor?.text, 'ปลา');

  // #4 ปลาดาว -> allowed again because #2 ปลาดาว was rejected from chain! And compares against #1 ปลา? Wait: ปลาดาว shares ปลา with #1 ปลา, so let's test แมว then ปลาดาว!
  const step4 = appendCheckerWord(items, {
    text: 'แมว',
    cachedAnalysis: noun(['แมว']),
    manualMode: false,
  });
  items = step4.evaluation.items;
  assert.equal(step4.item.status, 'valid');
  assert.equal(step4.evaluation.activeAnchor?.text, 'แมว');

  const step5 = appendCheckerWord(items, {
    text: 'ปลาดาว',
    cachedAnalysis: noun(['ปลา', 'ดาว']),
    manualMode: false,
  });
  items = step5.evaluation.items;
  assert.equal(step5.item.status, 'valid');
  assert.equal(step5.item.inChain, true);

  // #6 ทะเล -> whole-word duplicate against seed (#0 ทะเล), even without syllables
  const step6 = appendCheckerWord(items, {
    text: ' ทะเล ',
    manualMode: false,
  });
  items = step6.evaluation.items;
  assert.equal(step6.item.status, 'duplicate');
  assert.equal(step6.item.duplicateKind, 'word');
  assert.equal(step6.item.matchedPlayNumber, 0);
  assert.equal(step6.item.inChain, false);
  assert.equal(step6.evaluation.activeAnchor?.text, 'ปลาดาว');
  assert.deepEqual(checkerWordsNeedingCheck(items, false), []);
});

test('checker supports referee override, editing, undo, removal, and async AI updates', () => {
  let items = [createSeedItem({ text: 'ทะเล', analysis: noun(['ทะ', 'เล']) })];

  // Queued word without cached analysis
  let res = appendCheckerWord(items, { text: 'ทะเลสาบ', manualMode: false });
  items = res.evaluation.items;
  assert.equal(res.item.status, 'waiting_analysis');
  assert.deepEqual(checkerWordsNeedingCheck(items, false), ['ทะเลสาบ']);

  // Async AI arrives and marks it duplicate syllable
  res.evaluation = applyCheckerAnalyses(
    items,
    { ทะเลสาบ: noun(['ทะ', 'เล', 'สาบ']) },
    false
  );
  items = res.evaluation.items;
  assert.equal(items[1].status, 'duplicate');
  assert.equal(items[1].inChain, false);
  assert.equal(res.evaluation.activeAnchor?.text, 'ทะเล');

  // Referee overrides -> now inChain & activeAnchor
  const overridden = overrideCheckerItem(items, items[1].id, false);
  items = overridden.items;
  assert.equal(items[1].status, 'manual');
  assert.equal(items[1].inChain, true);
  assert.equal(overridden.activeAnchor?.text, 'ทะเลสาบ');

  // Referee edits word -> re-evaluates
  const edited = editCheckerItem(
    items,
    items[1].id,
    'ปลา',
    false,
    'บีม',
    noun(['ปลา'])
  );
  items = edited.items;
  assert.equal(items[1].text, 'ปลา');
  assert.equal(items[1].speaker, 'บีม');
  assert.equal(items[1].status, 'valid');

  // Undo removes last item; remove removes specific item
  const undone = undoLastCheckerItem(items, false);
  assert.equal(undone.items.length, 1);
  assert.equal(undone.activeAnchor?.text, 'ทะเล');

  const removed = removeCheckerItem(items, items[0].id, false);
  assert.equal(removed.items.length, 1);
  assert.equal(removed.items[0].text, 'ปลา');
});

test('checker handles spelling confirmation and manual mode', () => {
  const seed = createSeedItem({ text: 'ทะเล', analysis: noun(['ทะ', 'เล']) });
  let items = [seed];
  const typo = appendCheckerWord(items, {
    text: 'กระเพา',
    cachedAnalysis: {
      syllables: ['กระ', 'เพา'],
      category: 'uncertain',
      nounType: 'none',
      reason: 'อาจสะกดผิด',
      suggestions: ['กะเพรา'],
      titleContext: '',
      misspelled: true,
    },
    manualMode: false,
  });
  items = typo.evaluation.items;
  assert.equal(items[1].status, 'review');
  assert.equal(isCheckerSpellingPrompt(items[1]), true);

  const confirmed = confirmCheckerSpelling(
    items,
    items[1].id,
    'กะเพรา',
    false,
    noun(['กะ', 'เพรา'])
  );
  assert.equal(confirmed.items[1].text, 'กะเพรา');
  assert.equal(confirmed.items[1].status, 'valid');

  const explained = applyCheckerSpellingExplanation(
    items,
    items[1].id,
    'เป็นชื่อร้านอาหาร',
    noun(['กระ', 'เพา']),
    false
  );
  assert.equal(explained.items[1].status, 'valid');
  assert.equal(explained.items[1].spellingResolved, true);

  // Manual mode checks whole-word duplicates immediately without needing AI
  const manualEval = evaluateCheckerChain(
    [
      createSeedItem({ text: 'ทะเล', manual: true }),
      appendCheckerWord([], { text: 'ปลา', manualMode: true }).item,
      appendCheckerWord([], { text: 'ทะเล', manualMode: true }).item,
    ],
    true
  );
  assert.equal(manualEval.items[1].status, 'manual');
  assert.equal(manualEval.items[2].status, 'duplicate');
  assert.equal(manualEval.items[2].duplicateKind, 'word');
  assert.equal(checkerWordsNeedingCheck(manualEval.items, true).length, 0);
});

test('checkerCommand handles seed, lookup, analyze with dictionary reuse, and explainSpelling', async () => {
  const store = createMemoryStore();
  let analyzeCalls = 0;
  const provider = {
    configured: true,
    model: 'test-model',
    async analyze(words) {
      analyzeCalls++;
      const out = {};
      for (const w of words) {
        out[w] =
          w === 'ทะเล'
            ? noun(['ทะ', 'เล'])
            : w === 'ปลา'
              ? noun(['ปลา'])
              : noun([w]);
      }
      return out;
    },
    async reviewAnalysis({ word }) {
      return {
        verdict: 'revise',
        analysis: noun([word]),
        reason: 'รับรองเป็นชื่อเฉพาะ',
      };
    },
  };

  // Seed fails cleanly when dictionary has no nouns yet
  await assert.rejects(
    () => checkerCommand(store, provider, { action: 'seed' }),
    /ฐานคำยังไม่มีคำนาม/
  );

  // Analyze saves into dictionary; subsequent lookup and analyze reuse DB without AI call
  const firstAnalyze = await checkerCommand(store, provider, {
    action: 'analyze',
    words: ['ทะเล', 'ปลา'],
  });
  assert.equal(analyzeCalls, 1);
  assert.deepEqual(firstAnalyze.analyses['ทะเล'].syllables, ['ทะ', 'เล']);
  assert.deepEqual(firstAnalyze.unresolved, []);

  const lookupRes = await checkerCommand(store, provider, {
    action: 'lookup',
    words: ['ทะเล', 'แมว'],
  });
  assert.ok(lookupRes.analyses['ทะเล']);
  assert.equal(lookupRes.analyses['แมว'], undefined);

  const secondAnalyze = await checkerCommand(store, provider, {
    action: 'analyze',
    words: ['ทะเล'],
  });
  assert.equal(analyzeCalls, 1);
  assert.ok(secondAnalyze.analyses['ทะเล']);

  // Seed now works because ทะเล / ปลา are in word_dictionary
  const seeded = await checkerCommand(store, provider, { action: 'seed' });
  assert.ok(['ทะเล', 'ปลา'].includes(seeded.word.text));

  // explainSpelling calls reviewAnalysis and stores valid noun
  const explained = await checkerCommand(store, provider, {
    action: 'explainSpelling',
    word: 'กะเพา',
    original: {
      syllables: ['กะ', 'เพา'],
      category: 'uncertain',
      nounType: 'none',
      reason: 'อาจสะกดผิด',
      suggestions: ['กะเพรา'],
      titleContext: '',
      misspelled: true,
    },
    explanation: 'เป็นชื่อเฉพาะของตัวละคร',
  });
  assert.equal(explained.analysis?.category, 'noun');
  const cachedAfterExplain = await checkerCommand(store, provider, {
    action: 'lookup',
    words: ['กะเพา'],
  });
  assert.equal(cachedAfterExplain.analyses['กะเพา']?.category, 'noun');
});

test('checkerCommand omits detailed noun meaning/titleContext from client responses while keeping rejection reasons', async () => {
  const store = createMemoryStore();
  await store.saveAnalyses('model', {
    ทะเล: {
      syllables: ['ทะ', 'เล'],
      category: 'noun',
      nounType: 'song',
      reason: 'ความหมายยาวของเพลงทะเล',
      suggestions: [],
      titleContext: 'ชื่อเพลงหรือบริบทผลงานยาว',
    },
    วิ่ง: verb(['วิ่ง']),
  });

  const res = await checkerCommand(
    store,
    { configured: false, model: 'unused', analyze: async () => ({}), reviewAnalysis: async () => { throw new Error('unused'); } },
    { action: 'lookup', words: ['ทะเล', 'วิ่ง'] }
  );
  assert.equal(res.analyses['ทะเล'].category, 'noun');
  assert.equal(res.analyses['ทะเล'].reason, 'คำนาม');
  assert.equal(res.analyses['ทะเล'].titleContext, '');
  assert.equal(res.analyses['วิ่ง'].reason, 'คำกริยา');
});
