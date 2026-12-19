import {playerName} from './player-name.ts';
import { prepareCompetition,eliminate,nextActiveIndex,activeIds,playingIds } from './competition.ts';
import type { Competition } from './competition.ts';
import type { Challenge } from './challenge.ts';
import { validateAnalysis, nounDecision, isSpellingPrompt, isMeaningPrompt, meaningOptions } from './word-analysis.ts';
import type { WordAnalysis } from './word-analysis.ts';
export type Mode = 'shared' | 'online';
export type Player = { id: string; name: string; tokenHash: string };
export type Verification={duplicateKind?:'word'|'syllable';status:'waiting_analysis'|'waiting_previous'|'valid'|'duplicate'|'not_noun'|'review'|'manual';repeated:string[];previousId:string|null;applied:boolean};
export type Word = { id: string; playNumber?:number; phaseId?:string; text: string; playerId: string | null; previousId: string | null; syllables: string[] | null; check: 'pending' | 'valid' | 'error' | 'review'; analysis?:WordAnalysis; languageStatus?:'queued'|'analyzing'|'ready'|'uncertain'|'error'; analysisSource?:'database'|'model'; verification?:Verification; manual?: boolean; spellingResolved?: boolean; spellingExplanation?: string; meaningResolved?: boolean; chosenMeaning?: string; at: number };
export type ResetEvent = { id: string; duplicateKind?:'word'|'syllable';turn?:number;previousTurn?:number;previousPlayerId?:string|null;previousPlayerName?:string;resumeId?:string; at: number; reason: 'duplicate' | 'human' | 'not_noun'; explanation?:string; suggestions?:string[]; word: string; wordId: string; previous: string; previousId: string; playerName: string; playerId: string; syllables: string[]; reusable: {text:string; playerName:string}[]; removed: Word[]; appealed?: boolean };
export type Review = {id:string; wordId:string; playerId:string; analysis:WordAnalysis; model?:string; status?:'draft'|'checking'|'answered'|'error'|'confirming'|'approved'; requestId?:string; leaseUntil?:number; response?:{verdict:'agree'|'revise'|'uncertain';analysis:WordAnalysis;reason:string}; error?:string; approvedId?:string; approvedAnalysis?:WordAnalysis};
export type RoundResult = {loserId:string;reason:'duplicate'|'not_noun'|'human'|'timeout'|'surrender'|'challenge'|'leave'|'pause';at:number};
export const SUBMISSION_GRACE_MS=3000;
export const SUBMISSION_LEASE_MS=35000;
export const START_COUNTDOWN_MS=3000;
export const ENGINE_VERSION='1.0.0';
export type Game = {
  engineVersion?:string;
  abandonVotes?:string[];
  departedPlayers?:{id:string;name:string}[];
  submission?:{id:string;actorId:string;playerId:string;turn:number;roundId:string;text:string;remainingMs:number|null;until:number}|null;
  setsPerRound?:3|5;
  randomStarter?:boolean;
  starterId?:string|null;
  startCountdown?:{at:number;starterId:string}|null;
  continuation?:{at:number;starterId:string;anchorId:string;word:string;loserId:string}|null;
  releasedWords?:{text:string;playerName:string}[];
  competition?:Competition; pausedIds?:string[]; challenge?:Challenge|null; archiveWords?:Word[]; carriedWords?:Word[];
  roundNumber?:number; result?:RoundResult|null; reviews?:Record<string,Review>;
  code: string; mode: Mode; status: 'lobby'|'starting'|'playing'|'ended'; hostId: string; players: Player[];
  chain: Word[]; events: ResetEvent[]; roundId: string; turnIndex: number; turnNumber: number; deadline: number|null; turnSeconds: number;
  manual: boolean; aiError: string|null; nextCheckAt: number; lease: {id:string; until:number; roundId:string}|null;
  processed: string[]; createdAt:number; notice:string|null;
};

export function normalize(text:string) {
  return text
    .normalize('NFC')
    .replace(/[\u200B-\u200D\uFEFF]/g,'')
    .replace(/\u0E4D([\u0E48-\u0E4B]?)\u0E32/g,'$1\u0E33')
    .trim();
}
export function duplicateKey(text:string):string { return normalize(text).replace(/\s+/g,' ').toLowerCase(); }
export function findChainDuplicate(game:Game,text:string):Word|undefined {
  const key=duplicateKey(text);
  for(const w of game.carriedWords??[])if(duplicateKey(w.text)===key)return w;
  return game.chain.find(w=>duplicateKey(w.text)===key);
}
export function validateWord(input:unknown):string {
  if(typeof input!=='string') throw new Error('กรุณาพิมพ์คำภาษาไทย');
  const word=normalize(input);
  if(word.length<1||word.length>200||!/[\p{L}]/u.test(word)||!/^[-\p{L}\p{M}\p{N} \u2010-\u2015.,!?…:'"()&/ฯๆ]+$/u.test(word)) throw new Error('ใช้คำนามหรือชื่อผลงาน 1–200 ตัวอักษร ไม่ใส่บรรทัดใหม่');
  return word;
}
export function validateName(input:unknown):string {
  if(typeof input!=='string') throw new Error('กรุณาใส่ชื่อผู้เล่น');
  const name=normalize(input).replace(/[\u0000-\u001f\u007f]/g,'');
  if(name.length<1||name.length>20) throw new Error('ชื่อผู้เล่นต้องมี 1–20 ตัวอักษร');
  return name;
}
const ECHO_CLASSES: Record<string, string> = {
  // แม่กก
  ก: 'ก', ข: 'ก', ค: 'ก', ฆ: 'ก',
  // แม่กด (รวมเสียง ส ในคำสมาสสันสกฤต เช่น ศาสนา/วาสนา/ทัศนา)
  ด: 'ดตท', จ: 'ดตท', ช: 'ดตท', ซ: 'ดตท', ฎ: 'ดตท', ฏ: 'ดตท', ฐ: 'ดตท', ฑ: 'ดตท', ฒ: 'ดตท', ต: 'ดตท', ถ: 'ดตท', ท: 'ดตท', ธ: 'ดตท', ศ: 'ดตทส', ษ: 'ดตทส', ส: 'ดตทส',
  // แม่กบ
  บ: 'บพ', ป: 'บพ', พ: 'บพ', ฟ: 'บพ', ภ: 'บพ',
  // แม่กน
  น: 'น', ณ: 'น', ญ: 'น', ร: 'น', ล: 'น', ฬ: 'น',
  // แม่กง / แม่กม / แม่เกย / แม่เกอว
  ง: 'ง', ม: 'ม', ย: 'ย', ว: 'ว',
};
function canEchoConsonant(prevChar: string, echoPart: string): boolean {
  if (prevChar === echoPart) return true;
  const allowed = ECHO_CLASSES[prevChar];
  return Boolean(allowed && allowed.includes(echoPart));
}
function containsInOrder(haystack: string, needle: string): boolean {
  let j = 0;
  for (let i = 0; i < haystack.length && j < needle.length; i++) {
    if (haystack[i] === needle[j]) j++;
  }
  return j === needle.length;
}
export function validateSyllables(word:string, value:unknown):string[] {
  const written=word.replace(/[^\p{L}\p{M}\p{N}]/gu,'');
  const invalid=()=>new Error('ผลแบ่งพยางค์ไม่ตรงรูปเขียนเดิม กรุณาตรวจด้วยผู้เล่นหรือลองใหม่');
  if(!Array.isArray(value)||!value.length||value.length>160||value.some(s=>typeof s!=='string'||!s||s.length>200||!/^\p{L}[\p{L}\p{M}\p{N}]*$|^\p{N}+$/u.test(s)||(/^[\u0E00-\u0E7F]/.test(s)&&!/^[ก-ฮเแโใไ๐-๙]/.test(s))))throw invalid();
  if(value.join('')!==written){
    if(/[A-Za-z]/.test(written)){
      const joined=value.join('');
      const thaiWritten=written.replace(/[^\u0E00-\u0E7F]/g,'');
      if(/[\u0E00-\u0E7F]/.test(joined)&&joined.length<=Math.max(40,written.length*6)&&containsInOrder(joined,thaiWritten)){
        return value as string[];
      }
    }
    // Game sound units may replay ONE boundary consonant: วิท / ท / ยา.
    // Everything else must consume the original spelling in order. No vowel
    // insertion, phonetic rewriting, repeated marked syllable (วัติ / ติ),
    // consecutive echoes or extra terminal echo. Reading correctness still
    // belongs to the model/human reviewer; this checks written provenance only.
    let states=[{offset:0,echo:false}];
    for(let i=0;i<value.length;i++){
      const part=value[i] as string,next=new Map<string,{offset:number;echo:boolean}>();
      for(const state of states){
        if(written.startsWith(part,state.offset))next.set(`${state.offset+part.length}:0`,{offset:state.offset+part.length,echo:false});
        if(!state.echo&&i>0&&state.offset>0&&state.offset<written.length&&/^[ก-ฮ]$/u.test(part)&&canEchoConsonant(written[state.offset-1],part))next.set(`${state.offset}:1`,{offset:state.offset,echo:true});
      }
      states=[...next.values()];if(!states.length)throw invalid();
    }
    if(!states.some(s=>s.offset===written.length&&!s.echo))throw invalid();
  }
  return value as string[];
}
export function duplicates(previous:string[], current:string[]) { return [...new Set(current.filter(s=>previous.includes(s)))]; }
function randomUint32():number { return crypto.getRandomValues(new Uint32Array(1))[0]; }
export function pickRandomStarter(game:Game,avoidId?:string|null,roll=()=>randomUint32()/4294967296):string {
  const active=game.competition?.setComplete?game.players.map(p=>p.id):playingIds(game);
  const eligible=game.players.filter(p=>active.includes(p.id));
  if(!eligible.length)return game.players[0]?.id??'';
  const pool=avoidId&&eligible.length>1?eligible.filter(p=>p.id!==avoidId):eligible;
  const clamped=Math.max(0,Math.min(0.999999999,roll()));
  return pool[Math.min(pool.length-1,Math.floor(clamped*pool.length))].id;
}
export function createGame(code:string,mode:Mode,names:string[],hostHash:string,seconds:number,now=Date.now(),setsPerRound:unknown=5,randomStarter:unknown=false):Game {
  if(!['shared','online'].includes(mode)) throw new Error('โหมดไม่ถูกต้อง');
  if(names.length<1||names.length>8||(mode==='shared'&&names.length<2)) throw new Error('เล่นเครื่องเดียวใช้ผู้เล่น 2–8 คน');
  if(setsPerRound!==3&&setsPerRound!==5)throw new Error('จำนวนเซ็ตต่อรอบต้องเป็น 3 หรือ 5');
  if(typeof randomStarter!=='boolean')throw new Error('การตั้งค่าผู้เล่นเริ่มต้นไม่ถูกต้อง');
  const clean=names.map(validateName);
  if(new Set(clean).size!==clean.length) throw new Error('ชื่อผู้เล่นต้องไม่ซ้ำกัน');
  if(![0,15,30,45,60].includes(seconds)) throw new Error('เวลาต้องเป็น 15, 30, 45, 60 วินาที หรือปิดเวลา');
  const players=clean.map((name,i)=>({id:crypto.randomUUID(),name,tokenHash:i===0?hostHash:''}));
  return {engineVersion:ENGINE_VERSION,abandonVotes:[],setsPerRound,randomStarter,starterId:null,startCountdown:null,roundNumber:0,result:null,reviews:{},pausedIds:[],code,mode,status:'lobby',hostId:players[0].id,players,chain:[],events:[],roundId:crypto.randomUUID(),turnIndex:0,turnNumber:0,deadline:null,turnSeconds:seconds,manual:false,aiError:null,nextCheckAt:0,lease:null,processed:[],createdAt:now,notice:null};
}
function deadline(game:Game,now:number) { return game.turnSeconds ? now+game.turnSeconds*1000:null; }
export function startRound(game:Game,seed:{text:string;syllables:string[]},now=Date.now(),roll?:()=>number,withCountdown=false) {
  const text=validateWord(seed.text); const syllables=validateSyllables(text,seed.syllables);
  const previous=roundWords(game);const sameSet=Boolean(game.competition&&!game.competition.setComplete&&game.status!=='lobby');
  const surviving=sameSet?[...(game.carriedWords??[]),...game.chain]:[];
  prepareCompetition(game);
  if(sameSet){game.archiveWords=previous;game.carriedWords=surviving;}
  else game.carriedWords=[];
  game.roundNumber=game.competition!.round;game.submission=null;game.result=null;game.challenge=null;game.continuation=null;game.startCountdown=null;game.releasedWords=[];game.pausedIds=[];game.abandonVotes=[];
  game.roundId=crypto.randomUUID(); game.chain=[{id:crypto.randomUUID(),text,playNumber:0,playerId:null,previousId:null,syllables,check:'valid',at:now}];
  game.events=[];
  const active=playingIds(game);
  let starterIndex=nextActiveIndex(game,-1);
  let announcedRandom=false;
  if(game.randomStarter){
    const presetIndex=game.status==='lobby'&&game.starterId&&active.includes(game.starterId)?game.players.findIndex(p=>p.id===game.starterId):-1;
    if(presetIndex>=0)starterIndex=presetIndex;
    else {
      const chosenId=pickRandomStarter(game,null,roll);
      const idx=game.players.findIndex(p=>p.id===chosenId);
      if(idx>=0)starterIndex=idx;
    }
    announcedRandom=true;
  }
  game.turnIndex=starterIndex;
  game.starterId=game.players[starterIndex]?.id??null;
  game.turnNumber++;
  if(withCountdown){
    game.startCountdown={at:now+START_COUNTDOWN_MS,starterId:game.starterId??''};
    game.deadline=null;
  }else{
    game.deadline=deadline(game,now);
  }
  game.status='playing'; game.aiError=null;game.lease=null;game.nextCheckAt=0;
  game.notice=announcedRandom&&game.players[starterIndex]?`สุ่มได้ ${game.players[starterIndex].name} เริ่มคำแรก`:null;
}
export function advanceStartCountdown(game:Game,now=Date.now()):boolean {
  const next=game.startCountdown;
  if(game.status!=='playing'||!next||now<next.at)return false;
  game.startCountdown=null;
  game.deadline=deadline(game,next.at);
  return true;
}
export function advanceTimeout(game:Game,now=Date.now()):boolean {
  expireSubmission(game,now);
  advanceStartCountdown(game,now);
  if(game.submission||game.startCountdown)return false;
  if(game.status!=='playing'||(game.challenge&&!['resolved','cancelled'].includes(game.challenge.phase))||game.deadline===null||now<game.deadline+SUBMISSION_GRACE_MS) return false;
  finishRound(game,game.players[game.turnIndex].id,'timeout',now);
  game.notice=`${game.players[game.turnIndex].name} หมดเวลา — ตกรอบจากเซ็ตนี้`;return true;
}
export function assertTurn(game:Game,actorId:string,expectedTurn:number,now:number,graceMs=0) {
  if(game.status!=='playing') throw new Error('รอให้เริ่มเกมก่อน');
  const pendingCountdown=game.startCountdown;
  const countdownElapsed=Boolean(pendingCountdown&&now>=pendingCountdown.at);
  if(pendingCountdown&&!countdownElapsed) throw new Error('กำลังนับถอยหลัง เตรียมตัวเริ่มเกม');
  const effectiveDeadline=countdownElapsed?deadline(game,pendingCountdown!.at):game.deadline;
  if(game.challenge&&!['resolved','cancelled'].includes(game.challenge.phase))throw new Error('กำลังชาเลนจ์ รอผลก่อนต่อคำ');
  if(game.submission)throw new Error('กำลังส่งคำ กรุณารอผลก่อน');
  if(effectiveDeadline!==null&&now>=effectiveDeadline+graceMs) throw new Error('หมดเวลาแล้ว รออัปเดตตาปัจจุบัน');
  if(expectedTurn!==game.turnNumber) throw new Error('ตาเปลี่ยนแล้ว กรุณาส่งคำอีกครั้ง');
  if(game.pausedIds?.includes(actorId)) throw new Error('กำลังพักตรวจคำ กดกลับเข้าเกมก่อนส่งคำ');
  if(game.mode==='online'&&game.players[game.turnIndex].id!==actorId) throw new Error('ยังไม่ถึงตาของคุณ');
  if(game.mode==='shared'&&actorId!==game.hostId) throw new Error('ใช้เครื่องที่สร้างเกมเพื่อส่งคำ');
  if(countdownElapsed) advanceStartCountdown(game,now);
}
export function expireSubmission(game:Game,now:number):boolean {
  const pending=game.submission;if(!pending||now<pending.until)return false;
  game.submission=null;
  if(game.status==='playing'&&game.roundId===pending.roundId&&game.turnNumber===pending.turn)game.deadline=pending.remainingMs===null?null:pending.until+pending.remainingMs;
  return true;
}
export function reserveSubmission(game:Game,actorId:string,text:string,turn:number,id:string,now:number){
  expireSubmission(game,now);
  const existing=game.submission;
  if(existing){
    if(existing.id===id&&existing.actorId===actorId&&existing.turn===turn&&existing.text===text)return;
    throw new Error('กำลังส่งคำ กรุณารอผลก่อน');
  }
  assertTurn(game,actorId,turn,now,SUBMISSION_GRACE_MS);
  if(game.chain.length>=1000)throw new Error('ครบ 1,000 คำแล้ว ให้เจ้าของห้องพักตรวจคำ');
  game.submission={id,actorId,playerId:game.players[game.turnIndex].id,turn,roundId:game.roundId,text,remainingMs:game.deadline===null?null:Math.max(0,game.deadline-now),until:now+SUBMISSION_LEASE_MS};
  game.deadline=null;
}
export function releaseSubmission(game:Game,id:string,now:number){
  expireSubmission(game,now);
  const pending=game.submission;if(!pending||pending.id!==id)return;
  game.submission=null;
  if(game.status==='playing'&&game.roundId===pending.roundId&&game.turnNumber===pending.turn)game.deadline=pending.remainingMs===null?null:now+pending.remainingMs;
}
export function submitWord(game:Game,actorId:string,input:unknown,now:number,expectedTurn:number,graceMs=0):Word {
  assertTurn(game,actorId,expectedTurn,now,graceMs);const text=validateWord(input);
  if(game.chain.length>=1000) throw new Error('ครบ 1,000 คำแล้ว ให้เจ้าของห้องจบรอบแล้วเริ่มรอบใหม่');
  const playNumber=Math.max(0,...roundWords(game).map((w,i)=>w.playNumber??(w.playerId?i:0)))+1;
  const word:Word={id:crypto.randomUUID(),playNumber,phaseId:game.roundId,text,playerId:game.players[game.turnIndex].id,previousId:game.chain.at(-1)?.id??null,syllables:null,check:'pending',languageStatus:'queued',verification:{status:'waiting_analysis',repeated:[],previousId:game.chain.at(-1)?.id??null,applied:false},at:now};
  game.chain.push(word);game.turnIndex=nextActiveIndex(game,game.turnIndex);game.turnNumber++;game.deadline=deadline(game,now);game.notice=null;evaluateWords(game,now);return word;
}
export function skipTurn(game:Game,actorId:string,now:number,expectedTurn:number) {
  assertTurn(game,actorId,expectedTurn,now);finishRound(game,game.players[game.turnIndex].id,'surrender',now);
}
export function rollback(game:Game,wordId:string,reason:'duplicate'|'human'|'not_noun',syllables:string[],now:number,match?:Word) {
  const index=game.chain.findIndex(w=>w.id===wordId);if(index<1)return;
  const word=game.chain[index];const neighbor=game.chain[index-1];const prev=match??neighbor;
  const name=(id:string|null)=>playerName(game,id);
  const removed=game.chain.splice(index);
  game.events.push({id:crypto.randomUUID(),at:now,reason,duplicateKind:reason==='duplicate'?(match?'word':'syllable'):undefined,turn:word.playNumber??index,previousTurn:prev.playNumber??game.chain.findIndex(w=>w.id===prev.id),previousPlayerId:prev.playerId,previousPlayerName:name(prev.playerId),resumeId:neighbor.id,word:word.text,wordId:word.id,previous:prev.text,previousId:prev.id,playerName:name(word.playerId),playerId:word.playerId!,syllables,explanation:reason==='not_noun'?word.analysis?.reason:undefined,suggestions:reason==='not_noun'?word.analysis?.suggestions:undefined,reusable:removed.slice(1).map(w=>({text:w.text,playerName:name(w.playerId)})),removed});
  if(game.events.length>50)game.events=game.events.slice(-50);
  finishRound(game,word.playerId!,reason,now);
  game.turnIndex=Math.max(0,game.players.findIndex(p=>p.id===word.playerId));game.turnNumber++;game.deadline=game.status==='playing'?deadline(game,now):null;game.notice=null;
}
export function applySegments(game:Game,roundId:string,results:{id:string;syllables:string[]}[],now:number) {
  if(roundId!==game.roundId)return;
  // Validate the complete batch before changing state: a malformed answer is atomic.
  const live=results.map(r=>({result:r,word:game.chain.find(w=>w.id===r.id)})).filter(r=>r.word);
  for(const {word,result} of live)validateSyllables(word!.text,result.syllables);
  for(const {word,result} of live)word!.syllables=result.syllables;
  evaluateWords(game,now);
}
function evaluateSingleWord(game:Game,current:Word,byId:Map<string,Word>,exact:Word|undefined,inChain:boolean,now:number){
  const previous=byId.get(current.previousId??'');
  let status:Verification['status']='waiting_analysis',repeated:string[]=[];
  if(current.manual)status='manual';
  else if(exact){status='duplicate';repeated=[current.text];}
  else if(current.analysis&&nounDecision(current.analysis)==='reject')status='not_noun';
  else if(current.analysis&&nounDecision(current.analysis)==='review'){status='review';if(previous?.syllables&&current.syllables)repeated=duplicates(previous.syllables,current.syllables);}
  else if(current.syllables){
    if(!previous?.syllables)status='waiting_previous';
    else {repeated=duplicates(previous.syllables,current.syllables);status=repeated.length?'duplicate':'valid';}
  }
  current.languageStatus=current.analysis?(current.analysis.category==='uncertain'?'uncertain':'ready'):(current.languageStatus??'queued');
  const live=game.status==='playing'&&(!current.phaseId||current.phaseId===game.roundId)&&inChain;
  const applied=(current.verification?.applied===true&&current.verification.status===status)||(live&&!['waiting_analysis','waiting_previous','review'].includes(status));
  current.verification={status,repeated,previousId:exact?.id??current.previousId,applied,duplicateKind:status==='duplicate'?(exact?'word':'syllable'):undefined};
  current.check=status==='valid'||status==='manual'?'valid':status==='review'||(!live&&['duplicate','not_noun'].includes(status))?'review':current.languageStatus==='error'?'error':'pending';
  if(live&&(status==='duplicate'||status==='not_noun'))rollback(game,current.id,status==='duplicate'?'duplicate':'not_noun',repeated,now,exact);
}
// Analyze facts separately from game consequences. Historical findings never change scores.
export function evaluateWords(game:Game,now:number){
  const words=roundWords(game),byId=new Map(words.map(w=>[w.id,w]));
  const seenByKey=new Map<string,Word>();
  for(const w of game.carriedWords??[]){
    const key=duplicateKey(w.text);
    if(!seenByKey.has(key))seenByKey.set(key,w);
  }
  const wasPlaying=game.status==='playing';
  for(const current of [...game.chain]){
    const key=duplicateKey(current.text);
    if(!current.playerId){if(!seenByKey.has(key))seenByKey.set(key,current);continue;}
    const exact=seenByKey.get(key);
    if(!exact)seenByKey.set(key,current);
    evaluateSingleWord(game,current,byId,exact,true,now);
    if(wasPlaying&&game.status!=='playing')break;
  }
  const liveIds=new Set(game.chain.map(w=>w.id));
  for(const current of words){
    if(!current.playerId||liveIds.has(current.id))continue;
    if(current.verification&&!['waiting_analysis','waiting_previous'].includes(current.verification.status)&&!(current.analysis&&!current.languageStatus))continue;
    const exact=current.verification?.duplicateKind==='word'?byId.get(current.verification.previousId??''):undefined;
    evaluateSingleWord(game,current,byId,exact,false,now);
  }
}
export function isWordSpellingPrompt(word:Word):boolean {
  return Boolean(!word.manual && !word.spellingResolved && word.analysis && isSpellingPrompt(word.analysis) && word.analysis.suggestions.some(s=>normalize(s)!==normalize(word.text)));
}
export function isWordMeaningPrompt(word:Word):boolean {
  return Boolean(!word.manual && !word.meaningResolved && !isWordSpellingPrompt(word) && word.analysis && isMeaningPrompt(word.analysis));
}
export function assertMeaningPromptWord(game:Game,wordId:string):Word {
  if(game.status!=='playing')throw new Error('ยืนยันความหมายได้ระหว่างเล่นเท่านั้น');
  if(game.startCountdown)throw new Error('กำลังนับถอยหลัง เตรียมตัวเริ่มเกม');
  if(game.challenge&&!['resolved','cancelled'].includes(game.challenge.phase))throw new Error('กำลังชาเลนจ์ รอผลก่อนยืนยันความหมาย');
  if(game.submission)throw new Error('กำลังส่งคำ กรุณารอผลก่อน');
  const word=game.chain.find(w=>w.id===wordId);
  if(!word||!word.playerId||(word.phaseId&&word.phaseId!==game.roundId))throw new Error('ไม่พบคำที่ต้องการยืนยันความหมาย');
  if(!isWordMeaningPrompt(word))throw new Error('คำนี้ไม่ได้รอยืนยันความหมาย');
  return word;
}
export function confirmWordMeaning(game:Game,wordId:string,optionIndex:number,now:number):Word {
  const word=assertMeaningPromptWord(game,wordId);
  const options=meaningOptions(word.analysis!);
  if(!Number.isInteger(optionIndex)||optionIndex<0||optionIndex>=options.length)throw new Error('ตัวเลือกความหมายไม่ถูกต้อง');
  const chosen=options[optionIndex];
  word.meaningResolved=true;
  word.chosenMeaning=chosen.meaning;
  word.analysis={
    ...word.analysis!,
    category:chosen.category,
    nounType:chosen.nounType,
    reason:chosen.meaning,
    titleContext:chosen.titleContext,
    misspelled:undefined,
    altMeanings:undefined,
  };
  game.notice=`${playerName(game,word.playerId)} ยืนยันความหมายคำ “${word.text}”: ${chosen.meaning}`;
  evaluateWords(game,now);
  return word;
}
export function validateSpellingExplanation(input:unknown):string {
  if(typeof input!=='string')throw new Error('กรุณาอธิบายเพิ่มเติมเกี่ยวกับคำนี้');
  const clean=normalize(input).replace(/[\r\n]+/g,' ').trim();
  if(!clean||clean.length>500||/[\u0000-\u001f\u007f]/.test(clean))throw new Error('คำอธิบายต้องมี 1–500 ตัวอักษร');
  return clean;
}
export function assertSpellingPromptWord(game:Game,wordId:string):Word {
  if(game.status!=='playing')throw new Error('ยืนยันคำสะกดได้ระหว่างเล่นเท่านั้น');
  if(game.startCountdown)throw new Error('กำลังนับถอยหลัง เตรียมตัวเริ่มเกม');
  if(game.challenge&&!['resolved','cancelled'].includes(game.challenge.phase))throw new Error('กำลังชาเลนจ์ รอผลก่อนยืนยันคำ');
  if(game.submission)throw new Error('กำลังส่งคำ กรุณารอผลก่อน');
  const word=game.chain.find(w=>w.id===wordId);
  if(!word||!word.playerId||(word.phaseId&&word.phaseId!==game.roundId))throw new Error('ไม่พบคำที่ต้องการยืนยัน');
  if(!isWordSpellingPrompt(word))throw new Error('คำนี้ไม่ได้รอยืนยันการสะกด');
  return word;
}
export function confirmSpellingWord(game:Game,wordId:string,suggestedInput:unknown,now:number):{word:Word;previousText:string;previousAnalysis:WordAnalysis} {
  const word=assertSpellingPromptWord(game,wordId);
  const nextText=validateWord(suggestedInput);
  if(normalize(nextText)===normalize(word.text))throw new Error('กรุณาเลือกคำที่ต้องการแก้ไข');
  if(!word.analysis!.suggestions.some(s=>normalize(s)===normalize(nextText)))throw new Error('คำที่เลือกไม่ตรงกับคำแนะนำของโมเดล');
  const previousText=word.text,previousAnalysis=word.analysis!;
  word.text=nextText;
  word.syllables=null;
  word.analysis=undefined;
  word.analysisSource=undefined;
  word.manual=false;
  word.spellingResolved=true;
  word.spellingExplanation=undefined;
  word.check='pending';
  word.languageStatus='queued';
  word.verification={status:'waiting_analysis',repeated:[],previousId:word.previousId,applied:false};
  game.aiError=null;
  game.nextCheckAt=0;
  game.notice=`${playerName(game,word.playerId)} ยืนยันคำเป็น “${nextText}”`;
  evaluateWords(game,now);
  return {word,previousText,previousAnalysis};
}
export function editUncertainWord(game:Game,wordId:string,input:unknown,now:number):Word {
  if(game.status!=='playing')throw new Error('แก้คำได้ระหว่างเล่นเท่านั้น');
  if(game.startCountdown)throw new Error('กำลังนับถอยหลัง เตรียมตัวเริ่มเกม');
  if(game.challenge&&!['resolved','cancelled'].includes(game.challenge.phase))throw new Error('กำลังชาเลนจ์ รอผลก่อนแก้คำ');
  if(game.submission)throw new Error('กำลังส่งคำ กรุณารอผลก่อน');
  const word=game.chain.find(w=>w.id===wordId);
  if(!word||!word.playerId||(word.phaseId&&word.phaseId!==game.roundId))throw new Error('ไม่พบคำที่ต้องการแก้');
  if(word.manual||(word.check!=='review'&&word.languageStatus!=='uncertain'))throw new Error('แก้ได้เฉพาะคำที่โมเดลยังไม่แน่ใจเท่านั้น');
  const nextText=validateWord(input);
  if(normalize(nextText)===normalize(word.text))throw new Error('กรุณาพิมพ์คำใหม่ที่ต่างจากเดิม');
  word.text=nextText;
  word.syllables=null;
  word.analysis=undefined;
  word.analysisSource=undefined;
  word.manual=false;
  word.check='pending';
  word.languageStatus='queued';
  word.verification={status:'waiting_analysis',repeated:[],previousId:word.previousId,applied:false};
  game.aiError=null;
  game.nextCheckAt=0;
  game.notice=`${playerName(game,word.playerId)} แก้คำเป็น “${nextText}” รอตรวจใหม่`;
  evaluateWords(game,now);
  return word;
}
export function resolveManually(game:Game,id:string,now:number,syllables?:string[]) {
  const word=game.chain.find(w=>w.id===id);if(!word||!word.playerId)throw new Error('ไม่พบคำที่ต้องการรับรอง');
  if(syllables)word.syllables=validateSyllables(word.text,syllables);
  word.manual=true;word.check='valid';
  applySegments(game,game.roundId,[],now);
}
export function appealReset(game:Game,eventId:string,now:number) {
  const event=game.events.find(e=>e.id===eventId);
  if(!event||event.appealed||game.chain.at(-1)?.id!==(event.resumeId??event.previousId))throw new Error('รับรองย้อนหลังได้ก่อนส่งคำใหม่เท่านั้น');
  const word={...event.removed[0],manual:true,check:'valid' as const};
  game.chain.push(word);event.appealed=true;game.turnIndex=(game.players.findIndex(p=>p.id===word.playerId)+1)%game.players.length;game.turnNumber++;game.deadline=game.status==='playing'?deadline(game,now):null;
  // Descendants stay reset; an appeal only restores the disputed word.
}
export function scoreboard(game:Game) {
  const playing=playingIds(game),paused=game.pausedIds??[];
  return game.players.map(p=>({id:p.id,name:p.name,score:game.competition?.totals[p.id]??0,setScore:game.competition?.setPoints[p.id]??0,roundScore:game.competition?.roundPoints[p.id]??0,active:playing.includes(p.id),paused:paused.includes(p.id),pending:game.chain.filter(w=>w.playerId===p.id&&w.check!=='valid').length}));
}
export function nextDeadlineAt(game:Game):number|null {
  const candidates:number[]=[];
  if(game.submission)candidates.push(game.submission.until);
  if(game.continuation)candidates.push(game.continuation.at);
  if(game.startCountdown)candidates.push(game.startCountdown.at);
  if(game.status==='playing'){
    if(game.challenge?.deadline!==null&&game.challenge?.deadline!==undefined)candidates.push(game.challenge.deadline);
    if(game.deadline!==null)candidates.push(game.deadline+SUBMISSION_GRACE_MS);
  }
  return candidates.length?Math.min(...candidates):null;
}
export function kickLobbyPlayer(game:Game,targetId:string):{id:string;name:string} {
  if(game.mode!=='online'||game.status!=='lobby')throw new Error('นำผู้เล่นออกได้เฉพาะในหน้าห้องรอออนไลน์เท่านั้น');
  if(targetId===game.hostId)throw new Error('ไม่สามารถนำเจ้าของห้องออกได้');
  const target=game.players.find(p=>p.id===targetId);
  if(!target)throw new Error('ไม่พบผู้เล่นนี้ในห้องรอ');
  game.players=game.players.filter(p=>p.id!==targetId);
  if(game.starterId===targetId)game.starterId=null;
  game.abandonVotes=(game.abandonVotes??[]).filter(id=>id!==targetId);
  game.notice=`${target.name} ถูกนำออกจากห้องรอ`;
  return {id:target.id,name:target.name};
}
export function resetToLobby(game:Game,notice:string|null=null){
  game.submission=null;game.startCountdown=null;game.continuation=null;game.abandonVotes=[];
  if(game.challenge&&!['resolved','cancelled'].includes(game.challenge.phase)){game.challenge.phase='cancelled';game.challenge.deadline=null;}
  game.roundId=crypto.randomUUID();game.status='lobby';game.starterId=null;game.pausedIds=[];game.deadline=null;game.lease=null;game.aiError=null;game.nextCheckAt=0;
  if(notice!==null)game.notice=notice;
}
export function voteAbandonRound(game:Game,playerId:string,vote:boolean,onlineIds:string[]):{abandoned:boolean;votes:string[];eligible:string[]} {
  if(game.mode!=='online')throw new Error('โหวตยุติรอบใช้ได้เฉพาะห้องออนไลน์เท่านั้น');
  if(game.status==='lobby'||game.status==='starting'||(game.status==='ended'&&game.competition?.setComplete))throw new Error('ยังไม่มีรอบที่กำลังเล่นให้โหวตยุติ');
  if(!game.players.some(p=>p.id===playerId))throw new Error('คุณไม่ได้อยู่ในห้องนี้');
  const validIds=new Set(game.players.map(p=>p.id));
  const current=new Set((game.abandonVotes??[]).filter(id=>validIds.has(id)));
  if(vote)current.add(playerId);else current.delete(playerId);
  const votes=[...current];
  game.abandonVotes=votes;
  const onlineSet=new Set(onlineIds.filter(id=>validIds.has(id)));
  const eligible=game.players.filter(p=>onlineSet.has(p.id)||current.has(p.id)).map(p=>p.id);
  if(eligible.length>=2&&eligible.every(id=>current.has(id))){
    resetToLobby(game,'ผู้เล่นทุกคนโหวตยุติรอบและกลับหน้าห้องรอแล้ว');
    return {abandoned:true,votes:[],eligible};
  }
  return {abandoned:false,votes,eligible};
}
export type PublicGameMeta = { onlineIds?: string[]; offlineHost?: boolean };
export function publicGame(game:Game,revision:number,youId:string,now=Date.now(),meta?:PublicGameMeta) {
  const {processed,lease,players,archiveWords,carriedWords,submission,...safe}=game;
  const isPaused=Boolean(game.pausedIds?.includes(youId));
  const reviewing=(game.status==='ended'&&!game.continuation)||(isPaused&&!game.competition?.setComplete);
  const challenge=game.challenge;
  const publicChallenge=challenge?(({votes,...rest})=>({...rest,votesCast:Object.keys(votes).length,votedIds:Object.keys(votes),youVote:votes[youId]??null, tally:['resolved','judging'].includes(challenge.phase)?{yes:Object.values(votes).filter(Boolean).length,no:Object.values(votes).filter(v=>!v).length}:null}))(challenge):null;
  const reviewPool=['playing'].includes(game.status)?game.chain.filter(w=>w.playerId&&(!w.phaseId||w.phaseId===game.roundId)&&!w.manual&&(w.check==='review'||w.languageStatus==='uncertain')):[];
  const spellingPrompts=reviewPool.filter(isWordSpellingPrompt).map(w=>({id:w.id,text:w.text,playerId:w.playerId!,playNumber:w.playNumber??0,reason:w.analysis?.reason??'',suggestions:w.analysis!.suggestions.filter(s=>normalize(s)!==normalize(w.text)),syllables:w.syllables}));
  const meaningPrompts=reviewPool.filter(isWordMeaningPrompt).map(w=>({id:w.id,text:w.text,playerId:w.playerId!,playNumber:w.playNumber??0,reason:w.analysis?.reason??'',syllables:w.syllables,options:meaningOptions(w.analysis!)}));
  const uncertainWords=reviewPool.filter(w=>!isWordSpellingPrompt(w)&&!isWordMeaningPrompt(w)).map(w=>({id:w.id,text:w.text,playerId:w.playerId!,playNumber:w.playNumber??0,reason:w.analysis?.reason??'',suggestions:w.analysis?.suggestions??[],syllables:w.syllables}));
  const pendingWords=['playing','ended'].includes(game.status)?(game.status==='ended'?roundWords(game):game.chain).filter(w=>w.playerId&&!w.manual&&w.check!=='valid').map(w=>({id:w.id,text:w.text,playerId:w.playerId!,check:w.check,languageStatus:w.languageStatus??'queued'})):[];
  const validIds=new Set(game.players.map(p=>p.id));
  const abandonVotes=(game.abandonVotes??[]).filter(id=>validIds.has(id));
  return {...safe,engineVersion:game.engineVersion??ENGINE_VERSION,abandonVotes,onlineIds:meta?.onlineIds,offlineHost:meta?.offlineHost??false,submission:submission?{playerId:submission.playerId,turn:submission.turn,remainingMs:submission.remainingMs,until:submission.until}:null,challenge:publicChallenge,reviews:reviewing?game.reviews??{}:{},chain:game.startCountdown?[]:['playing','ended'].includes(game.status)?game.chain.slice(-1):[],spellingPrompts,meaningPrompts,uncertainWords,pendingWords,wordCount:Math.max(0,game.chain.length-1),needsCheck:['playing','ended'].includes(game.status)&&(analysisCandidates(game).some(needsAnalysis)||requiresVerification(game)),reviewWords:reviewing?roundWords(game):[],events:game.events.map(({removed,...event})=>event),players:scoreboard(game),revision,youId,isHost:youId===game.hostId,serverNow:now,pending:reviewing?roundWords(game).filter(needsAnalysis).length:game.chain.filter(w=>w.check!=='valid').length};
}
export type PublicGame = ReturnType<typeof publicGame>;

export function needsAnalysis(word:Word) { return word.verification?.duplicateKind!=='word'&&((!word.analysis && !word.manual && Boolean(word.playerId)) || (!word.syllables && !word.analysis)); }
export function analysisCandidates(game:Game):Word[]{
  if(game.continuation)return [];
  const live=game.chain.filter(w=>(!w.phaseId||w.phaseId===game.roundId)&&needsAnalysis(w));
  return game.status==='ended'?[...live,...roundWords(game).filter(w=>needsAnalysis(w)&&!live.some(x=>x.id===w.id))]:live;
}
export function requiresVerification(game:Game){return !game.continuation&&(game.status==='ended'?roundWords(game):game.chain).some(w=>w.playerId&&w.analysis&&!w.verification);}
export function roundWords(game:Game):Word[] {
  return [...new Map([...(game.carriedWords??[]),...(game.archiveWords??[]),...game.chain,...game.events.flatMap(e=>e.removed)].map(w=>[w.id,w])).values()];
}
export function resolveRemainingPausedWinner(game:Game):string|null {
  const c=game.competition,paused=game.pausedIds??[];
  if(!c||c.setComplete||!paused.length)return null;
  const playing=playingIds(game);
  if(playing.length>1)return null;
  for(const pid of [...paused]){
    if(c.setComplete)break;
    eliminate(game,pid);
  }
  game.pausedIds=[];
  return c.setComplete?c.winnerId:null;
}
export function finishRound(game:Game,loserId:string,reason:RoundResult['reason'],now:number) {
  if(game.status!=='playing'||!activeIds(game).includes(loserId))return;
  if(game.challenge&&!['resolved','cancelled'].includes(game.challenge.phase)){game.challenge.phase='cancelled';game.challenge.deadline=null;}
  if(!game.competition)prepareCompetition(game);
  game.pausedIds=(game.pausedIds??[]).filter(id=>id!==loserId);
  eliminate(game,loserId);
  resolveRemainingPausedWinner(game);
  game.submission=null;game.result={loserId,reason,at:now};game.status='ended';game.deadline=null;game.startCountdown=null;game.turnNumber++;
  game.continuation=null;
  if(!game.competition!.setComplete){
    const rejected=reason==='challenge'&&game.challenge?.result?.connected===false?game.challenge.wordId:null;
    const anchor=[...game.chain].reverse().find(w=>w.id!==rejected&&(w.manual||!w.playerId||w.check==='valid'));
    if(anchor){const starter=nextActiveIndex(game,game.players.findIndex(p=>p.id===loserId));game.continuation={at:now+5000,starterId:game.players[starter].id,anchorId:anchor.id,word:anchor.text,loserId};}
  }
}
export function advanceContinuation(game:Game,now=Date.now()):boolean{
  const next=game.continuation;
  if(game.status!=='ended'||!next||now<next.at||game.competition?.setComplete)return false;
  const index=game.chain.findIndex(w=>w.id===next.anchorId);if(index<0)return false;
  const previous=roundWords(game);for(const word of previous)word.phaseId??=game.roundId;
  const removed=game.chain.splice(index+1);
  const rejected=game.challenge?.result?.connected===false?game.challenge.wordId:null;
  game.releasedWords=[...(game.releasedWords??[]),...removed.filter(w=>w.id!==rejected).map(w=>({text:w.text,playerName:playerName(game,w.playerId)}))];
  game.archiveWords=previous;game.roundId=crypto.randomUUID();
  game.turnIndex=game.players.findIndex(p=>p.id===next.starterId);
  game.turnNumber++;game.deadline=deadline(game,next.at);game.status='playing';
  game.result=null;game.continuation=null;game.challenge=null;game.lease=null;game.aiError=null;game.nextCheckAt=0;
  game.notice=`${game.players[game.turnIndex].name} เริ่มต่อจาก “${game.chain.at(-1)!.text}”`;
  return true;
}
export function applyAnalyses(game:Game,roundId:string,results:{id:string;analysis:WordAnalysis}[],now:number) {
  if(roundId!==game.roundId)return;
  const live=results.map(r=>({word:roundWords(game).find(w=>w.id===r.id),analysis:r.analysis})).filter(r=>r.word);
  // Validate all results before any mutation. Removed words remain available for post-round review.
  const valid=live.map(r=>({word:r.word!,analysis:validateAnalysis(r.word!.text,r.analysis)}));
  for(const {word,analysis} of valid){word.analysis=analysis;word.syllables=analysis.syllables;if(!word.manual)word.check='pending';}
  // Still calculate historical verdicts, but evaluateWords gates all consequences on live play.
  applySegments(game,roundId,[],now);
  for(const word of game.chain)if(word.playerId&&!word.manual&&!word.analysis)word.check='pending';
}
