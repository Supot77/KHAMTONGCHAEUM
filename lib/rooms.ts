import type {DictionaryStore} from './dictionary.ts';
import {removeRoomPlayer} from './leave-room.ts';
import { RoomUnavailableError, ONLINE_MS, HOST_OFFLINE_MS } from './room-lifecycle.ts';
import { advanceChallenge,openChallenge,debate,readyToVote,castVote } from './challenge.ts';
import { validateAnalysis } from './word-analysis.ts';
import type { WordAnalysis } from './word-analysis.ts';
import { createGame, finishRound, findChainDuplicate, pickRandomStarter, reserveSubmission, releaseSubmission, expireSubmission, startRound, submitWord, skipTurn, advanceTimeout, advanceContinuation, advanceStartCountdown, publicGame, validateName, validateWord, applyAnalyses, needsAnalysis, analysisCandidates, requiresVerification, roundWords, rollback, editUncertainWord, assertSpellingPromptWord, confirmSpellingWord, assertMeaningPromptWord, confirmWordMeaning, isWordMeaningPrompt, validateSpellingExplanation, evaluateWords, resolveManually, appealReset, kickLobbyPlayer, resetToLobby, voteAbandonRound, nextDeadlineAt, SUBMISSION_GRACE_MS } from './game.ts';
import type { PublicGameMeta } from './game.ts';
import { playerName } from './player-name.ts';
import { activeIds, playingIds, nextActiveIndex } from './competition.ts';
import type { Game } from './game.ts';
import { AiError } from './gemini.ts';
import type { LanguageProvider } from './gemini.ts';
import { analyzeLocally } from './local-analyzer.ts';
import { BKTree, checkSpellingLocally } from './spell-checker.ts';

export interface RoomStore extends DictionaryStore {
  read(code:string):Promise<{game:Game;revision:number}|null>;
  readSyncMeta?(code:string,tokenHash:string,now:number):Promise<{revision:number;playerId:string;hostId:string;hostLastSeen:number|null;otherOnline:boolean;nextDeadlineAt:number|null}|null>;
  insert(game:Game):Promise<boolean>;
  remove(code:string,revision:number):Promise<boolean>;
  write(code:string,revision:number,game:Game):Promise<boolean>;
  touch(code:string,now:number):Promise<boolean>;
  touchPresence?(code:string,playerId:string,tokenHash:string,now:number):Promise<void>;
  readPresence?(code:string):Promise<Record<string,number>>;
  removePresence?(code:string,playerId:string):Promise<void>;
  checkCreateLimit?(ipHash:string,now:number):Promise<{allowed:boolean;retryAfterSec:number}>;
  pruneExpired(now:number):Promise<number>;
  pruneLimits?(now:number):Promise<number>;
  analyses(model:string,words:string[]):Promise<Record<string,WordAnalysis>>;
  nounWords?():Promise<string[]>;
  randomNoun():Promise<{text:string;analysis:WordAnalysis}|null>;
  saveAnalyses(model:string,entries:Record<string,WordAnalysis>,source?:'model'|'players',metadata?:Record<string,string>):Promise<void>;
  claimAnalyses(words:string[],leaseId:string,until:number,now:number):Promise<string[]>;
  releaseAnalyses(words:string[],leaseId:string):Promise<void>;
  cached(model:string,words:string[]):Promise<Record<string,string[]>>;
  cache(model:string,entries:Record<string,string[]>):Promise<void>;
}
export class RateLimitError extends Error {
  readonly retryAfter:number;
  constructor(message:string,retryAfter=1){super(message);this.retryAfter=retryAfter;}
}
export type CommandOptions={ipHash?:string|null;ifNoneMatch?:string|null;enforceRateLimit?:boolean};
export type SyncResult={notModified:true;etag:string}|{notModified:false;etag:string;game:ReturnType<typeof publicGame>|{left:true}|{closed:true}};
export function buildEtag(revision:number,playerId:string):string{
  return `"rev-${revision}-${playerId.slice(0,8)}"`;
}
const ACTION_WINDOW_MS=1000;
const ACTION_MAX_PER_WINDOW=12;
const actionBuckets=new Map<string,number[]>();
let lastOpportunisticPrune=0;
function checkSeatRateLimit(hash:string,now:number){
  if(actionBuckets.size>500){
    for(const [key,stamps] of actionBuckets){
      if(!stamps.length||now-stamps[stamps.length-1]>=ACTION_WINDOW_MS)actionBuckets.delete(key);
    }
  }
  const recent=(actionBuckets.get(hash)??[]).filter(t=>now-t<ACTION_WINDOW_MS);
  if(recent.length>=ACTION_MAX_PER_WINDOW)throw new RateLimitError('ส่งคำสั่งเร็วเกินไป กรุณารอสักครู่',1);
  recent.push(now);
  actionBuckets.set(hash,recent);
}
export type Command={action:string;code?:string;token?:string;commandId?:string;name?:unknown;names?:unknown;mode?:unknown;seconds?:unknown;setsPerRound?:unknown;randomStarter?:unknown;countdown?:unknown;text?:unknown;turn?:unknown;wordId?:unknown;eventId?:unknown;manual?:unknown;syllables?:unknown;analysis?:unknown;proposalId?:unknown;actorId?:unknown;targetId?:unknown;vote?:unknown;reason?:unknown;finish?:unknown;connected?:unknown;challengeId?:unknown;useModel?:unknown;suggestedWord?:unknown;explanation?:unknown;optionIndex?:unknown;asPersonName?:unknown;keepOriginalAsAlt?:unknown};
export async function tokenHash(token:unknown):Promise<string> {
  if(typeof token!=='string'||token.length<32||token.length>160)throw new Error('เซสชันไม่ถูกต้อง กรุณาเข้าห้องอีกครั้ง');
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}
export class RoomService {
  readonly store:RoomStore;readonly provider:LanguageProvider;readonly clock:()=>number;
  private vocabCache:{at:number;tree:BKTree}|null=null;
  constructor(store:RoomStore,provider:LanguageProvider,clock=()=>Date.now()){this.store=store;this.provider=provider;this.clock=clock;}
  private async spellCheck(word:string):Promise<WordAnalysis|null>{
    if(!this.store.nounWords)return null;
    const now=this.clock();
    if(!this.vocabCache||now-this.vocabCache.at>60000){
      const words=await this.store.nounWords();
      this.vocabCache={at:now,tree:new BKTree(words)};
    }
    return checkSpellingLocally(word,this.vocabCache.tree);
  }
  async mutate<T>(code:string,fn:(game:Game)=>T):Promise<{value:T;game:Game;revision:number}> {
    for(let attempt=0;attempt<10;attempt++){
      const row=await this.store.read(code);if(!row)throw new RoomUnavailableError();
      const value=fn(row.game);
      if(await this.store.write(code,row.revision,row.game))return {value,game:row.game,revision:row.revision+1};
    }
    throw new Error('ห้องกำลังอัปเดต กรุณาลองอีกครั้ง');
  }
  private computePresenceMeta(game:Game,presence:Record<string,number>,now:number):{meta:PublicGameMeta;handoverTargetId:string|null}{
    if(game.mode!=='online'||!Object.keys(presence).length)return {meta:{},handoverTargetId:null};
    const onlineIds=game.players.filter(p=>{const seen=presence[p.id];return seen!==undefined&&now-seen<ONLINE_MS;}).map(p=>p.id);
    const hostSeen=presence[game.hostId];
    const hostOffline=hostSeen!==undefined&&now-hostSeen>=HOST_OFFLINE_MS;
    const handoverTarget=hostOffline?game.players.find(p=>p.id!==game.hostId&&onlineIds.includes(p.id)):undefined;
    return {meta:{onlineIds,offlineHost:hostOffline},handoverTargetId:handoverTarget?.id??null};
  }
  async commandWithMeta(command:Command,options:CommandOptions={}):Promise<SyncResult> {
    const hash=await tokenHash(command.token);const now=this.clock();
    if((command.action==='read'||command.action==='heartbeat')&&options.ifNoneMatch&&this.store.readSyncMeta){
      const code=String(command.code??'').toUpperCase();
      if(/^[A-Z2-9]{6}$/.test(code)){
        const meta=await this.store.readSyncMeta(code,hash,now);
        if(meta){
          const etag=buildEtag(meta.revision,meta.playerId);
          const deadlineDue=meta.nextDeadlineAt!==null&&now>=meta.nextDeadlineAt;
          if(command.action==='heartbeat'){
            if(!await this.store.touch(code,now))throw new RoomUnavailableError();
            await this.store.touchPresence?.(code,meta.playerId,hash,now);
          }
          if(!deadlineDue&&options.ifNoneMatch===etag){
            const callerIsOnlineNonHost=command.action==='heartbeat'&&meta.playerId!==meta.hostId;
            const handoverNeeded=Boolean(meta.hostId&&meta.hostLastSeen!==null&&now-meta.hostLastSeen>=HOST_OFFLINE_MS&&(meta.otherOnline||callerIsOnlineNonHost));
            if(!handoverNeeded)return {notModified:true,etag};
          }
        }
      }
    }
    const result=await this.command(command,options);
    if('youId' in result&&typeof result.revision==='number'){
      return {notModified:false,etag:buildEtag(result.revision,result.youId),game:result};
    }
    return {notModified:false,etag:'',game:result as {left:true}|{closed:true}};
  }
  async command(command:Command,options:CommandOptions={}) {
    const hash=await tokenHash(command.token);const now=this.clock();
    if(!['create','join','leave','close','kick','abandon','read','heartbeat','submit','pass','start','retry','end','reject','accept','editWord','confirmSpelling','explainSpelling','confirmMeaning','explainMeaning','appeal','lobby','review','confirmReview','challenge','debate','readyVote','vote','pickStarter','starterMode','turnSeconds','pauseReview','resumeReview'].includes(command.action))throw new Error('คำสั่งไม่ถูกต้อง');
    if(options.enforceRateLimit&&command.action!=='read'&&command.action!=='heartbeat')checkSeatRateLimit(hash,now);
    if(command.action==='create') {
      if(options.ipHash&&this.store.checkCreateLimit){
        const limit=await this.store.checkCreateLimit(options.ipHash,now);
        if(!limit.allowed)throw new RateLimitError('สร้างห้องถี่เกินไป กรุณารอสักครู่แล้วลองใหม่',limit.retryAfterSec);
      }
      if(now-lastOpportunisticPrune>=5*60*1000){
        lastOpportunisticPrune=now;
        try{await this.store.pruneExpired(now);}catch{/* opportunistic sweep never blocks room creation */}
      }
      const names=command.mode==='shared'&&Array.isArray(command.names)?command.names:[command.name];
      if(names.some(n=>typeof n!=='string'))throw new Error('กรุณาใส่ชื่อผู้เล่น');
      for(let i=0;i<8;i++){
        const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';const bytes=crypto.getRandomValues(new Uint8Array(6));const code=Array.from(bytes,b=>alphabet[b%alphabet.length]).join('');
        const game=createGame(code,command.mode==='shared'?'shared':'online',names as string[],hash,typeof command.seconds==='number'?command.seconds:30,now,command.setsPerRound===undefined?5:command.setsPerRound,command.randomStarter===undefined?false:command.randomStarter);
        if(await this.store.insert(game))return publicGame(game,0,game.hostId,now,game.mode==='online'?{onlineIds:[game.hostId],offlineHost:false}:undefined);
      }
      throw new Error('สร้างรหัสห้องไม่ได้ กรุณาลองอีกครั้ง');
    }
    const code=String(command.code??'').toUpperCase();if(!/^[A-Z2-9]{6}$/.test(code))throw new Error('รหัสห้องต้องมี 6 ตัว');
    if(command.action==='leave'){
      if(typeof command.commandId!=='string'||command.commandId.length<8||command.commandId.length>80)throw new Error('ไม่พบรหัสคำสั่ง กรุณาลองอีกครั้ง');
      return this.leaveCommand(code,hash);
    }
    if(command.action==='close'){
      if(typeof command.commandId!=='string'||command.commandId.length<8||command.commandId.length>80)throw new Error('ไม่พบรหัสคำสั่ง กรุณาลองอีกครั้ง');
      return this.closeCommand(code,hash);
    }
    if(command.action==='read'||command.action==='heartbeat'){
      let row=await this.store.read(code);if(!row)throw new RoomUnavailableError();
      const player=row.game.players.find(p=>p.tokenHash===hash);if(!player)throw new RoomUnavailableError('คุณออกจากห้องนี้แล้ว กรุณาเข้าห้องอีกครั้ง');
      if(command.action==='heartbeat'){
        if(!await this.store.touch(code,now))throw new RoomUnavailableError();
        await this.store.touchPresence?.(code,player.id,hash,now);
      }
      const presence=this.store.readPresence?await this.store.readPresence(code):{};
      const {meta,handoverTargetId}=this.computePresenceMeta(row.game,presence,now);
      const deadlineDue=nextDeadlineAt(row.game)!==null&&now>=nextDeadlineAt(row.game)!;
      if(deadlineDue||handoverTargetId){
        const updated=await this.mutate(code,g=>{
          advanceContinuation(g,now);
          advanceStartCountdown(g,now);
          advanceChallenge(g,now);
          advanceTimeout(g,now);
          if(handoverTargetId&&g.mode==='online'&&g.hostId===row!.game.hostId&&g.players.some(p=>p.id===handoverTargetId)){
            const nextHost=g.players.find(p=>p.id===handoverTargetId)!;
            g.hostId=nextHost.id;
            g.notice=`โอนสิทธิ์เจ้าของห้องให้ ${nextHost.name} อัตโนมัติ (เจ้าของห้องเดิมออฟไลน์)`;
          }
        });
        row={game:updated.game,revision:updated.revision};
      }
      const finalMeta=handoverTargetId?this.computePresenceMeta(row.game,presence,now).meta:meta;
      return publicGame(row.game,row.revision,player.id,now,finalMeta);
    }
    if(typeof command.commandId!=='string'||command.commandId.length<8||command.commandId.length>80)throw new Error('ไม่พบรหัสคำสั่ง กรุณาลองอีกครั้ง');
    if(command.action==='confirmReview')return this.confirmReview(code,hash,command);
    if(command.action==='confirmSpelling')return this.confirmSpellingCommand(code,hash,command);
    if(command.action==='explainSpelling'||command.action==='explainMeaning')return this.explainSpellingCommand(code,hash,command);
    if(command.action==='confirmMeaning')return this.confirmMeaningCommand(code,hash,command);
    if(command.action==='submit')return this.submitCommand(code,hash,command);
    // Cache hits are independent of model readiness, cooldown and in-flight jobs.
    let opening:{text:string;analysis:WordAnalysis}|null=null;
    let openingRoundId:string|undefined;
    if(command.action==='start'&&command.manual!==true){
      const row=await this.store.read(code);if(!row)throw new RoomUnavailableError();
      if(row.game.players.find(p=>p.tokenHash===hash)?.id!==row.game.hostId)throw new Error('คำสั่งนี้สำหรับเจ้าของห้องเท่านั้น');
      if(row.game.continuation)throw new Error('กำลังนับถอยหลัง เล่นต่ออัตโนมัติได้เลย');
      openingRoundId=row.game.roundId;
      opening=await this.store.randomNoun();if(!opening)throw new Error('ฐานคำยังไม่มีคำนามที่ใช้ได้ เลือกให้ผู้เล่นตั้งคำแรกหรือเพิ่มคำนามในฐานก่อน');
    }
    const presenceForAbandon=command.action==='abandon'&&this.store.readPresence?await this.store.readPresence(code):{};
    let kickedPlayerId:string|null=null;
    const updated=await this.mutate(code,game=>{
      expireSubmission(game,now);
      if(game.submission&&['pass','challenge','accept','reject','editWord','confirmSpelling','explainSpelling','confirmMeaning','explainMeaning','appeal','pauseReview'].includes(command.action))throw new Error('กำลังส่งคำ กรุณารอผลก่อน');
      let player=game.players.find(p=>p.tokenHash===hash);
      if(command.action==='join'){
        if(player)return player.id;
        if(game.mode!=='online'||game.status!=='lobby'||(game.competition&&!game.competition.setComplete))throw new Error('ห้องเริ่มเล่นแล้ว หรือไม่เปิดให้เข้าร่วม');
        if(game.players.length>=8)throw new Error('ห้องเต็มแล้ว (8 คน)');
        const name=validateName(command.name);if(game.players.some(p=>p.name===name))throw new Error('มีผู้เล่นใช้ชื่อนี้แล้ว');
        player={id:crypto.randomUUID(),name,tokenHash:hash};game.players.push(player);game.processed.push(command.commandId!);return player.id;
      }
      if(!player)throw new Error('คุณไม่ได้อยู่ในห้องนี้');
      if(game.processed.includes(command.commandId!))return player.id;
      if(game.continuation&&['start','lobby','review','confirmReview'].includes(command.action))throw new Error('กำลังนับถอยหลัง เล่นต่ออัตโนมัติได้เลย');
      advanceContinuation(game,now);
      advanceStartCountdown(game,now);
      if(['start','lobby'].includes(command.action)&&Object.values(game.reviews??{}).some(r=>r.status==='confirming'&&(r.leaseUntil??0)>now))throw new Error('กำลังบันทึกฐานคำ กรุณารอสักครู่');
      advanceChallenge(game,now);
      const host=player.id===game.hostId;
      const actor=game.mode==='shared'&&host&&typeof command.actorId==='string'?command.actorId:player.id;
      if(['debate','readyVote','vote'].includes(command.action)&&(!game.challenge||game.challenge.id!==command.challengeId))throw new Error('ชาเลนจ์เปลี่ยนแล้ว กรุณารอข้อมูลล่าสุด');
      if(command.action==='challenge'){if(game.deadline!==null&&now>=game.deadline)throw new Error('หมดเวลาแล้ว กรุณารอผลเซ็ต');openChallenge(game,actor,String(command.wordId),Number(command.turn),command.reason,now);}
      if(command.action==='debate')debate(game,actor,command.text,command.finish===true,now);
      if(command.action==='readyVote')readyToVote(game,actor,host);
      if(command.action==='vote')castVote(game,actor,command.connected,now);
      if(['start','retry','end','reject','accept','appeal','lobby','confirmReview','pickStarter','starterMode','turnSeconds','pauseReview','resumeReview','kick'].includes(command.action)&&!host)throw new Error('คำสั่งนี้สำหรับเจ้าของห้องเท่านั้น');
      if(command.action==='kick'){
        const target=kickLobbyPlayer(game,String(command.targetId??''));
        kickedPlayerId=target.id;
      }
      if(command.action==='abandon'){
        const onlineIds=Object.keys(presenceForAbandon).length
          ?game.players.filter(p=>presenceForAbandon[p.id]!==undefined&&now-presenceForAbandon[p.id]<ONLINE_MS).map(p=>p.id)
          :game.players.map(p=>p.id);
        voteAbandonRound(game,player.id,command.vote!==false,onlineIds);
      }
      if(command.action==='turnSeconds'){
        if(game.status!=='lobby')throw new Error('เปลี่ยนเวลาต่อตาได้ในหน้าห้องรอเท่านั้น');
        const secs=Number(command.seconds);
        if(!Number.isInteger(secs)||![0,15,30,45,60].includes(secs))throw new Error('เวลาต้องเป็น 15, 30, 45, 60 วินาที หรือปิดเวลา');
        game.turnSeconds=secs;
      }
      if(command.action==='starterMode'){
        if(game.status!=='lobby')throw new Error('เปลี่ยนการสุ่มคนเริ่มได้ในหน้าห้องรอเท่านั้น');
        if(typeof command.randomStarter!=='boolean')throw new Error('การตั้งค่าผู้เล่นเริ่มต้นไม่ถูกต้อง');
        game.randomStarter=command.randomStarter;
        if(!game.randomStarter)game.starterId=null;
      }
      if(command.action==='pickStarter'){
        if(game.status!=='lobby')throw new Error('สุ่มผู้เล่นเริ่มต้นได้ในหน้าห้องรอเท่านั้น');
        const eligible=game.competition?.setComplete?game.players.map(p=>p.id):activeIds(game);
        if(eligible.length<2)throw new Error('ต้องมีผู้เล่นที่พร้อมอย่างน้อย 2 คนจึงจะสุ่มได้');
        game.randomStarter=true;
        game.starterId=pickRandomStarter(game,game.starterId);
      }
      if(['reject','accept'].includes(command.action)){const word=game.chain.find(w=>w.id===command.wordId);if((word?.phaseId&&word.phaseId!==game.roundId)||(word?.playerId&&game.competition&&!game.competition.activeIds.includes(word.playerId)))throw new Error('คำจากช่วงก่อนหน้าให้ตรวจทานตอนจบเซ็ต');}
      if(command.action==='pass')skipTurn(game,player.id,now,Number(command.turn));
      if(command.action==='start'){
        if(openingRoundId&&game.roundId!==openingRoundId)throw new Error('การเริ่มเกมถูกยกเลิกหรือห้องเปลี่ยนแล้ว');
        if(game.status!=='lobby'&&game.status!=='ended')throw new Error('เกมเริ่มแล้ว');
        if(game.players.length<2)throw new Error('รอผู้เล่นอย่างน้อย 2 คน');
        if(typeof command.randomStarter==='boolean'){game.randomStarter=command.randomStarter;if(!game.randomStarter)game.starterId=null;}
        game.manual=command.manual===true;
        const withCountdown=command.countdown===true;
        if(game.manual){const text=validateWord(command.text);startRound(game,{text,syllables:[text.replace(/[^\p{L}\p{M}\p{N}]/gu,'')]},now,undefined,withCountdown);game.chain[0].manual=true;game.chain[0].syllables=null;}
        else {startRound(game,{text:opening!.text,syllables:opening!.analysis.syllables},now,undefined,withCountdown);game.chain[0].analysis=opening!.analysis;game.chain[0].analysisSource='database';}
      }
      if(command.action==='retry'){game.aiError=null;game.nextCheckAt=0;for(const w of roundWords(game))if(w.check==='error')w.check='pending';}
      if(command.action==='end'){game.submission=null;game.startCountdown=null;if(game.status!=='playing')throw new Error('ยังไม่ได้เริ่มเล่น');if(game.challenge&&!['resolved','cancelled'].includes(game.challenge.phase)){game.challenge.phase='cancelled';game.challenge.deadline=null;}game.status='ended';game.deadline=null;}
      if(command.action==='pauseReview'){
        if(game.status!=='playing')throw new Error('พักตรวจคำได้ระหว่างเล่นเท่านั้น');
        if(game.startCountdown)throw new Error('กำลังนับถอยหลัง รอเริ่มก่อนพักตรวจคำ');
        if(game.challenge&&!['resolved','cancelled'].includes(game.challenge.phase))throw new Error('กำลังชาเลนจ์ รอผลก่อนพักตรวจคำ');
        if(game.mode==='shared'){
          game.submission=null;game.startCountdown=null;game.result=null;game.continuation=null;game.status='ended';game.deadline=null;
          game.notice='เจ้าของห้องพักเวลาชั่วคราวเพื่อตรวจคำ';
        }else{
          if((game.pausedIds??[]).includes(player.id))throw new Error('คุณกำลังพักตรวจคำอยู่แล้ว');
          if(!playingIds(game).includes(player.id))throw new Error('คุณตกรอบในเซ็ตนี้แล้ว รอตรวจคำหลังจบเซ็ต');
          const otherPlaying=playingIds(game).filter(id=>id!==player.id);
          if(otherPlaying.length<=1){
            finishRound(game,player.id,'pause',now);
            if(otherPlaying[0])game.notice=`${player.name} พักตรวจคำ — เหลือ ${playerName(game,otherPlaying[0])} คนเดียว ชนะเซ็ตนี้ทันที`;
          }else{
            game.pausedIds=[...(game.pausedIds??[]),player.id];
            if(game.players[game.turnIndex]?.id===player.id){
              game.turnIndex=nextActiveIndex(game,game.turnIndex);
              game.turnNumber++;
              game.deadline=game.turnSeconds?now+game.turnSeconds*1000:null;
              game.notice=`${player.name} พักตรวจคำ — ข้ามตาให้ ${game.players[game.turnIndex].name} เล่นต่อบนคำล่าสุด`;
            }else{
              game.notice=`${player.name} พักตรวจคำชั่วคราว — คนที่เหลือเล่นต่อตามปกติ`;
            }
          }
        }
      }
      if(command.action==='resumeReview'){
        if(game.mode==='shared'){
          if(game.status!=='ended'||game.continuation||game.competition?.setComplete||game.result)throw new Error('กลับมาเล่นต่อจากจุดพักไม่ได้');
          game.status='playing';
          game.deadline=game.turnSeconds?now+game.turnSeconds*1000:null;
          game.notice=`กลับมาเล่นต่อตาของ ${game.players[game.turnIndex]?.name??''}`.trim();
        }else{
          if(!(game.pausedIds??[]).includes(player.id))throw new Error('ไม่ได้อยู่ในสถานะพักตรวจคำ');
          if(game.competition?.setComplete||!['playing','ended'].includes(game.status)||(game.status==='ended'&&!game.continuation))throw new Error('เซ็ตนี้จบแล้ว ไม่สามารถกลับเข้าเซ็ตเดิมได้');
          game.pausedIds=(game.pausedIds??[]).filter(id=>id!==player.id);
          game.notice=`${player.name} ตรวจคำเสร็จและกลับเข้าเกมแล้ว`;
        }
      }
      if(command.action==='lobby'){resetToLobby(game);}
      if(command.action==='editWord'){
        const target=game.chain.find(w=>w.id===command.wordId);
        if(!target)throw new Error('ไม่พบคำที่ต้องการแก้');
        if(!host&&target.playerId!==player.id)throw new Error('แก้ได้เฉพาะคำของคุณหรือให้เจ้าของห้องแก้');
        editUncertainWord(game,String(command.wordId),command.text,now);
      }
      if(command.action==='reject'){if(game.status!=='playing')throw new Error('รอบนี้จบแล้ว');if(!game.chain.some(w=>w.id===command.wordId&&w.playerId))throw new Error('ไม่พบคำที่ต้องการยกเลิก');rollback(game,String(command.wordId),'human',[],now);}
      if(command.action==='accept'){if(game.status!=='playing')throw new Error('รอบนี้จบแล้ว');resolveManually(game,String(command.wordId),now,Array.isArray(command.syllables)?command.syllables as string[]:undefined);}
      if(command.action==='appeal'){if(game.status!=='playing')throw new Error('รอบนี้จบแล้ว ให้ตรวจทานฐานคำแทน');appealReset(game,String(command.eventId),now);}
      if(command.action==='review'){
        const canReview=game.status==='ended'||(Boolean(game.pausedIds?.includes(player.id))&&!game.competition?.setComplete);
        if(!canReview)throw new Error('ตรวจทานคำได้หลังจบรอบหรือขณะพักตรวจคำเท่านั้น');
        const word=roundWords(game).find(w=>w.id===command.wordId);if(!word)throw new Error('ไม่พบคำนี้ในรอบ');
        const analysis=validateAnalysis(word.text,command.analysis);
        if(game.reviews?.[word.id]?.status==='confirming'&&(game.reviews[word.id].leaseUntil??0)>now)throw new Error('กำลังบันทึกคำนี้ กรุณารอสักครู่');
        game.reviews??={};game.reviews[word.id]={id:crypto.randomUUID(),wordId:word.id,playerId:player.id,analysis,status:'draft'};
      }
      game.processed=[...game.processed,command.commandId!].slice(-300);return player.id;
    });
    if(!await this.store.touch(code,now))throw new RoomUnavailableError();
    if(command.action==='join')await this.store.touchPresence?.(code,updated.value,hash,now);
    if(kickedPlayerId)await this.store.removePresence?.(code,kickedPlayerId);
    if(updated.game.mode==='online'&&updated.game.players.some(p=>p.id===updated.value))await this.store.touchPresence?.(code,updated.value,hash,now);
    const presence=this.store.readPresence?await this.store.readPresence(code):{};
    const {meta}=this.computePresenceMeta(updated.game,presence,now);
    return publicGame(updated.game,updated.revision,updated.value,now,meta);
  }
  async leaveCommand(code:string,hash:string):Promise<{left:true}>{
    for(let attempt=0;attempt<10;attempt++){
      const row=await this.store.read(code);if(!row)return {left:true};
      const player=row.game.players.find(p=>p.tokenHash===hash);if(!player)return {left:true};
      // Shared-device names all belong to this one controller session.
      if(row.game.mode==='shared'||row.game.players.length===1){
        if(await this.store.remove(code,row.revision))return {left:true};
      }else{
        removeRoomPlayer(row.game,player.id,this.clock());
        if(await this.store.write(code,row.revision,row.game)){await this.store.removePresence?.(code,player.id);await this.store.touch(code,this.clock());return {left:true};}
      }
    }
    throw new Error('ห้องกำลังอัปเดต กรุณาลองออกจากห้องอีกครั้ง');
  }
  async closeCommand(code:string,hash:string):Promise<{closed:true}>{
    for(let attempt=0;attempt<10;attempt++){
      const row=await this.store.read(code);if(!row)return {closed:true};
      const player=row.game.players.find(p=>p.tokenHash===hash);
      if(!player||player.id!==row.game.hostId)throw new Error('คำสั่งนี้สำหรับเจ้าของห้องเท่านั้น');
      if(await this.store.remove(code,row.revision))return {closed:true};
    }
    throw new Error('ห้องกำลังอัปเดต กรุณาลองปิดห้องอีกครั้ง');
  }
  async confirmSpellingCommand(code:string,hash:string,command:Command){
    const now=this.clock(),wordId=String(command.wordId??''),suggestedWord=validateWord(command.suggestedWord);
    const row=await this.store.read(code);if(!row)throw new RoomUnavailableError();
    const player=row.game.players.find(p=>p.tokenHash===hash);if(!player)throw new Error('คุณไม่ได้อยู่ในห้องนี้');
    if(row.game.processed.includes(command.commandId!))return publicGame(row.game,row.revision,player.id,now);
    const word=assertSpellingPromptWord(row.game,wordId);
    const ownerAllowed=row.game.mode==='shared'?player.id===row.game.hostId:word.playerId===player.id;
    if(!ownerAllowed)throw new Error('ยืนยันคำสะกดได้เฉพาะเจ้าของคำในรอบนี้เท่านั้น');
    if(suggestedWord.normalize('NFC').trim()===word.text.normalize('NFC').trim()||!word.analysis!.suggestions.some(s=>s.normalize('NFC').trim()===suggestedWord.normalize('NFC').trim())){
      throw new Error('คำที่เลือกไม่ตรงกับคำแนะนำของโมเดล');
    }
    const originalText=word.text,originalAnalysis=word.analysis!;
    const roundId=row.game.roundId;
    const existingMap=row.game.manual?{}:await this.store.analyses(this.provider.model,[suggestedWord,originalText]);
    let confirmedAnalysis:WordAnalysis|undefined=existingMap[suggestedWord];
    let analysisSource:'database'|'model'='database';
    if(confirmedAnalysis?.misspelled){const {misspelled:_,...clean}=confirmedAnalysis;confirmedAnalysis=clean;}
    if(!confirmedAnalysis&&!row.game.manual&&this.provider.configured){
      try{
        const fresh=await this.provider.analyze([suggestedWord]);
        if(fresh[suggestedWord]){
          const {misspelled:_,...clean}=fresh[suggestedWord];
          confirmedAnalysis=clean;
          analysisSource='model';
          await this.store.saveAnalyses(this.provider.model,{[suggestedWord]:clean});
        }
      }catch{/* Fallback to background /api/check if AI is temporarily busy. */}
    }
    const expectedCorrectionReason=`แก้รูปสะกดเป็น “${suggestedWord}”`;
    const cachedOrig=existingMap[originalText];
    if(!(cachedOrig?.category==='other'&&cachedOrig.reason===expectedCorrectionReason&&cachedOrig.suggestions[0]===suggestedWord)){
      const typoRecord=validateAnalysis(originalText,{syllables:originalAnalysis.syllables,category:'other',nounType:'none',reason:expectedCorrectionReason,suggestions:[suggestedWord],titleContext:''});
      await this.store.saveAnalyses(this.provider.model,{[originalText]:typoRecord},'players',{action:'spelling-confirmation',roomCode:code,playerId:player.id,originalWord:originalText,correctedWord:suggestedWord});
    }
    if(!await this.store.touch(code,this.clock()))throw new RoomUnavailableError();
    const updated=await this.mutate(code,game=>{
      const p=game.players.find(x=>x.tokenHash===hash);if(!p)throw new Error('คุณไม่ได้อยู่ในห้องนี้');
      if(game.processed.includes(command.commandId!))return p.id;
      if(game.roundId!==roundId)throw new Error('รอบเกมเปลี่ยนแล้ว กรุณาตรวจข้อมูลล่าสุด');
      const target=assertSpellingPromptWord(game,wordId);
      const allowed=game.mode==='shared'?p.id===game.hostId:target.playerId===p.id;
      if(!allowed)throw new Error('ยืนยันคำสะกดได้เฉพาะเจ้าของคำในรอบนี้เท่านั้น');
      const {word:confirmed}=confirmSpellingWord(game,wordId,suggestedWord,this.clock());
      if(confirmedAnalysis&&!game.manual){
        confirmed.analysisSource=analysisSource;
        applyAnalyses(game,game.roundId,[{id:confirmed.id,analysis:confirmedAnalysis}],this.clock());
      }
      game.processed=[...game.processed,command.commandId!].slice(-300);
      return p.id;
    });
    return publicGame(updated.game,updated.revision,updated.value,this.clock());
  }
  async confirmMeaningCommand(code:string,hash:string,command:Command){
    const now=this.clock(),wordId=String(command.wordId??''),optionIndex=Number(command.optionIndex);
    const updated=await this.mutate(code,game=>{
      const p=game.players.find(x=>x.tokenHash===hash);if(!p)throw new Error('คุณไม่ได้อยู่ในห้องนี้');
      if(game.processed.includes(command.commandId!))return p.id;
      const target=assertMeaningPromptWord(game,wordId);
      const allowed=game.mode==='shared'?p.id===game.hostId:target.playerId===p.id;
      if(!allowed)throw new Error('ยืนยันความหมายได้เฉพาะเจ้าของคำในรอบนี้เท่านั้น');
      confirmWordMeaning(game,wordId,optionIndex,now);
      game.processed=[...game.processed,command.commandId!].slice(-300);
      return p.id;
    });
    if(!await this.store.touch(code,now))throw new RoomUnavailableError();
    const presence=this.store.readPresence?await this.store.readPresence(code):{};
    const {meta}=this.computePresenceMeta(updated.game,presence,now);
    return publicGame(updated.game,updated.revision,updated.value,now,meta);
  }
  async explainSpellingCommand(code:string,hash:string,command:Command){
    const now=this.clock(),wordId=String(command.wordId??''),explanation=validateSpellingExplanation(command.explanation);
    const asPersonName=command.asPersonName===true;
    const keepOriginalAsAlt=command.keepOriginalAsAlt===true;
    const isMeaningMode=command.action==='explainMeaning';
    const row=await this.store.read(code);if(!row)throw new RoomUnavailableError();
    const player=row.game.players.find(p=>p.tokenHash===hash);if(!player)throw new Error('คุณไม่ได้อยู่ในห้องนี้');
    if(row.game.processed.includes(command.commandId!))return publicGame(row.game,row.revision,player.id,now);
    const word=isMeaningMode?assertMeaningPromptWord(row.game,wordId):assertSpellingPromptWord(row.game,wordId);
    const ownerAllowed=row.game.mode==='shared'?player.id===row.game.hostId:word.playerId===player.id;
    if(!ownerAllowed)throw new Error('อธิบายคำได้เฉพาะเจ้าของคำในรอบนี้เท่านั้น');
    const roundId=row.game.roundId,wordText=word.text,originalAnalysis=word.analysis!;
    let revisedAnalysis:WordAnalysis|undefined;
    if(this.provider.configured&&!row.game.manual){
      const existingAlts=originalAnalysis.altMeanings??[];
      const canKeepOrig=keepOriginalAsAlt&&originalAnalysis.category!=='uncertain'&&!isMeaningMode;
      const proposalAlts=[
        ...(isMeaningMode?existingAlts:[]),
        ...(canKeepOrig?[{category:originalAnalysis.category,nounType:originalAnalysis.nounType,meaning:originalAnalysis.reason.slice(0,300),...(originalAnalysis.titleContext?{titleContext:originalAnalysis.titleContext}:{})}]:[]),
      ].slice(0,2);
      const proposal:WordAnalysis={
        syllables:originalAnalysis.syllables,
        category:'noun',
        nounType:asPersonName?'person':'common',
        reason:explanation,
        suggestions:[],
        titleContext:'',
        ...(proposalAlts.length?{altMeanings:proposalAlts}:{}),
      };
      const reqNote=isMeaningMode
        ?`เจ้าของคำเสนอความหมายเพิ่มเติมสำหรับ “${wordText}”${asPersonName?' (เป็นชื่อคน/ชื่อเล่น)':''}: ${explanation} หากเป็นไปได้ให้เก็บทั้งความหมายเดิมและเพิ่มความหมายใหม่ใน altMeanings`
        :`เจ้าของคำยืนยันว่าสะกดคำนี้ถูกต้องและไม่ใช่คำอื่น${asPersonName?' โดยระบุว่าเป็นชื่อคน/ชื่อเล่น':''} พร้อมอธิบายว่า: ${explanation}${canKeepOrig?' (ให้พิจารณาเก็บความหมายเดิมไว้ใน altMeanings คู่กับความหมายใหม่เพื่อให้เกมถามผู้เล่นได้ในอนาคต)':''} กรุณาตรวจสอบคำ “${wordText}” อีกครั้งว่าเป็นคำนามหรือชื่อคน/ชื่อเฉพาะที่ใช้ได้หรือไม่`;
      const review=await this.provider.reviewAnalysis({
        word:wordText,
        original:originalAnalysis,
        proposal,
        request:reqNote,
      });
      const validated=validateAnalysis(wordText,review.analysis);
      const {misspelled:_,...clean}=validated;
      revisedAnalysis=clean;
      if(clean.category!=='uncertain'||clean.altMeanings?.length){
        await this.store.saveAnalyses(this.provider.model,{[wordText]:clean},'model',{action:isMeaningMode?'meaning-explanation':'spelling-explanation',roomCode:code,playerId:player.id});
      }
    }
    if(!await this.store.touch(code,this.clock()))throw new RoomUnavailableError();
    const updated=await this.mutate(code,game=>{
      const p=game.players.find(x=>x.tokenHash===hash);if(!p)throw new Error('คุณไม่ได้อยู่ในห้องนี้');
      if(game.processed.includes(command.commandId!))return p.id;
      if(game.roundId!==roundId)throw new Error('รอบเกมเปลี่ยนแล้ว กรุณาตรวจข้อมูลล่าสุด');
      const target=isMeaningMode?assertMeaningPromptWord(game,wordId):assertSpellingPromptWord(game,wordId);
      const allowed=game.mode==='shared'?p.id===game.hostId:target.playerId===p.id;
      if(!allowed)throw new Error('อธิบายคำได้เฉพาะเจ้าของคำในรอบนี้เท่านั้น');
      target.spellingResolved=true;
      if(isMeaningMode)target.meaningResolved=true;
      target.spellingExplanation=explanation;
      if(revisedAnalysis){
        target.analysisSource='model';
        const liveChoice=isMeaningMode&&revisedAnalysis.category!=='noun'&&revisedAnalysis.altMeanings?.find(m=>m.category==='noun')
          ?{...revisedAnalysis,category:'noun' as const,nounType:revisedAnalysis.altMeanings.find(m=>m.category==='noun')!.nounType,reason:revisedAnalysis.altMeanings.find(m=>m.category==='noun')!.meaning,altMeanings:undefined}
          :revisedAnalysis;
        applyAnalyses(game,game.roundId,[{id:target.id,analysis:liveChoice}],this.clock());
        if(liveChoice.category==='noun'&&game.status==='playing'){
          game.notice=`${playerName(game,target.playerId)} อธิบายคำ “${wordText}” แล้ว — โมเดลรับรองคำ${liveChoice.nounType==='person'?' (ชื่อคน)':''}`;
        }else if(liveChoice.category==='uncertain'){
          game.notice=`${playerName(game,target.playerId)} อธิบายคำ “${wordText}” แล้ว — รอตรวจทานเพิ่มเติม`;
        }
      }else{
        target.analysis={...originalAnalysis,category:'uncertain',nounType:'none',misspelled:undefined,reason:`คำอธิบายจากผู้เล่น: ${explanation}`};
        evaluateWords(game,this.clock());
        game.notice=`${playerName(game,target.playerId)} อธิบายคำ “${wordText}” แล้ว`;
      }
      game.processed=[...game.processed,command.commandId!].slice(-300);
      return p.id;
    });
    return publicGame(updated.game,updated.revision,updated.value,this.clock());
  }
  async submitCommand(code:string,hash:string,command:Command){
    const id=command.commandId!,text=validateWord(command.text),turn=Number(command.turn),receivedAt=this.clock();
    let fastDuplicate=false;
    const claimed=await this.mutate(code,game=>{
      const player=game.players.find(p=>p.tokenHash===hash);if(!player)throw new Error('คุณไม่ได้อยู่ในห้องนี้');
      if(game.processed.includes(id))return player.id;
      expireSubmission(game,receivedAt);
      if(!game.submission&&findChainDuplicate(game,text)){
        submitWord(game,player.id,text,receivedAt,turn,SUBMISSION_GRACE_MS);
        game.processed=[...game.processed,id].slice(-300);
        fastDuplicate=true;
        return player.id;
      }
      reserveSubmission(game,player.id,text,turn,id,receivedAt);
      return player.id;
    });
    if(fastDuplicate||claimed.game.processed.includes(id)){
      if(fastDuplicate&&!await this.store.touch(code,this.clock()))throw new RoomUnavailableError();
      return publicGame(claimed.game,claimed.revision,claimed.value,this.clock());
    }
    const reservationUntil=claimed.game.submission!.until;
    try{
      let cached=claimed.game.manual?undefined:(await this.store.analyses(this.provider.model,[text]))[text];
      if(!cached&&!claimed.game.manual){
        const local=await analyzeLocally(text,ws=>this.store.analyses(this.provider.model,ws));
        if(local){
          await this.store.saveAnalyses('local-rules-v1',{[text]:local},'model',{source:'local-rules'});
          cached=local;
        }else{
          const typo=await this.spellCheck(text);
          if(typo)cached=typo;
        }
      }
      if(!await this.store.touch(code,this.clock()))throw new RoomUnavailableError();
      const saved=await this.mutate(code,game=>{
        const player=game.players.find(p=>p.tokenHash===hash);if(!player)throw new Error('คุณไม่ได้อยู่ในห้องนี้');
        if(game.processed.includes(id))return player.id;
        const completedAt=this.clock();expireSubmission(game,completedAt);
        const pending=game.submission;
        if(!pending||pending.id!==id||pending.actorId!==player.id||pending.turn!==turn||pending.roundId!==game.roundId||pending.text!==text||pending.until!==reservationUntil)throw new Error('คำขอส่งหมดอายุหรือตาเปลี่ยนแล้ว กรุณาตรวจสถานะล่าสุด');
        game.submission=null;
        const word=submitWord(game,player.id,text,completedAt,turn);
        if(cached&&!game.manual){word.analysisSource='database';applyAnalyses(game,game.roundId,[{id:word.id,analysis:cached}],completedAt);}
        game.processed=[...game.processed,id].slice(-300);return player.id;
      });
      return publicGame(saved.game,saved.revision,saved.value,this.clock());
    }catch(error){
      // Release only our reservation. A lost connection may already have committed it.
      try{await this.mutate(code,game=>{if(game.submission?.until===reservationUntil&&game.submission.roundId===claimed.game.roundId)releaseSubmission(game,id,this.clock());});}catch{/* The bounded lease recovers if the database is unavailable. */}
      throw error;
    }
  }
  async hydrateCached(code:string,hash:string){
    const row=await this.store.read(code);if(!row)throw new RoomUnavailableError();
    if(!row.game.players.some(p=>p.tokenHash===hash))throw new Error('คุณไม่ได้อยู่ในห้องนี้');
    if(row.game.manual||!['playing','ended'].includes(row.game.status))return;
    const words=analysisCandidates(row.game).slice(0,100);
    const verify=requiresVerification(row.game);
    if(!words.length&&!verify)return;
    const entries=await this.store.analyses(this.provider.model,[...new Set(words.map(w=>w.text))]);
    const hits=words.filter(w=>Object.hasOwn(entries,w.text));if(!hits.length&&!verify)return;
    await this.mutate(code,game=>{
      if(game.roundId!==row.game.roundId)return;
      const current=roundWords(game);
      const usable=hits.filter(w=>current.some(x=>x.id===w.id&&!x.analysis&&!x.manual));
      for(const hit of usable)current.find(w=>w.id===hit.id)!.analysisSource='database';
      applyAnalyses(game,game.roundId,usable.map(w=>({id:w.id,analysis:entries[w.text]})),this.clock());
    });
  }
  async review(code:string,token:string,wordId:string,proposalId:string){
    const hash=await tokenHash(token),requestId=crypto.randomUUID();let claimed=false;
    const state=await this.mutate(code,game=>{
      claimed=false;
      const player=game.players.find(p=>p.tokenHash===hash);if(!player)throw new Error('คุณไม่ได้อยู่ในห้องนี้');
      if(game.status!=='ended'||game.continuation){
        if(!(game.pausedIds?.includes(player.id)&&!game.competition?.setComplete))throw new Error('ขอตรวจใหม่ได้หลังจบเซ็ตหรือพักตรวจคำเท่านั้น');
      }
      const proposal=game.reviews?.[wordId];if(!proposal||proposal.id!==proposalId)throw new Error('ข้อเสนอเปลี่ยนแล้ว กรุณาส่งใหม่');
      if(proposal.status==='answered'||proposal.status==='approved'||proposal.status==='confirming'||(proposal.status==='checking'&&(proposal.leaseUntil??0)>this.clock()))return player.id;
      if(!this.provider.configured)throw new Error('ยังไม่ได้ตั้งค่า Gemini API Key');
      proposal.status='checking';proposal.model=this.provider.model;proposal.requestId=requestId;proposal.leaseUntil=this.clock()+65000;proposal.error=undefined;claimed=true;return player.id;
    });
    if(!claimed)return publicGame(state.game,state.revision,state.value,this.clock());
    const proposal=state.game.reviews![wordId],word=roundWords(state.game).find(w=>w.id===wordId)!;
    try{
      const response=await this.provider.reviewAnalysis({word:word.text,original:word.analysis??null,proposal:proposal.analysis});
      const analysis=validateAnalysis(word.text,response.analysis);
      if(!['agree','revise','uncertain'].includes(response.verdict)||!response.reason?.trim()||response.reason.length>500)throw new Error('รูปแบบคำตอบตรวจทานไม่ถูกต้อง');
      const updated=await this.mutate(code,game=>{const r=game.reviews?.[wordId];if(game.roundId!==state.game.roundId||r?.id!==proposalId||r.requestId!==requestId)return;r.status='answered';r.response={...response,analysis};r.error=undefined;});
      return publicGame(updated.game,updated.revision,state.value,this.clock());
    }catch(error){
      const updated=await this.mutate(code,game=>{const r=game.reviews?.[wordId];if(game.roundId!==state.game.roundId||r?.id!==proposalId||r.requestId!==requestId)return;r.status='error';r.error=error instanceof Error?error.message:'ตรวจทานไม่สำเร็จ กรุณาลองใหม่';});
      return publicGame(updated.game,updated.revision,state.value,this.clock());
    }
  }
  async confirmReview(code:string,hash:string,command:Command){
    const wordId=String(command.wordId),proposalId=String(command.proposalId),useModel=command.useModel!==false;
    const state=await this.mutate(code,game=>{
      const player=game.players.find(p=>p.tokenHash===hash);if(player?.id!==game.hostId)throw new Error('คำสั่งนี้สำหรับเจ้าของห้องเท่านั้น');
      if(game.status!=='ended'||game.continuation){
        if(!(game.pausedIds?.includes(player.id)&&!game.competition?.setComplete))throw new Error('ยืนยันข้อมูลคำได้หลังจบเซ็ตหรือพักตรวจคำเท่านั้น');
      }
      const r=game.reviews?.[wordId];if(!r||r.id!==proposalId)throw new Error('ข้อเสนอเปลี่ยนแล้ว กรุณาตรวจทานอีกครั้ง');
      if(r.approvedId===r.id)return player.id;
      if(r.status==='confirming'&&(r.leaseUntil??0)>this.clock())throw new Error('กำลังบันทึก กรุณารอสักครู่');
      if(r.status==='confirming')r.status='answered';
      if(r.status!=='answered'||!r.response)throw new Error('รอคำตอบจากโมเดลก่อนยืนยันฐานคำ');
      const word=roundWords(game).find(w=>w.id===wordId)!;
      if(useModel&&r.response.verdict==='uncertain')throw new Error('โมเดลยังไม่แน่ใจ ให้ตรวจข้อเสนอของผู้เล่นก่อนยืนยัน');
      const analysis=validateAnalysis(word.text,useModel?r.response.analysis:r.analysis);
      if(analysis.category==='uncertain')throw new Error('เลือกประเภทคำให้ชัดเจนก่อนบันทึก');
      r.approvedAnalysis=analysis;r.status='confirming';r.leaseUntil=this.clock()+90000;return player.id;
    });
    const r=state.game.reviews![wordId];if(r.approvedId===r.id)return publicGame(state.game,state.revision,state.value,this.clock());
    const word=roundWords(state.game).find(w=>w.id===wordId)!;
    try{
      await this.store.saveAnalyses(r.model??this.provider.model,{[word.text]:r.approvedAnalysis!},'players',{roomCode:code,playerId:state.value,proposalId});
      const updated=await this.mutate(code,game=>{const current=game.reviews?.[wordId];if(current?.id===proposalId){current.status='approved';current.approvedId=proposalId;}});
      await this.store.touch(code,this.clock());return publicGame(updated.game,updated.revision,state.value,this.clock());
    }catch(error){await this.mutate(code,game=>{const current=game.reviews?.[wordId];if(current?.id===proposalId&&current.status==='confirming')current.status='answered';});throw error;}
  }
  async check(code:string,token:string) {
    const hash=await tokenHash(token);const now=this.clock();
    let job:{id:string;roundId:string;seed:boolean;words:{id:string;text:string}[]}|undefined;
    // No read-only busy request writes to the database. Claim only after finding actual work.
    await this.hydrateCached(code,hash);
    const existing=await this.store.read(code);if(!existing)throw new RoomUnavailableError();
    if(!existing.game.players.some(p=>p.tokenHash===hash))throw new Error('คุณไม่ได้อยู่ในห้องนี้');
    const ready=(g:Game)=>(g.status==='starting'||this.provider.configured)&&g.nextCheckAt<=now&&(!g.lease||g.lease.until<=now)&&(!g.manual&&(g.status==='starting'||(['playing','ended'].includes(g.status)&&analysisCandidates(g).some(needsAnalysis))));
    if(!ready(existing.game))return {checked:false};
    await this.mutate(code,game=>{
      job=undefined;if(!ready(game))return;
      const id=crypto.randomUUID();game.lease={id,roundId:game.roundId,until:now+65000};
      job={id,roundId:game.roundId,seed:game.status==='starting',words:analysisCandidates(game).slice(0,6).map(w=>({id:w.id,text:w.text}))};
    });
    if(!job)return {checked:false};const claimed=job;
    try {
      if(claimed.seed){
        const seed=await this.store.randomNoun();if(!seed)throw new Error('ฐานคำยังไม่มีคำนามที่ใช้ได้');
        await this.mutate(code,game=>{if(game.roundId!==claimed.roundId||game.lease?.id!==claimed.id||game.status!=='starting')return;startRound(game,{text:seed.text,syllables:seed.analysis.syllables},this.clock());game.chain[0].analysis=seed.analysis;game.chain[0].analysisSource='database';});
      } else {
        const words=[...new Set(claimed.words.map(w=>w.text))];
        const entries=await this.store.analyses(this.provider.model,words);
        // Apply every hit before making any slow external request.
        await this.mutate(code,game=>{
          if(game.roundId!==claimed.roundId||game.lease?.id!==claimed.id)return;
          applyAnalyses(game,claimed.roundId,claimed.words.filter(w=>Object.hasOwn(entries,w.text)).map(w=>({id:w.id,analysis:entries[w.text]})),this.clock());
        });
        const missing=words.filter(w=>!Object.hasOwn(entries,w));
        const owned=await this.store.claimAnalyses(missing,claimed.id,this.clock()+65000,this.clock());
        try{
          // Re-read after claiming: another room may have completed between lookup and claim.
          Object.assign(entries,await this.store.analyses(this.provider.model,owned));
          const afterDb=owned.filter(w=>!Object.hasOwn(entries,w));
          const localHits:Record<string,WordAnalysis>={};
          const spellingHits:Record<string,WordAnalysis>={};
          for(const w of afterDb){
            const local=await analyzeLocally(w,ws=>this.store.analyses(this.provider.model,ws));
            if(local)localHits[w]=local;
            else{
              const typo=await this.spellCheck(w);
              if(typo)spellingHits[w]=typo;
            }
          }
          if(Object.keys(localHits).length){
            await this.store.saveAnalyses('local-rules-v1',localHits,'model',{source:'local-rules'});
            Object.assign(entries,localHits);
          }
          if(Object.keys(spellingHits).length){
            Object.assign(entries,spellingHits);
          }
          const freshWords=owned.filter(w=>!Object.hasOwn(entries,w));
          if(freshWords.length){
            await this.mutate(code,game=>{if(game.roundId===claimed.roundId&&game.lease?.id===claimed.id)for(const w of analysisCandidates(game))if(freshWords.includes(w.text))w.languageStatus='analyzing';});
            const fresh=await this.provider.analyze(freshWords);await this.store.saveAnalyses(this.provider.model,fresh);
          }
          // The database may now hold a human correction; never apply a stale model draft over it.
          Object.assign(entries,await this.store.analyses(this.provider.model,words));
          await this.mutate(code,game=>{
            if(game.roundId!==claimed.roundId||game.lease?.id!==claimed.id)return;
            for(const word of roundWords(game))if(claimed.words.some(w=>w.id===word.id)&&!word.analysis)word.analysisSource=freshWords.includes(word.text)?'model':'database';
            applyAnalyses(game,claimed.roundId,claimed.words.filter(w=>Object.hasOwn(entries,w.text)).map(w=>({id:w.id,analysis:entries[w.text]})),this.clock());
            const unresolved=words.filter(w=>!Object.hasOwn(entries,w));
            game.lease=null;
            game.aiError=unresolved.length?`รับผลคำที่ผ่านแล้ว ยังรอตรวจอีก ${unresolved.length} คำ จะลองใหม่เฉพาะคำที่ยังไม่มีผล`:null;
            game.nextCheckAt=this.clock()+(unresolved.length?15000:4000);
            for(const word of roundWords(game))if(claimed.words.some(w=>w.id===word.id)&&!word.analysis&&!word.manual){word.check='error';word.languageStatus='error';}
          });
        }finally{await this.store.releaseAnalyses(owned,claimed.id);}

      }
      return {checked:true};
    }catch(error){
      const message=error instanceof Error?error.message:'ตรวจคำไม่ได้ชั่วคราว';
      await this.mutate(code,game=>{
        if(game.roundId!==claimed.roundId||game.lease?.id!==claimed.id)return;
        game.lease=null;game.aiError=message;game.nextCheckAt=this.clock()+(error instanceof AiError?error.retryAfter:30000);
        for(const word of roundWords(game))if(claimed.words.some(w=>w.id===word.id)&&!word.manual&&!word.analysis){word.check='error';word.languageStatus='error';}
      });
      return {checked:false,error:message};
    }
  }
}
