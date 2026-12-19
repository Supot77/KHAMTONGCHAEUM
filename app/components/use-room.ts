'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { PRESENCE_INTERVAL_MS, RoomUnavailableError } from '@/lib/room-lifecycle';
import { isLineInAppBrowser } from '@/lib/mobile-ux';
import type { PublicGame } from '@/lib/game';

type Session = { code: string; token: string };
type ProviderStatus = { configured: boolean; model: string };
const STORAGE = 'khamtongchaeum-session-v1';

class HttpStatusError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

type RequestResult<T> = { notModified: true; etag: string } | { notModified: false; etag: string; data: T };

async function request<T = PublicGame>(
  path: string,
  body?: unknown,
  options?: { signal?: AbortSignal; ifNoneMatch?: string | null }
): Promise<RequestResult<T>> {
  const action = body && typeof body === 'object' ? String((body as { action?: unknown }).action ?? '') : '';
  const longTimeout =
    ['/api/check', '/api/review'].includes(path) ||
    (path === '/api/room' && ['confirmSpelling', 'explainSpelling'].includes(action));
  const timeoutSignal = AbortSignal.timeout(longTimeout ? 55000 : 15000);
  const signal = options?.signal ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal;
  const headers: Record<string, string> = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (options?.ifNoneMatch) headers['If-None-Match'] = options.ifNoneMatch;
  const response = await fetch(
    path,
    body ? { method: 'POST', headers, body: JSON.stringify(body), signal } : { cache: 'no-store', headers, signal }
  );
  const etag = response.headers.get('etag') ?? '';
  if (response.status === 304) return { notModified: true, etag };
  const data = (await response.json()) as T & { error?: string; code?: string };
  if (data.code === 'ROOM_UNAVAILABLE') throw new RoomUnavailableError(data.error);
  if (!response.ok) throw new HttpStatusError(data.error ?? 'เชื่อมต่อไม่ได้ กรุณาลองใหม่', response.status);
  return { notModified: false, etag, data };
}

function nextPollDelay(game: PublicGame | null, hidden: boolean): number {
  if (hidden) return 12000;
  const jitter = Math.floor(Math.random() * 200) - 100;
  if (!game) return 1500 + jitter;
  if (game.startCountdown || game.continuation) return Math.max(500, 750 + jitter);
  if (game.status === 'playing') {
    const urgent =
      game.deadline !== null && game.deadline - game.serverNow <= 8000;
    if (urgent || game.submission) return Math.max(500, 750 + jitter);
    if (game.challenge && !['resolved', 'cancelled'].includes(game.challenge.phase)) {
      return 1250 + jitter;
    }
    return game.turnSeconds ? 1500 + jitter : 2500 + jitter;
  }
  if (game.status === 'ended') return 2500 + jitter;
  return 3500 + jitter;
}

export function useRoom(autoCheck = true) {
  const [session, setSession] = useState<Session | null>(null);
  const [game, setGame] = useState<PublicGame | null>(null);
  const [provider, setProvider] = useState<ProviderStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [connectionError, setConnectionError] = useState('');
  const [waking, setWaking] = useState(false);

  const current = useRef<Session | null>(null);
  const gameRef = useRef<PublicGame | null>(null);
  const etagRef = useRef<string>('');
  const checking = useRef(false);
  const pollLock = useRef(false);
  const actionLock = useRef(false);
  const pollAbort = useRef<AbortController | null>(null);
  const stateEpoch = useRef(0);
  const mounted = useRef(true);
  const lastCheck = useRef(0);
  const lastPresence = useRef(0);
  const leaving = useRef(false);

  gameRef.current = game;

  const resetSession = useCallback((message = '') => {
    pollAbort.current?.abort();
    pollAbort.current = null;
    stateEpoch.current++;
    current.current = null;
    etagRef.current = '';
    lastPresence.current = 0;
    setSession(null);
    setGame(null);
    setError(message);
    setConnectionError('');
    setWaking(false);
    try {
      sessionStorage.removeItem(STORAGE);
    } catch {
      /* ignore blocked storage */
    }
    try {
      if (isLineInAppBrowser()) localStorage.removeItem(STORAGE);
    } catch {
      /* ignore blocked storage */
    }
  }, []);

  const accept = useCallback((next: PublicGame, etag?: string) => {
    if (current.current?.code !== next.code) return;
    setGame((previous) => {
      if (previous?.code === next.code && previous.revision > next.revision) return previous;
      if (etag) etagRef.current = etag;
      return next;
    });
    setConnectionError('');
    setWaking(false);
  }, []);

  const refreshProvider = useCallback(async () => {
    try {
      const res = await request<ProviderStatus>('/api/status');
      if (!res.notModified) setProvider(res.data);
    } catch {
      setProvider(null);
    }
  }, []);

  const refresh = useCallback(async () => {
    const s = current.current;
    if (!s || pollLock.current || actionLock.current || leaving.current) return;
    pollLock.current = true;
    const epochAtStart = stateEpoch.current;
    const controller = new AbortController();
    pollAbort.current = controller;
    const present =
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible' &&
      Date.now() - lastPresence.current >= PRESENCE_INTERVAL_MS;
    if (present) lastPresence.current = Date.now();
    const wakeTimer = setTimeout(() => {
      if (mounted.current && epochAtStart === stateEpoch.current && pollAbort.current === controller) {
        setWaking(true);
      }
    }, 1200);
    try {
      const res = await request<PublicGame>(
        '/api/room',
        { ...s, action: present ? 'heartbeat' : 'read' },
        { signal: controller.signal, ifNoneMatch: etagRef.current || null }
      );
      if (!mounted.current || epochAtStart !== stateEpoch.current) return;
      if (res.notModified) {
        if (res.etag) etagRef.current = res.etag;
        setConnectionError('');
        setWaking(false);
      } else {
        accept(res.data, res.etag);
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      if (mounted.current && !leaving.current && current.current?.code === s.code) {
        setWaking(false);
        if (e instanceof RoomUnavailableError) {
          resetSession(e.message);
        } else if (e instanceof HttpStatusError && e.status === 503) {
          setWaking(true);
          setConnectionError(e.message);
        } else {
          setConnectionError(e instanceof Error ? e.message : 'เชื่อมต่อไม่ได้');
        }
      }
    } finally {
      clearTimeout(wakeTimer);
      pollLock.current = false;
      if (pollAbort.current === controller) pollAbort.current = null;
    }
  }, [accept, resetSession]);

  useEffect(() => {
    mounted.current = true;
    try {
      const saved =
        sessionStorage.getItem(STORAGE) ??
        (isLineInAppBrowser() ? localStorage.getItem(STORAGE) : null);
      if (saved) {
        const s = JSON.parse(saved);
        if (typeof s.code === 'string' && typeof s.token === 'string') {
          current.current = s;
          setSession(s);
          try {
            sessionStorage.setItem(STORAGE, saved);
          } catch {
            /* ignore blocked storage */
          }
          void refresh();
        }
      }
    } catch {
      /* blocked storage still permits current-tab play */
    }
    void refreshProvider();
    return () => {
      mounted.current = false;
      pollAbort.current?.abort();
    };
  }, [refresh, refreshProvider]);

  useEffect(() => {
    if (!session) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    const schedule = () => {
      if (cancelled) return;
      const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
      timer = setTimeout(() => {
        void refresh().finally(schedule);
      }, nextPollDelay(gameRef.current, hidden));
    };
    schedule();
    const wakeNow = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      lastPresence.current = 0;
      if (timer) clearTimeout(timer);
      void refresh().finally(schedule);
    };
    document.addEventListener('visibilitychange', wakeNow);
    window.addEventListener('focus', wakeNow);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', wakeNow);
      window.removeEventListener('focus', wakeNow);
    };
  }, [session, refresh]);

  useEffect(() => {
    const targetAt = game?.startCountdown?.at ?? game?.continuation?.at;
    if (!session || !game || !targetAt) return;
    const delay = Math.max(40, targetAt - game.serverNow + 30);
    const timer = setTimeout(() => {
      etagRef.current = '';
      void refresh();
    }, delay);
    return () => clearTimeout(timer);
  }, [session, game, refresh]);

  useEffect(() => {
    if (
      !autoCheck ||
      !game ||
      !session ||
      (!provider?.configured && game.status !== 'starting') ||
      game.manual ||
      checking.current
    ) {
      return;
    }
    if (game.status !== 'starting' && !game.needsCheck) return;
    if (game.serverNow < game.nextCheckAt) return;
    if (Date.now() - lastCheck.current < 1500) return;
    lastCheck.current = Date.now();
    checking.current = true;
    const active = session;
    void request('/api/check', active)
      .catch(() => {})
      .finally(() => {
        checking.current = false;
        if (current.current?.code === active.code) {
          etagRef.current = '';
          void refresh();
        }
      });
  }, [game, session, provider, refresh, autoCheck]);

  const connect = useCallback(async (action: 'create' | 'join', payload: Record<string, unknown>) => {
    setBusy(true);
    setError('');
    const token = crypto.randomUUID() + crypto.randomUUID();
    try {
      const res = await request<PublicGame>('/api/room', {
        ...payload,
        action,
        token,
        commandId: crypto.randomUUID(),
      });
      if (res.notModified) throw new Error('ไม่สามารถเปิดห้องได้ กรุณาลองใหม่');
      const next = res.data;
      const s = { code: next.code, token };
      current.current = s;
      etagRef.current = res.etag;
      lastPresence.current = Date.now();
      setSession(s);
      setGame(next);
      setWaking(false);
      try {
        sessionStorage.setItem(STORAGE, JSON.stringify(s));
      } catch {
        /* ignore blocked storage */
      }
      try {
        if (isLineInAppBrowser()) localStorage.setItem(STORAGE, JSON.stringify(s));
      } catch {
        /* ignore blocked storage */
      }
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'เชื่อมต่อไม่ได้');
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  const send = useCallback(
    async (action: string, payload: Record<string, unknown> = {}) => {
      const s = current.current;
      if (!s || actionLock.current) return false;
      actionLock.current = true;
      pollAbort.current?.abort();
      pollAbort.current = null;
      stateEpoch.current++;
      setBusy(true);
      setError('');
      const command = { ...payload, ...s, action, commandId: crypto.randomUUID() };
      try {
        let res: RequestResult<PublicGame>;
        if (action === 'recheckReview') {
          res = await request<PublicGame>('/api/review', {
            ...s,
            wordId: payload.wordId,
            proposalId: payload.proposalId,
          });
        } else {
          try {
            res = await request<PublicGame>('/api/room', command);
          } catch (e) {
            if (e instanceof TypeError || e instanceof DOMException) {
              res = await request<PublicGame>('/api/room', command);
            } else {
              throw e;
            }
          }
          if (!res.notModified) {
            accept(res.data, res.etag);
            if (action === 'review') {
              const proposal = res.data.reviews[String(payload.wordId)];
              res = await request<PublicGame>('/api/review', {
                ...s,
                wordId: payload.wordId,
                proposalId: proposal.id,
              });
            }
          }
        }
        if (!res.notModified) accept(res.data, res.etag);
        return true;
      } catch (e) {
        if (e instanceof RoomUnavailableError && current.current?.code === s.code) {
          resetSession(e.message);
        } else {
          setError(e instanceof Error ? e.message : 'ส่งคำไม่ได้');
          etagRef.current = '';
          actionLock.current = false;
          await refresh();
        }
        return false;
      } finally {
        actionLock.current = false;
        setBusy(false);
      }
    },
    [accept, refresh, resetSession]
  );

  const leave = useCallback(async () => {
    const s = current.current;
    if (!s || leaving.current) return false;
    leaving.current = true;
    pollAbort.current?.abort();
    pollAbort.current = null;
    stateEpoch.current++;
    setBusy(true);
    setError('');
    const command = { ...s, action: 'leave', commandId: crypto.randomUUID() };
    try {
      try {
        await request<{ left: true }>('/api/room', command);
      } catch (e) {
        if (e instanceof TypeError || e instanceof DOMException) {
          await request<{ left: true }>('/api/room', command);
        } else {
          throw e;
        }
      }
      if (current.current?.code === s.code) resetSession();
      return true;
    } catch (e) {
      if (e instanceof RoomUnavailableError) {
        resetSession();
        return true;
      }
      setError(e instanceof Error ? e.message : 'ออกจากห้องไม่สำเร็จ กรุณาลองอีกครั้ง');
      return false;
    } finally {
      leaving.current = false;
      setBusy(false);
    }
  }, [resetSession]);

  const closeRoom = useCallback(async () => {
    const s = current.current;
    if (!s || leaving.current) return false;
    leaving.current = true;
    pollAbort.current?.abort();
    pollAbort.current = null;
    stateEpoch.current++;
    setBusy(true);
    setError('');
    const command = { ...s, action: 'close', commandId: crypto.randomUUID() };
    try {
      try {
        await request<{ closed: true }>('/api/room', command);
      } catch (e) {
        if (e instanceof TypeError || e instanceof DOMException) {
          await request<{ closed: true }>('/api/room', command);
        } else {
          throw e;
        }
      }
      if (current.current?.code === s.code) resetSession();
      return true;
    } catch (e) {
      if (e instanceof RoomUnavailableError) {
        resetSession();
        return true;
      }
      setError(e instanceof Error ? e.message : 'ปิดห้องไม่สำเร็จ กรุณาลองอีกครั้ง');
      return false;
    } finally {
      leaving.current = false;
      setBusy(false);
    }
  }, [resetSession]);

  return {
    session,
    game,
    provider,
    busy,
    error,
    connectionError,
    waking,
    connect,
    send,
    leave,
    closeRoom,
    refresh,
    refreshProvider,
    setError,
  };
}
