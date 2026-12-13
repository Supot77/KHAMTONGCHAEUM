'use client';
import { useCallback,useEffect,useRef,useState } from 'react';
import { PRESENCE_INTERVAL_MS,RoomUnavailableError } from '@/lib/room-lifecycle';
import type { PublicGame } from '@/lib/game';

type Session={code:string;token:string};
type ProviderStatus={configured:boolean;model:string};
const STORAGE='khamtongchaeum-session-v1';
async function request<T=PublicGame>(path:string,body?:unknown):Promise<T>{
  const action=body&&typeof body==='object'?String((body as {action?:unknown}).action??''):'';
  const longTimeout=['/api/check','/api/review'].includes(path)||(path==='/api/room'&&['confirmSpelling','explainSpelling'].includes(action));
  const response=await fetch(path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(longTimeout?55000:15000)}:{cache:'no-store'});
  const data=await response.json() as T & {error?:string;code?:string};if(data.code==='ROOM_UNAVAILABLE')throw new RoomUnavailableError();if(!response.ok)throw new Error(data.error??'เชื่อมต่อไม่ได้ กรุณาลองใหม่');return data;
}
export function useRoom(autoCheck=true){
  const [session,setSession]=useState<Session|null>(null),[game,setGame]=useState<PublicGame|null>(null);
  const [provider,setProvider]=useState<ProviderStatus|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[connectionError,setConnectionError]=useState('');
  const current=useRef<Session|null>(null),checking=useRef(false),reading=useRef(false),mounted=useRef(true),lastCheck=useRef(0),lastPresence=useRef(0),leaving=useRef(false);
  const resetSession=useCallback((message='')=>{current.current=null;lastPresence.current=0;setSession(null);setGame(null);setError(message);setConnectionError('');try{sessionStorage.removeItem(STORAGE);}catch{}},[]);
  const accept=useCallback((next:PublicGame)=>{if(current.current?.code!==next.code)return;setGame(previous=>previous?.code===next.code&&previous.revision>next.revision?previous:next);setConnectionError('');},[]);
  const refreshProvider=useCallback(async()=>{try{setProvider(await request<ProviderStatus>('/api/status'));}catch{setProvider(null);}},[]);
  const refresh=useCallback(async()=>{
    const s=current.current;if(!s||reading.current||leaving.current)return;reading.current=true;
    const present=document.visibilityState==='visible'&&Date.now()-lastPresence.current>=PRESENCE_INTERVAL_MS;
    if(present)lastPresence.current=Date.now();
    try{const next=await request('/api/room',{...s,action:present?'heartbeat':'read'});if(mounted.current)accept(next);}
    catch(e){if(mounted.current&&!leaving.current&&current.current?.code===s.code){if(e instanceof RoomUnavailableError)resetSession(e.message);else setConnectionError(e instanceof Error?e.message:'เชื่อมต่อไม่ได้');}}
    finally{reading.current=false;}
  },[accept,resetSession]);
  useEffect(()=>{
    mounted.current=true;
    try{const saved=sessionStorage.getItem(STORAGE);if(saved){const s=JSON.parse(saved);if(typeof s.code==='string'&&typeof s.token==='string'){current.current=s;setSession(s);void refresh();}}}catch{/* blocked storage still permits current-tab play */}
    void refreshProvider();return()=>{mounted.current=false;};
  },[refresh,refreshProvider]);
  useEffect(()=>{if(!session)return;const visible=()=>{if(document.visibilityState==='visible'){lastPresence.current=0;void refresh();}};document.addEventListener('visibilitychange',visible);const timer=setInterval(()=>{void refresh();},1000);return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',visible);};},[session,refresh]);
  useEffect(()=>{
    const targetAt=game?.startCountdown?.at??game?.continuation?.at;
    if(!session||!game||!targetAt)return;
    const delay=Math.max(40,targetAt-game.serverNow+30);
    const timer=setTimeout(()=>{void refresh();},delay);
    return()=>clearTimeout(timer);
  },[session,game,refresh]);
  useEffect(()=>{
    if(!autoCheck||!game||!session||(!provider?.configured&&game.status!=='starting')||game.manual||checking.current)return;
    if(game.status!=='starting'&&!game.needsCheck)return;
    if(game.serverNow<game.nextCheckAt)return;
    if(Date.now()-lastCheck.current<1500)return;
    lastCheck.current=Date.now();
    checking.current=true;const active=session;
    void request('/api/check',active).catch(()=>{}).finally(()=>{checking.current=false;if(current.current?.code===active.code)void refresh();});
  },[game,session,provider,refresh,autoCheck]);
  const connect=useCallback(async(action:'create'|'join',payload:Record<string,unknown>)=>{
    setBusy(true);setError('');
    const token=crypto.randomUUID()+crypto.randomUUID();
    try{const next=await request('/api/room',{...payload,action,token,commandId:crypto.randomUUID()});const s={code:next.code,token};current.current=s;lastPresence.current=Date.now();setSession(s);setGame(next);try{sessionStorage.setItem(STORAGE,JSON.stringify(s));}catch{}return true;}
    catch(e){setError(e instanceof Error?e.message:'เชื่อมต่อไม่ได้');return false;}finally{setBusy(false);}
  },[]);
  const send=useCallback(async(action:string,payload:Record<string,unknown>={})=>{
    const s=current.current;if(!s)return false;setBusy(true);setError('');
    const command={...payload,...s,action,commandId:crypto.randomUUID()};
    try{
      let next:PublicGame;
      if(action==='recheckReview')next=await request('/api/review',{...s,wordId:payload.wordId,proposalId:payload.proposalId});
      else {
        try{next=await request('/api/room',command);}catch(e){if(e instanceof TypeError||e instanceof DOMException)next=await request('/api/room',command);else throw e;}
        accept(next);
        if(action==='review'){
          const proposal=next.reviews[String(payload.wordId)];
          next=await request('/api/review',{...s,wordId:payload.wordId,proposalId:proposal.id});
        }
      }
      accept(next);return true;
    }catch(e){if(e instanceof RoomUnavailableError&&current.current?.code===s.code)resetSession(e.message);else {setError(e instanceof Error?e.message:'ส่งคำไม่ได้');await refresh();}return false;}finally{setBusy(false);}
  },[accept,refresh,resetSession]);
  const leave=useCallback(async()=>{
    const s=current.current;if(!s||leaving.current)return;leaving.current=true;setBusy(true);setError('');
    const command={...s,action:'leave',commandId:crypto.randomUUID()};
    try{
      try{await request<{left:true}>('/api/room',command);}catch(e){if(e instanceof TypeError||e instanceof DOMException)await request<{left:true}>('/api/room',command);else throw e;}
      if(current.current?.code===s.code)resetSession();return true;
    }catch(e){if(e instanceof RoomUnavailableError){resetSession();return true;}setError(e instanceof Error?e.message:'ออกจากห้องไม่สำเร็จ กรุณาลองอีกครั้ง');return false;}
    finally{leaving.current=false;setBusy(false);}
  },[resetSession]);
  const closeRoom=useCallback(async()=>{
    const s=current.current;if(!s||leaving.current)return false;leaving.current=true;setBusy(true);setError('');
    const command={...s,action:'close',commandId:crypto.randomUUID()};
    try{
      try{await request<{closed:true}>('/api/room',command);}catch(e){if(e instanceof TypeError||e instanceof DOMException)await request<{closed:true}>('/api/room',command);else throw e;}
      if(current.current?.code===s.code)resetSession();return true;
    }catch(e){if(e instanceof RoomUnavailableError){resetSession();return true;}setError(e instanceof Error?e.message:'ปิดห้องไม่สำเร็จ กรุณาลองอีกครั้ง');return false;}
    finally{leaving.current=false;setBusy(false);}
  },[resetSession]);
  return {session,game,provider,busy,error,connectionError,connect,send,leave,closeRoom,refresh,refreshProvider,setError};
}
