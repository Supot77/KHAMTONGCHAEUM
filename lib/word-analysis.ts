import { validateSyllables } from './game.ts';

// Change this when classification or spelling policy changes; old cache stays intact.
export const ANALYSIS_POLICY = 'thai-noun-titles-v4-person-multi-sense';
export const CATEGORIES = ['noun','verb','adjective','adverb','sentence','phrase','other','uncertain'] as const;
export const NOUN_TYPES = ['common','proper','person','nominalized','song','movie','series','none'] as const;
export type AlternateMeaning = {
  category: typeof CATEGORIES[number];
  nounType: typeof NOUN_TYPES[number];
  meaning: string;
  titleContext?: string;
};
export type WordAnalysis = {
  syllables:string[];
  category:typeof CATEGORIES[number];
  nounType:typeof NOUN_TYPES[number];
  reason:string;
  suggestions:string[];
  titleContext:string;
  misspelled?:boolean;
  altMeanings?:AlternateMeaning[];
};
export type MeaningOption = {
  index: number;
  category: typeof CATEGORIES[number];
  nounType: typeof NOUN_TYPES[number];
  meaning: string;
  titleContext: string;
  valid: boolean;
};

export function validateAlternateMeaning(input:unknown):AlternateMeaning {
  const m=input as AlternateMeaning;
  if(!m||typeof m!=='object'||!CATEGORIES.includes(m.category)||!NOUN_TYPES.includes(m.nounType)||
    typeof m.meaning!=='string'||!m.meaning.trim()||m.meaning.length>300||
    (m.titleContext!==undefined&&(typeof m.titleContext!=='string'||m.titleContext.length>300))||
    (m.category==='noun'&&m.nounType==='none')||(m.category!=='noun'&&m.nounType!=='none')||
    (['song','movie','series'].includes(m.nounType)&&!(m.titleContext??'').trim())) {
    throw new Error('ข้อมูลความหมายเพิ่มเติมไม่ครบหรือขัดแย้งกัน กรุณาตรวจสอบ');
  }
  const cleanContext=(m.titleContext??'').trim();
  return {
    category:m.category,
    nounType:m.nounType,
    meaning:m.meaning.trim(),
    ...(cleanContext?{titleContext:cleanContext}:{}),
  };
}

export function isSpellingPrompt(a:WordAnalysis):boolean {
  if(!a.suggestions.length)return false;
  if(a.misspelled===true)return true;
  return a.category==='other'&&a.reason.startsWith('แก้รูปสะกดเป็น');
}

export function meaningOptions(a:WordAnalysis):MeaningOption[] {
  const primary:MeaningOption={
    index:0,
    category:a.category,
    nounType:a.nounType,
    meaning:a.reason,
    titleContext:a.titleContext,
    valid:a.category==='noun',
  };
  const extras=(a.altMeanings??[]).map((m,i)=>({
    index:i+1,
    category:m.category,
    nounType:m.nounType,
    meaning:m.meaning,
    titleContext:m.titleContext??'',
    valid:m.category==='noun',
  }));
  return [primary,...extras];
}

export function isMeaningPrompt(a:WordAnalysis):boolean {
  if(isSpellingPrompt(a))return false;
  if(!a.altMeanings?.length)return false;
  const options=meaningOptions(a);
  const hasValid=options.some(o=>o.category==='noun');
  const hasNonValid=options.some(o=>o.category!=='noun');
  // Ask the player when a word has conflicting meanings (e.g. adjective "สีแดง" vs person name "แดง").
  return hasValid&&hasNonValid;
}

export function validateAnalysis(word:string,input:unknown):WordAnalysis {
  const a=input as WordAnalysis;
  if(!a || !CATEGORIES.includes(a.category) || !NOUN_TYPES.includes(a.nounType) ||
    typeof a.reason!=='string' || !a.reason.trim() || a.reason.length>500 ||
    !Array.isArray(a.suggestions) || a.suggestions.length>3 || a.suggestions.some(s=>typeof s!=='string'||!s||s.length>200) ||
    typeof a.titleContext!=='string' || a.titleContext.length>300 ||
    (a.misspelled!==undefined && typeof a.misspelled!=='boolean') ||
    (a.category==='noun' && a.nounType==='none') || (a.category!=='noun' && a.nounType!=='none') ||
    (['song','movie','series'].includes(a.nounType) && !a.titleContext.trim()) ||
    (a.altMeanings!==undefined && (!Array.isArray(a.altMeanings) || a.altMeanings.length>2))) {
    throw new Error('ผลจัดประเภทคำไม่ครบหรือขัดแย้งกัน กรุณาลองตรวจใหม่');
  }
  const altMeanings=a.altMeanings?.length?a.altMeanings.map(validateAlternateMeaning):undefined;
  const misspelled=a.misspelled===true && a.suggestions.some(s=>s.normalize('NFC').trim()!==word.normalize('NFC').trim());
  return {
    syllables:validateSyllables(word,a.syllables),
    category:a.category,
    nounType:a.nounType,
    reason:a.reason,
    suggestions:[...a.suggestions],
    titleContext:a.titleContext,
    ...(misspelled?{misspelled:true}:{}),
    ...(altMeanings?.length?{altMeanings}:{}),
  };
}

// The model supplies linguistic facts; the application decides admissibility.
export function nounDecision(a:WordAnalysis):'accept'|'reject'|'review' {
  if(isSpellingPrompt(a)||isMeaningPrompt(a)||a.category==='uncertain')return 'review';
  return a.category==='noun' ? 'accept':'reject';
}
