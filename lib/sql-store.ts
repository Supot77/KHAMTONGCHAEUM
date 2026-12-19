import {createDictionaryStore} from './dictionary.ts';
import { ROOM_IDLE_MS,ROOM_ACTIVITY_SQL,DELETE_EXPIRED_ROOMS_SQL,DELETE_EXPIRED_LIMITS_SQL,DELETE_ORPHAN_PRESENCE_SQL,DELETE_ORPHAN_META_SQL,CREATE_LIMIT_MAX,CREATE_LIMIT_WINDOW_MS,ONLINE_MS } from './room-lifecycle.ts';
import { ANALYSIS_POLICY,validateAnalysis } from './word-analysis.ts';
import { nextDeadlineAt } from './game.ts';
import type { Game } from './game.ts';
import type { RoomStore } from './rooms.ts';
export type SqlRow=Record<string,unknown>;
export type SqlExecute=(query:string,parameters:unknown[])=>Promise<SqlRow[]>;
export type SqlTransaction=<T>(work:(execute:SqlExecute)=>Promise<T>)=>Promise<T>;
const CACHE_VERSION='written-thai-v1';
let warnedMissingHelperTable=false;
function isMissingTable(error:unknown):boolean{
  const msg=error instanceof Error?error.message:String(error);
  const code=error&&typeof error==='object'&&'code' in error?String((error as {code?:unknown}).code??''):'';
  return code==='42P01'||/no such table|does not exist/i.test(msg);
}
function warnMissingHelperOnce(){
  if(warnedMissingHelperTable)return;
  warnedMissingHelperTable=true;
  console.warn('Optional sync/presence table is not migrated yet; falling back safely. Run npm run db:setup.');
}
export function createSqlStore(execute:SqlExecute,clock=()=>Date.now(),transaction?:SqlTransaction,dialect:'sqlite'|'postgres'='sqlite'):RoomStore {
  async function optionalExec<T>(work:()=>Promise<T>,fallback:T):Promise<T>{
    try{return await work();}
    catch(error){if(isMissingTable(error)){warnMissingHelperOnce();return fallback;}throw error;}
  }
  async function upsertMeta(code:string,revision:number,game:Game){
    const deadline=nextDeadlineAt(game);
    const hostId=game.mode==='online'?game.hostId:'';
    await optionalExec(
      ()=>execute('INSERT INTO room_meta (code,revision,next_deadline_at,host_id) VALUES (?,?,?,?) ON CONFLICT(code) DO UPDATE SET revision=excluded.revision,next_deadline_at=excluded.next_deadline_at,host_id=excluded.host_id',[code,revision,deadline,hostId]),
      []
    );
  }
  return {
    ...createDictionaryStore(execute,clock,transaction,dialect),
    async nounWords(){
      const category=dialect==='postgres'?"(analysis::jsonb ->> 'category')":"json_extract(analysis,'$.category')";
      const rows=await execute(`SELECT word FROM word_dictionary WHERE ${category} = 'noun'`,[]);
      return rows.map(r=>String(r.word));
    },
    async randomNoun(){
      const category=dialect==='postgres'?"(analysis::jsonb ->> 'category')":"json_extract(analysis,'$.category')";
      const [row]=await execute(`SELECT word,analysis FROM word_dictionary WHERE ${category} = 'noun' ORDER BY RANDOM() LIMIT 1`,[]);
      return row?{text:String(row.word),analysis:validateAnalysis(String(row.word),JSON.parse(String(row.analysis)))}:null;
    },
    async read(code){const [row]=await execute(`SELECT data, revision FROM rooms WHERE code = ? AND ${ROOM_ACTIVITY_SQL} > ?`,[code,clock()-ROOM_IDLE_MS]);return row?{game:JSON.parse(String(row.data)) as Game,revision:Number(row.revision)}:null;},
    async readSyncMeta(code,tokenHash,now){
      return optionalExec(async()=>{
        const [row]=await execute(
          `SELECT r.revision, m.next_deadline_at, m.host_id, p.player_id,
                  (SELECT hp.last_seen FROM room_presence hp WHERE hp.code = r.code AND hp.player_id = m.host_id) AS host_last_seen,
                  CASE WHEN m.host_id <> '' AND EXISTS(SELECT 1 FROM room_presence op WHERE op.code = r.code AND op.player_id <> m.host_id AND op.last_seen > ?) THEN 1 ELSE 0 END AS other_online
           FROM rooms r
           JOIN room_meta m ON m.code = r.code AND m.revision = r.revision
           JOIN room_presence p ON p.code = r.code AND p.token_hash = ?
           WHERE r.code = ? AND ${ROOM_ACTIVITY_SQL} > ?`,
          [now-ONLINE_MS,tokenHash,code,now-ROOM_IDLE_MS]
        );
        if(!row)return null;
        return {
          revision:Number(row.revision),
          playerId:String(row.player_id),
          hostId:String(row.host_id??''),
          hostLastSeen:row.host_last_seen===null||row.host_last_seen===undefined?null:Number(row.host_last_seen),
          otherOnline:Boolean(row.other_online),
          nextDeadlineAt:row.next_deadline_at===null||row.next_deadline_at===undefined?null:Number(row.next_deadline_at),
        };
      },null);
    },
    async insert(game){
      const now=clock();
      const rows=await execute('INSERT INTO rooms (code,data,revision,updated_at,last_active_at) VALUES (?,?,0,?,?) ON CONFLICT (code) DO NOTHING RETURNING code',[game.code,JSON.stringify(game),now,now]);
      if(rows.length!==1)return false;
      await upsertMeta(game.code,0,game);
      const host=game.players.find(p=>p.id===game.hostId);
      if(host?.tokenHash){
        await optionalExec(
          ()=>execute('INSERT INTO room_presence (code,player_id,token_hash,last_seen) VALUES (?,?,?,?) ON CONFLICT(code,player_id) DO UPDATE SET token_hash=excluded.token_hash,last_seen=excluded.last_seen',[game.code,host.id,host.tokenHash,now]),
          []
        );
      }
      return true;
    },
    async write(code,revision,game){
      const rows=await execute(`UPDATE rooms SET data = ?, revision = revision + 1, updated_at = ? WHERE code = ? AND revision = ? AND ${ROOM_ACTIVITY_SQL} > ? RETURNING code`,[JSON.stringify(game),clock(),code,revision,clock()-ROOM_IDLE_MS]);
      if(rows.length!==1)return false;
      await upsertMeta(code,revision+1,game);
      return true;
    },
    async remove(code,revision){
      const rows=await execute('DELETE FROM rooms WHERE code = ? AND revision = ? RETURNING code',[code,revision]);
      if(rows.length!==1)return false;
      await optionalExec(async()=>{
        await execute('DELETE FROM room_presence WHERE code = ?',[code]);
        await execute('DELETE FROM room_meta WHERE code = ?',[code]);
      },undefined);
      return true;
    },
    async touch(code,now){const rows=await execute(`UPDATE rooms SET last_active_at = ? WHERE code = ? AND ${ROOM_ACTIVITY_SQL} > ? RETURNING code`,[now,code,now-ROOM_IDLE_MS]);return rows.length===1;},
    async touchPresence(code,playerId,tokenHash,now){
      await optionalExec(
        ()=>execute('INSERT INTO room_presence (code,player_id,token_hash,last_seen) VALUES (?,?,?,?) ON CONFLICT(code,player_id) DO UPDATE SET token_hash=excluded.token_hash,last_seen=excluded.last_seen',[code,playerId,tokenHash,now]),
        []
      );
    },
    async readPresence(code){
      return optionalExec(async()=>{
        const rows=await execute('SELECT player_id, last_seen FROM room_presence WHERE code = ?',[code]);
        return Object.fromEntries(rows.map(r=>[String(r.player_id),Number(r.last_seen)]));
      },{});
    },
    async removePresence(code,playerId){
      await optionalExec(
        ()=>execute('DELETE FROM room_presence WHERE code = ? AND player_id = ?',[code,playerId]),
        []
      );
    },
    async checkCreateLimit(ipHash,now){
      return optionalExec(async()=>{
        const resetAt=now+CREATE_LIMIT_WINDOW_MS;
        const rows=await execute(
          `INSERT INTO creation_limits (key,count,reset_at) VALUES (?,1,?)
           ON CONFLICT(key) DO UPDATE SET
             count = CASE WHEN creation_limits.reset_at <= ? THEN 1 ELSE creation_limits.count + 1 END,
             reset_at = CASE WHEN creation_limits.reset_at <= ? THEN excluded.reset_at ELSE creation_limits.reset_at END
           WHERE creation_limits.reset_at <= ? OR creation_limits.count < ?
           RETURNING count, reset_at`,
          [ipHash,resetAt,now,now,now,CREATE_LIMIT_MAX]
        );
        if(rows.length===1)return {allowed:true,retryAfterSec:0};
        const [existing]=await execute('SELECT reset_at FROM creation_limits WHERE key = ?',[ipHash]);
        const retryMs=existing?Math.max(1000,Number(existing.reset_at)-now):CREATE_LIMIT_WINDOW_MS;
        return {allowed:false,retryAfterSec:Math.ceil(retryMs/1000)};
      },{allowed:true,retryAfterSec:0});
    },
    async pruneExpired(now){
      const cutoff=now-ROOM_IDLE_MS;
      const deleted=await execute(DELETE_EXPIRED_ROOMS_SQL,[cutoff,cutoff]);
      await optionalExec(async()=>{
        await execute(DELETE_ORPHAN_PRESENCE_SQL,[]);
        await execute(DELETE_ORPHAN_META_SQL,[]);
        await execute(DELETE_EXPIRED_LIMITS_SQL,[now]);
      },undefined);
      return deleted.length;
    },
    async pruneLimits(now){
      return optionalExec(async()=>(await execute(DELETE_EXPIRED_LIMITS_SQL,[now])).length,0);
    },
    async analyses(_model,words){
      if(!words.length)return {};
      const rows=await execute(`SELECT word,analysis FROM word_dictionary WHERE word IN (${words.map(()=>'?').join(',')})`,words);
      // Rolling deployments can still add words through the previous app version.
      const missing=words.filter(word=>!rows.some(row=>row.word===word));
      if(missing.length)rows.push(...await execute(`SELECT word,analysis FROM (SELECT word,analysis,ROW_NUMBER() OVER(PARTITION BY word ORDER BY CASE WHEN source='players' THEN 0 ELSE 1 END,updated_at DESC,model,policy) AS rank FROM word_analysis_cache WHERE word IN (${missing.map(()=>'?').join(',')})) AS legacy WHERE rank=1`,missing));
      return Object.fromEntries(rows.map(r=>[String(r.word),validateAnalysis(String(r.word),JSON.parse(String(r.analysis)))]));
    },
    async saveAnalyses(model,entries,source='model',metadata={}){
      const items=Object.entries(entries).map(([word,a])=>[word,validateAnalysis(word,a)] as const);if(!items.length)return;
      const at=clock();
      const save=async(exec:SqlExecute)=>{
        const changed=await exec(`INSERT INTO word_dictionary (word,analysis,source,model,policy,updated_at) VALUES ${items.map(()=>'(?,?,?,?,?,?)').join(',')} ON CONFLICT(word) DO UPDATE SET analysis=excluded.analysis,source=excluded.source,model=excluded.model,policy=excluded.policy,updated_at=excluded.updated_at WHERE word_dictionary.source != 'players' OR excluded.source = 'players' RETURNING word,analysis,source,model,policy,updated_at`,items.flatMap(([word,analysis])=>[word,JSON.stringify(analysis),source,model,ANALYSIS_POLICY,at]));
        for(const row of changed)await exec('INSERT INTO word_analysis_history(id,word,analysis,source,model,policy,updated_at,metadata) VALUES(?,?,?,?,?,?,?,?)',[crypto.randomUUID(),row.word,row.analysis,row.source,row.model,row.policy,row.updated_at,JSON.stringify(metadata)]);
      };
      if(transaction)await transaction(save);else await save(execute);
    },
    async claimAnalyses(words,leaseId,until,now){
      const claimed:string[]=[];
      for(const word of words){const rows=await execute('INSERT INTO word_analysis_jobs(word,lease_id,lease_until) VALUES(?,?,?) ON CONFLICT(word) DO UPDATE SET lease_id=excluded.lease_id,lease_until=excluded.lease_until WHERE word_analysis_jobs.lease_until <= ? RETURNING word',[word,leaseId,until,now]);if(rows.length)claimed.push(word);}
      return claimed;
    },
    async releaseAnalyses(words,leaseId){if(words.length)await execute(`DELETE FROM word_analysis_jobs WHERE lease_id=? AND word IN (${words.map(()=>'?').join(',')}) RETURNING word`,[leaseId,...words]);},
    async cached(model,words){if(!words.length)return {};const rows=await execute(`SELECT word,syllables FROM syllable_cache WHERE model = ? AND word IN (${words.map(()=>'?').join(',')})`,[`${CACHE_VERSION}:${model}`,...words]);return Object.fromEntries(rows.map(r=>[String(r.word),JSON.parse(String(r.syllables)) as string[]]));},
    async cache(model,entries){const items=Object.entries(entries);if(!items.length)return;await execute(`INSERT INTO syllable_cache (model,word,syllables) VALUES ${items.map(()=>'(?,?,?)').join(',')} ON CONFLICT (model,word) DO UPDATE SET syllables = excluded.syllables`,items.flatMap(([word,syllables])=>[`${CACHE_VERSION}:${model}`,word,JSON.stringify(syllables)]));}
  };
}
export function postgresPlaceholders(query:string){let index=0;return query.replace(/\?/g,()=>`$${++index}`);}
