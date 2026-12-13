import test from 'node:test';
import assert from 'node:assert/strict';
import { alignReadingToWritten } from '../lib/sound-unit-aligner.ts';
import { parseAnalyses } from '../lib/gemini.ts';

const cases = [
  ['วิทยาศาสตร์', ['วิด', 'ทะ', 'ยา', 'สาด'], ['วิท', 'ท', 'ยา', 'ศาสตร์']],
  ['ภาพยนตร์', ['พาบ', 'พะ', 'ยน'], ['ภาพ', 'พ', 'ยนตร์']],
  ['วิทยาลัย', ['วิด', 'ทะ', 'ยา', 'ไล'], ['วิท', 'ท', 'ยา', 'ลัย']],
  ['วิทยุ', ['วิด', 'ทะ', 'ยุ'], ['วิท', 'ท', 'ยุ']],
  ['จิตวิทยา', ['จิด', 'ตะ', 'วิด', 'ทะ', 'ยา'], ['จิต', 'ต', 'วิท', 'ท', 'ยา']],
  ['อวัยวะ', ['อะ', 'ไว', 'ยะ', 'วะ'], ['อ', 'วัย', 'ย', 'วะ']],
  ['รัฐมนตรี', ['รัด', 'ทะ', 'มน', 'ตรี'], ['รัฐ', 'ท', 'มน', 'ตรี']],
  ['ผลไม้', ['ผน', 'ละ', 'ไม้'], ['ผล', 'ล', 'ไม้']],
  ['พลเมือง', ['พน', 'ละ', 'เมือง'], ['พล', 'ล', 'เมือง']],
  ['คมนาคม', ['คม', 'มะ', 'นา', 'คม'], ['คม', 'ม', 'นา', 'คม']],
  ['ประวัติศาสตร์', ['ปะ', 'หวัด', 'ติ', 'สาด'], ['ประ', 'วัติ', 'ศาสตร์']],
  ['ประวัติ', ['ปะ', 'หวัด', 'ติ'], ['ประ', 'วัติ']],
  ['มหาสมุทร', ['มะ', 'หา', 'สะ', 'หมุด'], ['ม', 'หา', 'ส', 'มุทร']],
  ['กรุงเทพมหานคร', ['กรุง', 'เทบ', 'มะ', 'หา', 'นะ', 'คอน'], ['กรุง', 'เทพ', 'ม', 'หา', 'น', 'คร']],
  ['โทรศัพท์', ['โท', 'ระ', 'สับ'], ['โท', 'ร', 'ศัพท์']],
  ['ตลาดทุกวัน', ['ตะ', 'หลาด', 'ทุก', 'วัน'], ['ต', 'ลาด', 'ทุก', 'วัน']],
  ['ธรรมชาติ', ['ทำ', 'มะ', 'ชาด'], ['ธรร', 'ม', 'ชาติ']],
  ['ศาสนา', ['สาด', 'สะ', 'หนา'], ['ศาส', 'ส', 'นา']],
  ['วาสนา', ['วาด', 'สะ', 'หนา'], ['วาส', 'ส', 'นา']],
  ['จันทร์', ['จัน'], ['จันทร์']],
  ['จันทน์', ['จัน'], ['จันทน์']],
  ['ชีววิทยา', ['ชี', 'วะ', 'วิด', 'ทะ', 'ยา'], ['ชี', 'ว', 'วิท', 'ท', 'ยา']],
  ['ปรารถนา', ['ปราด', 'ถะ', 'หนา'], ['ปรารถ', 'ถ', 'นา']],
];

test('alignReadingToWritten produces exact game sound units for Thai linking and implicit-vowel words', () => {
  for (const [word, reading, expected] of cases) {
    const actual = alignReadingToWritten(word, reading);
    assert.deepEqual(actual, expected, `word=${word} reading=${reading.join('-')}`);
  }
});

test('alignReadingToWritten returns null for English words or incompatible readings', () => {
  assert.equal(alignReadingToWritten('apple', ['แอป', 'เปิล']), null);
  assert.equal(alignReadingToWritten('ทะเล', ['ภู', 'เขา']), null);
});

test('parseAnalyses uses reading to repair missing linking consonants and invalid vowel insertions', () => {
  const result = parseAnalyses(['ภาพยนตร์', 'วิทยาศาสตร์', 'ประวัติศาสตร์'], {
    items: [
      {
        word: 'ภาพยนตร์',
        reading: ['พาบ', 'พะ', 'ยน'],
        syllables: ['ภาพ', 'ยนตร์'], // Model forgot linking พ
        category: 'noun',
        nounType: 'common',
        reason: 'คำนาม',
        suggestions: [],
        titleContext: '',
        misspelled: false,
      },
      {
        word: 'วิทยาศาสตร์',
        reading: ['วิด', 'ทะ', 'ยา', 'สาด'],
        syllables: ['วิท', 'ทะ', 'ยา', 'ศาสตร์'], // Model inserted ทะ which fails validateSyllables
        category: 'noun',
        nounType: 'common',
        reason: 'คำนาม',
        suggestions: [],
        titleContext: '',
        misspelled: false,
      },
      {
        word: 'ประวัติศาสตร์',
        reading: ['ปะ', 'หวัด', 'ติ', 'สาด'],
        syllables: ['ประ', 'วัติ', 'ศาสตร์'],
        category: 'noun',
        nounType: 'common',
        reason: 'คำนาม',
        suggestions: [],
        titleContext: '',
        misspelled: false,
      },
    ],
  });

  assert.deepEqual(result['ภาพยนตร์'].syllables, ['ภาพ', 'พ', 'ยนตร์']);
  assert.deepEqual(result['วิทยาศาสตร์'].syllables, ['วิท', 'ท', 'ยา', 'ศาสตร์']);
  assert.deepEqual(result['ประวัติศาสตร์'].syllables, ['ประ', 'วัติ', 'ศาสตร์']);
});
