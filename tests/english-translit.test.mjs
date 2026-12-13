import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import {
  ENGLISH_NOUN_LEXICON,
  lookupEnglishNounSyllables,
  transliterateEnglishPhrase,
  transliterateMixedFallback,
} from '../lib/english-translit.ts';
import { analyzeLocally } from '../lib/local-analyzer.ts';
import { createProvider } from '../lib/gemini.ts';
import { validateSyllables } from '../lib/game.ts';
import { createSqlStore } from '../lib/sql-store.ts';
import { RoomService } from '../lib/rooms.ts';

const schema = readFileSync(new URL('../database/schema.sql', import.meta.url), 'utf8');
const noun = (syllables, extra = {}) => ({
  syllables,
  category: 'noun',
  nounType: 'common',
  reason: 'ทดสอบ',
  suggestions: [],
  titleContext: '',
  ...extra,
});

test('every ENGLISH_NOUN_LEXICON entry produces valid Thai syllables under validateSyllables', () => {
  assert.ok(Object.keys(ENGLISH_NOUN_LEXICON).length >= 150);
  for (const [word, syllables] of Object.entries(ENGLISH_NOUN_LEXICON)) {
    assert.deepEqual(validateSyllables(word, syllables), syllables, `Failed on ${word}`);
    assert.equal(/[A-Za-z]/.test(syllables.join('')), false, `Latin left in ${word}`);
  }
});

test('rule-based transliterator converts unknown English words, camelCase and phrases to valid Thai units', () => {
  const cases = ['Nintendo', 'Pikachu', 'Spotify', 'iPhone', 'SuperMan', 'Bluetooth', 'Nintendo Switch'];
  for (const word of cases) {
    const syllables = transliterateEnglishPhrase(word);
    assert.ok(syllables.length >= 1, `Empty transliteration for ${word}`);
    assert.equal(/[A-Za-z]/.test(syllables.join('')), false, `Latin left for ${word}: ${syllables}`);
    assert.deepEqual(validateSyllables(word, syllables), syllables, `validateSyllables failed for ${word}`);
  }

  assert.deepEqual(transliterateEnglishPhrase('apple'), ['แอป', 'เปิล']);
  assert.deepEqual(transliterateEnglishPhrase('Tilly Birds'), ['ทิล', 'ลี่', 'เบิร์ดส์']);
  assert.deepEqual(transliterateEnglishPhrase('Nintendo'), ['นิน', 'เทน', 'โด']);
  assert.deepEqual(transliterateEnglishPhrase('Spotify'), ['สปอ', 'ติ', 'ฟาย']);
});

test('lookupEnglishNounSyllables excludes standalone pure color adjectives and non-nouns', () => {
  assert.deepEqual(lookupEnglishNounSyllables('Apple'), ['แอป', 'เปิล']);
  assert.deepEqual(lookupEnglishNounSyllables('  ICE CREAM  '), ['ไอซ์', 'ครีม']);
  assert.equal(lookupEnglishNounSyllables('red'), null);
  assert.equal(lookupEnglishNounSyllables('blue'), null);
  assert.equal(lookupEnglishNounSyllables('run'), null);
  assert.equal(lookupEnglishNounSyllables('happy'), null);
});

test('analyzeLocally resolves English loanword nouns and mixed Thai-English compounds offline', async () => {
  const dict = {
    กาแฟ: noun(['กา', 'แฟ']),
    วิ่ง: { syllables: ['วิ่ง'], category: 'verb', nounType: 'none', reason: 'กริยา', suggestions: [], titleContext: '' },
  };
  const lookup = async (words) =>
    Object.fromEntries(words.filter((w) => dict[w]).map((w) => [w, dict[w]]));

  const pizza = await analyzeLocally('Pizza', lookup);
  assert.equal(pizza?.category, 'noun');
  assert.deepEqual(pizza?.syllables, ['พิซ', 'ซ่า']);

  const latte = await analyzeLocally('กาแฟ Latte', lookup);
  assert.equal(latte?.category, 'noun');
  assert.deepEqual(latte?.syllables, ['กา', 'แฟ', 'ลา', 'เต้']);

  // Must NOT false-accept Thai verb + English noun!
  assert.equal(await analyzeLocally('วิ่ง Latte', lookup), null);
  // Must NOT auto-accept standalone unknown English word or color adjective.
  assert.equal(await analyzeLocally('beautiful', lookup), null);
  assert.equal(await analyzeLocally('red', lookup), null);
});

test('gemini provider recovers Thai syllables from reading or rule transliterator when model leaves Latin letters', async () => {
  const provider = createProvider('fake-key', 'fake-model', async (_url, init) => {
    const input = JSON.parse(JSON.parse(init.body).contents[0].parts[0].text);
    const items = input.words.map((word) => {
      if (word === 'Spotify') {
        return {
          word,
          reading: ['สปอ', 'ติ', 'ฟาย'],
          syllables: ['Spotify'], // model forgot to transliterate syllables
          category: 'noun',
          nounType: 'proper',
          reason: 'ชื่อบริการฟังเพลง',
          suggestions: [],
          titleContext: '',
          misspelled: false,
        };
      }
      if (word === 'กาแฟNintendo') {
        return {
          word,
          reading: [],
          syllables: ['กา', 'แฟ', 'Nintendo'], // partial transliteration failure
          category: 'noun',
          nounType: 'common',
          reason: 'คำผสม',
          suggestions: [],
          titleContext: '',
          misspelled: false,
        };
      }
      throw new Error(`Unexpected word ${word}`);
    });
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ items }) }] } }] });
  });

  const out = await provider.analyze(['Spotify', 'กาแฟNintendo']);
  assert.deepEqual(out['Spotify'].syllables, ['สปอ', 'ติ', 'ฟาย']);
  assert.deepEqual(out['กาแฟNintendo'].syllables, ['กา', 'แฟ', 'นิน', 'เทน', 'โด']);
  assert.deepEqual(transliterateMixedFallback('Starbucks ทอง', ['ทอง']), ['สตาร์', 'บักส์', 'ทอง']);
});

test('RoomService detects English/Thai syllable duplicates locally on submit with zero LLM calls', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  const store = createSqlStore(async (q, p) => db.prepare(q).all(...p), () => 1000);
  store.randomNoun = async () => ({ text: 'แอปเปิล', analysis: noun(['แอป', 'เปิล']) });

  let modelCalls = 0;
  const provider = {
    configured: false,
    model: 'offline',
    analyze: async () => {
      modelCalls++;
      throw new Error('Model must not be called');
    },
    reviewAnalysis: async () => {
      throw new Error('Not used');
    },
    judgeConnection: async () => ({ connected: true, reason: '' }),
    segment: async () => ({}),
  };

  const service = new RoomService(store, provider, () => 1000);
  const token = crypto.randomUUID() + crypto.randomUUID();
  const created = await service.command({
    action: 'create',
    token,
    mode: 'shared',
    names: ['A', 'B'],
    seconds: 0,
    commandId: crypto.randomUUID(),
  });
  await service.command({ action: 'start', code: created.code, token, commandId: crypto.randomUUID() });
  const state = await service.command({
    action: 'submit',
    code: created.code,
    token,
    text: 'apple',
    turn: 1,
    commandId: crypto.randomUUID(),
  });

  assert.equal(modelCalls, 0);
  assert.equal(state.result?.reason, 'duplicate');
  assert.deepEqual(state.events[0].syllables, ['แอป', 'เปิล']);
  db.close();
});
