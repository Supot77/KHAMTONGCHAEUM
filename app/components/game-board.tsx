'use client';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Copy,
  Link2,
  LoaderCircle,
  MonitorSmartphone,
  Play,
  RotateCcw,
  Send,
  SkipForward,
  Trophy,
  Users,
  AlertCircle,
  Undo2,
  Clock3,
  Shuffle,
  ListOrdered,
  Pencil,
  Timer,
  Infinity as InfinityIcon,
  PauseCircle,
  Crown,
  Medal,
  Skull,
  Zap,
  Flag,
  Volume2,
  VolumeX,
  X,
  UserX,
} from 'lucide-react';
import { ChallengePanel } from './challenge-panel';
import { SpellingPromptDialog } from './spelling-prompt-dialog';
import { MeaningPromptDialog } from './meaning-prompt-dialog';
import { verificationLabel } from '@/lib/verification-label';
import { describeElimination } from '@/lib/elimination-reason';
import { RoundReview } from './round-review';
import { ContinuationCountdown } from './continuation-countdown';
import { InviteShare } from './invite-share';
import { playerName } from '@/lib/player-name';
import { copyTextSync, useWakeLock } from '@/lib/mobile-ux';
import {
  playSoundCue,
  primeSoundCues,
  readSoundEnabled,
  triggerHaptic,
  writeSoundEnabled,
} from '@/lib/sound-cues';
import type { PublicGame } from '@/lib/game';

type EventTone = 'turn' | 'danger' | 'warn' | 'success';
type EventToast = { id: string; tone: EventTone; title: string; detail?: string };
type BoardSnapshot = {
  code: string;
  status: PublicGame['status'];
  turnNumber: number;
  canType: boolean;
  challengeKey: string;
  resultKey: string;
  setComplete: boolean;
  pausedIds: string[];
  spellingCount: number;
  appealedCount: number;
};

type Props = {
  game: PublicGame;
  busy: boolean;
  configured: boolean;
  send: (action: string, payload?: Record<string, unknown>) => Promise<boolean>;
  onSetup: () => void;
  onLeave: () => void;
  onCloseRoom: () => void;
};

export function GameBoard({
  game,
  busy,
  configured,
  send,
  onSetup,
  onLeave,
  onCloseRoom,
}: Props) {
  const [text, setText] = useState('');
  const [manual, setManual] = useState(false);
  const [seed, setSeed] = useState('');
  const [nextSetSeed, setNextSetSeed] = useState('');
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [askEnd, setAskEnd] = useState(false);
  const [noticeDismissed, setNoticeDismissed] = useState('');
  const [editingWordId, setEditingWordId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [dismissedSpelling, setDismissedSpelling] = useState<Record<string, boolean>>({});
  const [openSpellingId, setOpenSpellingId] = useState<string | null>(null);
  const [dismissedMeaning, setDismissedMeaning] = useState<Record<string, boolean>>({});
  const [openMeaningId, setOpenMeaningId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<{
    turn: number;
    remainingMs: number | null;
  } | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [toast, setToast] = useState<EventToast | null>(null);
  const [flashEvent, setFlashEvent] = useState<EventTone | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<'pass' | 'accept' | 'reject' | null>(null);
  const [urgentAnnouncement, setUrgentAnnouncement] = useState('');

  useWakeLock(game.status === 'playing' || game.status === 'starting');

  const submitLock = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const serverOffset = useRef(0);
  const prevSnapshot = useRef<BoardSnapshot | null>(null);
  const lastUrgentTick = useRef('');
  const soundEnabledRef = useRef(true);

  useEffect(() => {
    primeSoundCues();
    const pref = readSoundEnabled();
    soundEnabledRef.current = pref;
    setSoundEnabled(pref);
  }, []);

  function toggleSound() {
    setSoundEnabled((prev) => {
      const next = !prev;
      soundEnabledRef.current = next;
      writeSoundEnabled(next);
      return next;
    });
  }

  useEffect(() => {
    serverOffset.current = game.serverNow - Date.now();
  }, [game.serverNow]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 150);
    return () => clearInterval(timer);
  }, []);

  const current = game.players[game.turnIndex];
  const last = game.chain.at(-1);
  const pending =
    submitting?.turn === game.turnNumber
      ? submitting
      : game.submission?.turn === game.turnNumber
        ? game.submission
        : null;
  const sending = Boolean(pending);
  const remaining = pending
    ? pending.remainingMs === null
      ? null
      : Math.ceil(pending.remainingMs / 1000)
    : game.deadline === null
      ? null
      : Math.max(0, Math.ceil((game.deadline - now - serverOffset.current) / 1000));
  const isTurn =
    game.mode === 'shared' ? game.isHost : game.youId === current?.id;
  const debating = Boolean(
    game.challenge && !['resolved', 'cancelled'].includes(game.challenge.phase)
  );
  const isHostPaused = Boolean(
    game.mode === 'online' &&
      game.isHost &&
      game.pausedIds?.includes(game.youId)
  );
  const hostCanPause = Boolean(
    game.isHost &&
      game.status === 'playing' &&
      !debating &&
      !game.startCountdown &&
      (game.mode === 'shared' ||
        (!isHostPaused &&
          game.players.some((p) => p.id === game.youId && p.active)))
  );
  const canType =
    game.status === 'playing' &&
    !debating &&
    !sending &&
    !isHostPaused &&
    isTurn &&
    (remaining === null || remaining > 0);
  const reset = game.events.at(-1);
  const showReset = reset && noticeDismissed !== reset.id;
  const spellingPrompts =
    game.status === 'playing' ? (game.spellingPrompts ?? []) : [];
  const ownedSpellingPrompts = spellingPrompts.filter((p) =>
    game.mode === 'shared' ? game.isHost : game.youId === p.playerId
  );
  const activeSpellingPrompt =
    ownedSpellingPrompts.find((p) => p.id === openSpellingId) ??
    ownedSpellingPrompts.find(
      (p) => !dismissedSpelling[`${p.id}:${p.text}`]
    ) ??
    null;

  const meaningPrompts =
    game.status === 'playing' ? (game.meaningPrompts ?? []) : [];
  const ownedMeaningPrompts = meaningPrompts.filter((p) =>
    game.mode === 'shared' ? game.isHost : game.youId === p.playerId
  );
  const activeMeaningPrompt =
    !activeSpellingPrompt
      ? ownedMeaningPrompts.find((p) => p.id === openMeaningId) ??
        ownedMeaningPrompts.find((p) => !dismissedMeaning[`${p.id}:${p.text}`]) ??
        null
      : null;

  function closeMeaningPopup() {
    if (!activeMeaningPrompt) return;
    const key = `${activeMeaningPrompt.id}:${activeMeaningPrompt.text}`;
    setOpenMeaningId(null);
    setDismissedMeaning((prev) => ({ ...prev, [key]: true }));
  }

  function closeSpellingPopup() {
    if (!activeSpellingPrompt) return;
    const key = `${activeSpellingPrompt.id}:${activeSpellingPrompt.text}`;
    setOpenSpellingId(null);
    setDismissedSpelling((prev) => ({ ...prev, [key]: true }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canType || busy || submitLock.current || !text.trim()) return;
    submitLock.current = true;
    setSubmitting({
      turn: game.turnNumber,
      remainingMs:
        game.deadline === null
          ? null
          : Math.max(0, game.deadline - Date.now() - serverOffset.current),
    });
    try {
      if (await send('submit', { text, turn: game.turnNumber })) {
        setText('');
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
          try {
            navigator.vibrate(12);
          } catch {
            /* ignore unsupported vibration */
          }
        }
        input.current?.focus();
      }
    } finally {
      submitLock.current = false;
      setSubmitting(null);
    }
  }

  function copy() {
    if (copyTextSync(game.code)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } else {
      setCopied(false);
    }
  }

  function requestTwoStep(kind: 'pass' | 'accept' | 'reject', onConfirm: () => void) {
    if (pendingConfirm === kind) {
      setPendingConfirm(null);
      onConfirm();
      return;
    }
    setPendingConfirm(kind);
  }

  const share = game.mode === 'online';
  const totalSets = game.setsPerRound ?? 5;
  const roundComplete = Boolean(
    game.competition?.setComplete && game.competition.set === totalSets
  );
  const youPlayer = game.players.find((p) => p.id === game.youId);
  const isYouOut = Boolean(
    share && youPlayer && !youPlayer.active && game.status === 'playing'
  );
  const isYourOnlineTurn = Boolean(
    share && canType
  );
  const isWaitingOthers = Boolean(
    share &&
      game.status === 'playing' &&
      !debating &&
      !isHostPaused &&
      !isYouOut &&
      !isTurn
  );
  const urgentTurn = Boolean(
    game.status === 'playing' &&
      !sending &&
      !debating &&
      remaining !== null &&
      remaining <= 5
  );
  const roundWinners = roundComplete
    ? game.players.filter(
        (p) => p.roundScore === Math.max(...game.players.map((x) => x.roundScore))
      )
    : [];

  useEffect(() => {
    setText('');
    setPendingConfirm(null);
  }, [game.roundId]);

  useEffect(() => {
    setPendingConfirm(null);
  }, [game.turnNumber, last?.id]);

  useEffect(() => {
    if (!pendingConfirm) return;
    const timer = setTimeout(() => setPendingConfirm(null), 3000);
    return () => clearTimeout(timer);
  }, [pendingConfirm]);

  useEffect(() => {
    if (game.status === 'playing' && isTurn && !debating) {
      input.current?.focus();
    }
  }, [game.status, game.turnNumber, isTurn, debating]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3800);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!flashEvent) return;
    const timer = setTimeout(() => setFlashEvent(null), 520);
    return () => clearTimeout(timer);
  }, [flashEvent]);

  useEffect(() => {
    if (
      game.status !== 'playing' ||
      !canType ||
      remaining === null ||
      remaining < 1 ||
      remaining > 3
    ) {
      lastUrgentTick.current = '';
      return;
    }
    const tickKey = `${game.roundId}:${game.turnNumber}:${remaining}`;
    if (lastUrgentTick.current === tickKey) return;
    lastUrgentTick.current = tickKey;
    playSoundCue('urgent_tick', soundEnabled);
    triggerHaptic(18);
    if (remaining === 3 || remaining === 1) {
      setUrgentAnnouncement(`เหลือเวลา ${remaining} วินาที`);
    }
  }, [game.status, game.roundId, game.turnNumber, canType, remaining, soundEnabled]);

  useEffect(() => {
    const baseTitle = 'คำต้องเชื่อม · เกมต่อคำภาษาไทยที่ไม่ให้พยางค์ซ้ำ';
    if (typeof document === 'undefined') return;
    if (game.status !== 'playing') {
      document.title = baseTitle;
    } else if (debating) {
      document.title = '[ชาเลนจ์!] คำต้องเชื่อม';
    } else if (isYourOnlineTurn) {
      document.title = urgentTurn
        ? '[รีบพิมพ์!] ถึงตาคุณ · คำต้องเชื่อม'
        : '[ถึงตาคุณ!] คำต้องเชื่อม';
    } else if (isYouOut) {
      document.title = '[ตกรอบ] คำต้องเชื่อม';
    } else {
      document.title = baseTitle;
    }
    return () => {
      document.title = baseTitle;
    };
  }, [game.status, debating, isYourOnlineTurn, urgentTurn, isYouOut]);

  useEffect(() => {
    const challengeKey = game.challenge
      ? `${game.challenge.id}:${game.challenge.phase}`
      : '';
    const resultKey = game.result
      ? `${game.result.loserId}:${game.result.reason}:${game.result.at}`
      : '';
    const pausedIds = game.pausedIds ?? [];
    const setComplete = Boolean(game.competition?.setComplete);
    const appealedCount = game.events.filter((e) => e.appealed).length;
    const snap: BoardSnapshot = {
      code: game.code,
      status: game.status,
      turnNumber: game.turnNumber,
      canType,
      challengeKey,
      resultKey,
      setComplete,
      pausedIds,
      spellingCount: ownedSpellingPrompts.length,
      appealedCount,
    };

    const prev = prevSnapshot.current;
    prevSnapshot.current = snap;
    if (!prev || prev.code !== game.code) return;

    const triggerToast = (
      tone: EventTone,
      title: string,
      detail?: string,
      cue?: Parameters<typeof playSoundCue>[0],
      haptic?: number | number[]
    ) => {
      setToast({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        tone,
        title,
        detail,
      });
      setFlashEvent(tone);
      if (cue) playSoundCue(cue, soundEnabledRef.current);
      if (haptic) triggerHaptic(haptic);
    };

    if (!prev.setComplete && setComplete && game.competition?.winnerId) {
      const winner = playerName(game, game.competition.winnerId);
      const isSelfWinner = share && game.competition.winnerId === game.youId;
      const reason = describeElimination(game);
      const shortReason = reason?.title.replace(/^สาเหตุ:\s*/, '');
      triggerToast(
        'success',
        isSelfWinner
          ? `คุณชนะเซ็ตที่ ${game.competition.set ?? 1}!`
          : `${winner} ชนะเซ็ตที่ ${game.competition.set ?? 1}!`,
        game.result
          ? `${playerName(game, game.result.loserId)} ตกรอบ${shortReason ? ` · ${shortReason}` : ''}`
          : undefined,
        'victory',
        [30, 50, 80]
      );
      return;
    }

    if (resultKey && resultKey !== prev.resultKey && game.result) {
      const loser = playerName(game, game.result.loserId);
      const isSelfLoser = share && game.result.loserId === game.youId;
      const reason = describeElimination(game);
      const shortReason = reason?.title.replace(/^สาเหตุ:\s*/, '');
      triggerToast(
        'danger',
        isSelfLoser ? 'คุณตกรอบเซ็ตนี้!' : `${loser} ตกรอบ!`,
        shortReason ?? undefined,
        'elimination',
        [90, 40, 90]
      );
      return;
    }

    if (challengeKey && challengeKey !== prev.challengeKey && game.challenge) {
      if (game.challenge.phase === 'owner') {
        setUrgentAnnouncement(`เปิดโหมดชาเลนจ์คำว่า ${game.challenge.word}`);
        triggerToast(
          'warn',
          'เปิดโหมดชาเลนจ์!',
          `${playerName(game, game.challenge.challengerId)} ท้วง “${game.challenge.word}”`,
          'challenge',
          [35, 35, 35]
        );
        return;
      }
      if (game.challenge.phase === 'vote') {
        triggerToast(
          'warn',
          'ถึงช่วงโหวตชาเลนจ์แล้ว!',
          `ตัดสิน “${game.challenge.previous} → ${game.challenge.word}”`,
          'challenge',
          [35, 35]
        );
        return;
      }
    }

    if (appealedCount > prev.appealedCount) {
      const appealed = game.events.at(-1);
      triggerToast(
        'success',
        'รับรองคำย้อนหลังแล้ว',
        appealed?.word ? `คำว่า “${appealed.word}” กลับเข้าสาย` : undefined,
        'notice'
      );
      return;
    }

    if (ownedSpellingPrompts.length > prev.spellingCount) {
      triggerToast(
        'warn',
        'รอยืนยันตัวสะกด',
        'โมเดลถามเจ้าของคำว่าเขียนถูกหรือไม่',
        'notice',
        30
      );
      return;
    }

    const newlyPaused = pausedIds.find((id) => !prev.pausedIds.includes(id));
    if (newlyPaused && game.status === 'playing') {
      triggerToast(
        'warn',
        `${playerName(game, newlyPaused)} พักตรวจคำ`,
        share ? 'ผู้เล่นอื่นยังต่อคำได้ตามปกติ' : 'หยุดเวลาทั้งวงชั่วคราว',
        'notice'
      );
      return;
    }

    const newlyResumed = prev.pausedIds.find((id) => !pausedIds.includes(id));
    if (newlyResumed && game.status === 'playing') {
      triggerToast(
        'success',
        `${playerName(game, newlyResumed)} กลับเข้าเกมแล้ว`,
        undefined,
        'notice'
      );
      return;
    }

    if (share && canType && !prev.canType && game.status === 'playing') {
      triggerToast(
        'turn',
        'ถึงตาคุณแล้ว!',
        last?.text ? `ต่อจากคำว่า “${last.text}”` : undefined,
        'your_turn',
        [35, 45, 55]
      );
      return;
    }

    if (
      !share &&
      canType &&
      (!prev.canType || prev.turnNumber !== game.turnNumber) &&
      current?.name &&
      game.status === 'playing'
    ) {
      triggerToast(
        'turn',
        `ถึงตา ${current.name}`,
        last?.text ? `ต่อจากคำว่า “${last.text}”` : undefined,
        'shared_turn'
      );
    }
  }, [
    game.code,
    game.status,
    game.turnNumber,
    game.challenge,
    game.result,
    game.competition,
    game.pausedIds,
    game.events,
    game.youId,
    game.players,
    canType,
    share,
    ownedSpellingPrompts.length,
    last?.text,
    current?.name,
  ]);

  if (game.status === 'lobby' || game.status === 'starting') {
    const randomStarter = Boolean(game.randomStarter);
    const chosenStarter = game.starterId
      ? game.players.find((p) => p.id === game.starterId)
      : null;

    return (
      <main id="main-content" className="lobby-layout">
        <section className="lobby-card">
          <div className="lobby-icon" aria-hidden="true">
            {share ? <Users size={28} /> : <MonitorSmartphone size={28} />}
          </div>
          <h1>
            {game.status === 'starting'
              ? 'กำลังสุ่มคำจากฐาน…'
              : share
                ? 'ห้องออนไลน์พร้อมแล้ว'
                : 'วงพร้อมแล้ว'}
          </h1>

          {share && (
            <>
              <button
                type="button"
                className="room-code-box"
                onClick={copy}
                aria-label="คัดลอกรหัสห้อง"
              >
                <span>{copied ? 'คัดลอกรหัสห้องแล้ว' : 'รหัสห้อง (แตะเพื่อคัดลอก)'}</span>
                <strong>{game.code}</strong>
                {copied ? (
                  <Check size={20} aria-hidden="true" />
                ) : (
                  <Copy size={20} aria-hidden="true" />
                )}
              </button>
              <InviteShare code={game.code} />
            </>
          )}

          <div className="lobby-players">
            {game.players.map((p, i) => {
              const isStarter =
                randomStarter && game.starterId === p.id
                  ? true
                  : !randomStarter && i === 0;
              const isOnline =
                !share ||
                !game.onlineIds ||
                game.onlineIds.includes(p.id);
              const canKick =
                share &&
                game.isHost &&
                game.status === 'lobby' &&
                p.id !== game.hostId;
              return (
                <div
                  key={p.id}
                  className={`lobby-player ${isStarter ? 'is-starter' : ''}`}
                >
                  <span className={`avatar color-${i % 4}`} aria-hidden="true">
                    {p.name.slice(0, 1)}
                  </span>
                  <strong className="lobby-player-name">
                    {share && game.onlineIds && (
                      <span
                        className={`presence-dot ${isOnline ? 'is-online' : 'is-offline'}`}
                        aria-label={isOnline ? 'ออนไลน์' : 'ออฟไลน์'}
                        title={isOnline ? 'ออนไลน์' : 'ออฟไลน์'}
                      />
                    )}
                    {p.name}
                  </strong>
                  <span className="lobby-player-tags">
                    {isStarter && (
                      <span className="starter-pill">
                        <Shuffle size={12} aria-hidden="true" />
                        เริ่มคำแรก
                      </span>
                    )}
                    {p.id === game.hostId ? (
                      <span className="tiny-tag">เจ้าของห้อง</span>
                    ) : (
                      <span className="ready-label">
                        <Check size={14} aria-hidden="true" /> พร้อม
                      </span>
                    )}
                    {canKick && (
                      <button
                        type="button"
                        className="text-button danger-text lobby-kick-btn"
                        disabled={busy}
                        aria-label={`นำ ${p.name} ออกจากห้อง`}
                        onClick={() => void send('kick', { targetId: p.id })}
                      >
                        <UserX size={14} aria-hidden="true" />
                        นำออก
                      </button>
                    )}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="lobby-meta">
            <span>
              <Users size={16} aria-hidden="true" /> {game.players.length}/8 คน
            </span>
            <span>รอบละ {totalSets} เซ็ต</span>
            <span>
              <Clock3 size={16} aria-hidden="true" />{' '}
              {game.turnSeconds ? `${game.turnSeconds} วินาที/ตา` : 'ไม่จับเวลา'}
            </span>
          </div>

          {game.status === 'lobby' && (
            <>
              <div className="lobby-starter-box">
                <div className="lobby-starter-head">
                  <strong>
                    <Timer size={16} aria-hidden="true" /> เวลาต่อตา
                  </strong>
                  <span>
                    {game.turnSeconds
                      ? `${game.turnSeconds} วินาที/ตา`
                      : 'ไม่จับเวลา'}
                  </span>
                </div>
                {game.isHost && (
                  <div
                    className="time-options lobby-time-options"
                    role="group"
                    aria-label="ปรับเวลาต่อตาในห้องรอ"
                  >
                    {[15, 30, 45, 60, 0].map((secs) => (
                      <button
                        key={secs}
                        type="button"
                        className={game.turnSeconds === secs ? 'active' : ''}
                        aria-pressed={game.turnSeconds === secs}
                        aria-label={secs ? `${secs} วินาที` : 'ไม่จับเวลา'}
                        disabled={busy}
                        onClick={() => send('turnSeconds', { seconds: secs })}
                      >
                        {secs || <InfinityIcon size={16} aria-hidden="true" />}
                      </button>
                    ))}
                    <span>วินาที</span>
                  </div>
                )}
              </div>

              <div className="lobby-starter-box">
              <div className="lobby-starter-head">
                <strong>
                  <Shuffle size={16} aria-hidden="true" /> ผู้เล่นเริ่มต้น
                </strong>
                <span>
                  {randomStarter
                    ? chosenStarter
                      ? `สุ่มได้ ${chosenStarter.name} เริ่มก่อน`
                      : 'สุ่มอัตโนมัติเมื่อเริ่มเซ็ต'
                    : `เริ่มที่ ${game.players[0]?.name ?? 'ผู้เล่นคนแรก'} ตามลำดับ`}
                </span>
              </div>
              {game.isHost && (
                <div className="lobby-starter-actions">
                  <button
                    type="button"
                    className="button subtle small-button"
                    disabled={busy || game.players.length < 2}
                    onClick={() => send('pickStarter')}
                  >
                    <Shuffle size={16} aria-hidden="true" />
                    {chosenStarter ? 'สุ่มคนเริ่มใหม่' : 'สุ่มคนเริ่มตอนนี้'}
                  </button>
                  <button
                    type="button"
                    className="text-button"
                    disabled={busy}
                    onClick={() =>
                      send('starterMode', { randomStarter: !randomStarter })
                    }
                  >
                    {randomStarter ? (
                      <>
                        <ListOrdered size={16} aria-hidden="true" /> ใช้แบบตามลำดับ
                      </>
                    ) : (
                      <>
                        <Shuffle size={16} aria-hidden="true" /> ใช้แบบสุ่ม
                      </>
                    )}
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          {game.aiError && (
            <div className="inline-error" role="status">
              <AlertCircle size={18} aria-hidden="true" />
              <span>{game.aiError}</span>
              {game.isHost && (
                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={() => send('retry')}
                >
                  ลองใหม่
                </button>
              )}
            </div>
          )}

          {game.isHost && game.status === 'lobby' && (
            <>
              {!configured && (
                <div className="provider-notice">
                  <strong>ยังไม่ได้ตั้งคีย์ Gemini</strong>
                  <p>ตรวจคำที่มีในฐานได้ ส่วนคำใหม่ให้ผู้เล่นรับรองเอง</p>
                  <button
                    type="button"
                    className="text-button"
                    onClick={onSetup}
                  >
                    ตั้งค่า <ArrowUpRight size={14} aria-hidden="true" />
                  </button>
                </div>
              )}
              <label className="manual-option">
                <input
                  type="checkbox"
                  checked={manual}
                  onChange={(e) => setManual(e.target.checked)}
                />
                <span>ช่วงนี้ให้ผู้เล่นตรวจคำเอง</span>
              </label>
              {manual && (
                <label className="field-label">
                  คำตั้งต้นของเซ็ตนี้
                  <input
                    value={seed}
                    onChange={(e) => setSeed(e.target.value)}
                    placeholder="พิมพ์คำนามตั้งต้น"
                    maxLength={200}
                  />
                </label>
              )}
              <button
                type="button"
                className="button primary wide"
                disabled={busy || game.players.length < 2 || (manual && !seed.trim())}
                onClick={() =>
                  send('start', {
                    manual,
                    text: seed,
                    randomStarter,
                    countdown: true,
                  })
                }
              >
                <Play size={18} aria-hidden="true" />
                {game.players.length < 2
                  ? 'รอเพื่อนอีกอย่างน้อย 1 คน'
                  : 'เริ่มเชื่อมคำ'}
              </button>
            </>
          )}

          {!game.isHost && (
            <p className="waiting-label">
              <LoaderCircle size={18} className="spin" aria-hidden="true" />
              รอเจ้าของห้องเริ่มเกม
            </p>
          )}

          {game.status === 'starting' && (
            <div className="seed-wait">
              <span className="seed-dot" />
              <span className="seed-dot" />
              <span className="seed-dot" />
              {game.isHost && (
                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={() => send('lobby')}
                >
                  กลับไปห้องรอ
                </button>
              )}
            </div>
          )}

          <div className="lobby-exit-actions">
            <button
              type="button"
              className="text-button leave-button"
              disabled={busy}
              onClick={onLeave}
            >
              ออกจากห้อง
            </button>
            {game.isHost && (
              <button
                type="button"
                className="text-button danger-text leave-button"
                disabled={busy}
                onClick={onCloseRoom}
              >
                ปิดห้อง
              </button>
            )}
          </div>
        </section>

        <aside className="lobby-note">
          <Link2 size={26} aria-hidden="true" />
          <h2>
            ต่อความหมาย
            <br />
            อย่าต่อพยางค์ซ้ำ
          </h2>
          <p>
            พิมพ์เฉพาะคำนาม ให้เชื่อมกับคำก่อนหน้า เรื่องความหมาย คนในวงเป็นกรรมการ
          </p>
          <div className="note-example">
            <span>ทะเล</span>
            <ArrowRight size={18} aria-hidden="true" />
            <span>ปลา</span>
            <Check size={18} aria-hidden="true" />
          </div>
          <p className="small">
            เสียงเหมือนแต่เขียนต่างกันใช้ได้ เช่น จันทร์ กับ จันทน์
          </p>
        </aside>
      </main>
    );
  }

  const baseIdx = Math.max(0, game.turnIndex);
  const rotatedPlayers = game.players.map(
    (_, offset) => game.players[(baseIdx + offset) % game.players.length]
  );
  const activeQueue = rotatedPlayers.filter((p) => p.active && !p.paused);
  const orderedRoster = [
    ...activeQueue,
    ...rotatedPlayers.filter((p) => !p.active || p.paused),
  ];
  const gridColsClass =
    orderedRoster.length <= 2
      ? 'cols-2'
      : orderedRoster.length === 3
        ? 'cols-3'
        : 'cols-4';

  return (
    <main id="main-content" className="play-layout">
      <ContinuationCountdown game={game} now={now + serverOffset.current} />

      <aside className="players-panel" inert={Boolean(game.continuation || game.startCountdown)}>
        <div className="panel-heading">
          <h2>ลำดับคิวในวง</h2>
          <span className="count-pill">{game.players.length}</span>
        </div>
        <div className="players-list">
          {orderedRoster.map((p) => {
            const origIdx = game.players.findIndex((x) => x.id === p.id);
            const queuePos = activeQueue.findIndex((x) => x.id === p.id);
            const isCurr =
              game.status === 'playing' &&
              p.id === current?.id &&
              p.active &&
              !p.paused;
            const isNext =
              game.status === 'playing' &&
              activeQueue.length > 1 &&
              queuePos === 1;
            return (
              <div
                key={p.id}
                className={`player-row ${isCurr ? 'current' : ''} ${isNext ? 'next-up' : ''} ${p.paused ? 'paused' : !p.active ? 'eliminated' : ''} ${p.id === game.youId && share ? 'is-you' : ''}`}
              >
                <span
                  className={`avatar color-${origIdx % 4}`}
                  aria-hidden="true"
                >
                  {p.paused ? 'พัก' : !p.active ? '×' : queuePos + 1}
                </span>
                <div>
                  <strong>
                    {p.name} {p.id === game.youId && share && <small>(คุณ)</small>}
                  </strong>
                  <small>
                    {p.paused
                      ? 'พักตรวจคำ'
                      : isCurr
                        ? 'กำลังเชื่อมคำ'
                        : isNext
                          ? 'คนถัดไป'
                          : !p.active
                            ? 'ตกรอบเซ็ตนี้'
                            : `เซ็ตนี้ ${p.setScore} แต้ม`}
                  </small>
                </div>
                <span className="player-score">
                  {p.score}
                  <small>แต้มสะสม</small>
                </span>
                {isCurr && <span className="turn-pill">ถึงตา</span>}
                {!p.active && <span className="out-pill">ตกรอบ</span>}
              </div>
            );
          })}
        </div>

        <div className="room-mini">
          <span>{share ? 'ห้องออนไลน์' : 'เครื่องเดียวกัน'}</span>
          <button
            type="button"
            onClick={copy}
            className="text-button"
            aria-label="คัดลอกรหัสห้อง"
          >
            {game.code}
            {copied ? (
              <Check size={15} aria-hidden="true" />
            ) : (
              <Copy size={15} aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="host-controls">
          {isHostPaused ? (
            <button
              type="button"
              className="button primary small-button"
              disabled={busy}
              onClick={() => send('resumeReview')}
            >
              <Play size={15} aria-hidden="true" /> กลับเข้าเกม
            </button>
          ) : (
            hostCanPause && (
              <button
                type="button"
                className="text-button"
                onClick={() => setAskEnd((prev) => !prev)}
              >
                <PauseCircle size={16} aria-hidden="true" /> พักตรวจคำ
              </button>
            )
          )}
          {share &&
            (game.status === 'playing' ||
              (game.status === 'ended' && !game.competition?.setComplete)) && (() => {
              const abandonVotes = game.abandonVotes ?? [];
              const voted = abandonVotes.includes(game.youId);
              const eligibleCount = game.onlineIds?.length
                ? Math.max(
                    2,
                    new Set([...game.onlineIds, ...abandonVotes]).size
                  )
                : game.players.length;
              return (
                <button
                  type="button"
                  className={`text-button ${voted ? 'abandon-active' : 'muted'}`}
                  disabled={busy}
                  aria-pressed={voted}
                  onClick={() => void send('abandon', { vote: !voted })}
                >
                  <RotateCcw size={15} aria-hidden="true" />{' '}
                  {voted
                    ? `ยกเลิกโหวตยุติ (${abandonVotes.length}/${eligibleCount})`
                    : abandonVotes.length > 0
                      ? `โหวตยุติรอบ (${abandonVotes.length}/${eligibleCount})`
                      : 'โหวตยุติรอบ'}
                </button>
              );
            })()}
          <button
            type="button"
            className="text-button muted"
            disabled={busy}
            onClick={onLeave}
          >
            ออกจากห้อง
          </button>
          {game.isHost && (
            <button
              type="button"
              className="text-button danger-text"
              disabled={busy}
              onClick={onCloseRoom}
            >
              ปิดห้อง
            </button>
          )}
        </div>
      </aside>

      <section
        className={`board-main ${isYourOnlineTurn ? 'state-online-turn' : isYouOut ? 'state-you-out' : debating ? 'state-challenge' : isHostPaused ? 'state-paused' : ''} ${flashEvent ? `flash-${flashEvent}` : ''}`}
        inert={Boolean(game.continuation || game.startCountdown)}
      >
        <div className="sr-only" aria-live="assertive" aria-atomic="true">
          {urgentAnnouncement}
        </div>
        {toast && (
          <div
            key={toast.id}
            className={`game-event-toast tone-${toast.tone}`}
            role="status"
            aria-live="polite"
          >
            <span className="toast-icon" aria-hidden="true">
              {toast.tone === 'turn' ? (
                <Zap size={16} />
              ) : toast.tone === 'danger' ? (
                <Skull size={16} />
              ) : toast.tone === 'warn' ? (
                <Flag size={16} />
              ) : (
                <Trophy size={16} />
              )}
            </span>
            <div className="toast-body">
              <strong>{toast.title}</strong>
              {toast.detail && <small>{toast.detail}</small>}
            </div>
            <button
              type="button"
              className="toast-close"
              aria-label="ปิดการแจ้งเตือน"
              onClick={() => setToast(null)}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="board-topline">
          <span
            className={`live-chip ${game.status === 'ended' ? 'is-ended' : debating ? 'is-challenge' : isHostPaused ? 'is-paused' : isYouOut ? 'is-out' : isYourOnlineTurn ? 'is-your-turn' : isWaitingOthers ? 'is-waiting' : ''}`}
          >
            <span className="small-dot" aria-hidden="true" />
            {game.status === 'ended'
              ? 'พักตรวจคำ / จบช่วง'
              : debating
                ? 'โหมดชาเลนจ์ · ไม่จำกัดเวลา'
                : isHostPaused
                  ? 'คุณพักตรวจคำ · เพื่อนกำลังเล่น'
                  : isYouOut
                    ? 'คุณตกรอบ · ดูเพื่อนเล่น'
                    : isYourOnlineTurn
                      ? 'ถึงตาคุณแล้ว!'
                      : isWaitingOthers && current
                        ? `รอ ${current.name}`
                        : 'วงกำลังเล่น'}
          </span>
          <div className="board-topline-actions">
            <span>
              {game.manual ? 'ผู้เล่นตรวจคำเอง' : `รอตรวจ ${game.pending} คำ`}
            </span>
            <button
              type="button"
              className="text-button board-sound-toggle"
              aria-pressed={soundEnabled}
              aria-label={soundEnabled ? 'ปิดเสียงแจ้งเตือน' : 'เปิดเสียงแจ้งเตือน'}
              title={soundEnabled ? 'ปิดเสียงแจ้งเตือน' : 'เปิดเสียงแจ้งเตือน'}
              onClick={toggleSound}
            >
              {soundEnabled ? (
                <Volume2 size={15} aria-hidden="true" />
              ) : (
                <VolumeX size={15} aria-hidden="true" />
              )}
            </button>
            {isHostPaused ? (
              <button
                type="button"
                className="button primary small-button board-pause-quick"
                disabled={busy}
                onClick={() => send('resumeReview')}
              >
                กลับเข้าเกม
              </button>
            ) : (
              hostCanPause && (
                <button
                  type="button"
                  className="text-button board-pause-quick"
                  disabled={busy}
                  onClick={() => setAskEnd((prev) => !prev)}
                >
                  <PauseCircle size={15} aria-hidden="true" /> พักตรวจคำ
                </button>
              )
            )}
          </div>
        </div>

        {hostCanPause && askEnd && (
          <div className="end-confirm board-end-confirm" role="region" aria-label="ยืนยันพักตรวจคำ">
            <p>
              {game.mode === 'online'
                ? 'พักตรวจคำส่วนตัว? (เพื่อนยังเล่นต่อได้)'
                : 'หยุดเวลาทั้งวงชั่วคราวเพื่อตรวจคำ?'}
            </p>
            <div className="end-confirm-actions">
              <button
                type="button"
                className="button subtle small-button"
                onClick={() => setAskEnd(false)}
              >
                เล่นต่อ
              </button>
              <button
                type="button"
                className="button primary small-button"
                disabled={busy}
                onClick={() => {
                  void send('pauseReview');
                  setAskEnd(false);
                }}
              >
                ยืนยันพักตรวจคำ
              </button>
            </div>
          </div>
        )}

        <div className="set-progress">
          <strong>
            รอบ {game.competition?.round ?? 1} เซ็ต {game.competition?.set ?? 1}/
            {totalSets}
          </strong>
          <span>เหลือ {game.players.filter((p) => p.active).length} คน</span>
        </div>

        <div
          className={`mobile-turn-strip ${gridColsClass}`}
          aria-label="ลำดับคิวผู้เล่น"
        >
          {orderedRoster.map((p) => {
            const origIdx = game.players.findIndex((x) => x.id === p.id);
            const queuePos = activeQueue.findIndex((x) => x.id === p.id);
            const isCurr =
              game.status === 'playing' &&
              p.id === current?.id &&
              p.active &&
              !p.paused;
            const isNext =
              game.status === 'playing' &&
              activeQueue.length > 1 &&
              queuePos === 1;
            const isYou = p.id === game.youId && share;
            return (
              <div
                key={p.id}
                className={`mobile-turn-chip ${isCurr ? 'current' : ''} ${isNext ? 'next-up' : ''} ${p.paused ? 'paused' : !p.active ? 'eliminated' : ''} ${isYou ? 'is-you' : ''}`}
                title={
                  p.paused
                    ? `${p.name} (พักตรวจคำ)`
                    : !p.active
                      ? `${p.name} (ตกรอบ)`
                      : isCurr
                        ? `${p.name} — ถึงตา`
                        : isNext
                          ? `${p.name} — ถัดไป`
                          : `${p.name} — ลำดับที่ ${queuePos + 1}`
                }
              >
                <span
                  className={`mobile-turn-order ${isCurr ? 'current' : isNext ? 'next-up' : p.paused ? 'paused' : !p.active ? 'out' : `color-${origIdx % 4}`}`}
                  aria-hidden="true"
                >
                  {p.paused
                    ? 'พัก'
                    : !p.active
                      ? 'ออก'
                      : `${queuePos + 1}`}
                </span>
                <span className="mobile-turn-name">
                  {p.name}
                </span>
                {isYou && <span className="mobile-turn-you">คุณ</span>}
              </div>
            );
          })}
        </div>

        {showReset && (
          <div className="reset-alert" role="status">
            <div className="reset-alert-title">
              <Undo2 size={18} aria-hidden="true" />
              <strong>{reset.playerName} ตกรอบจากคำนี้</strong>
              <button
                type="button"
                className="text-button"
                aria-label="ปิดแจ้งเตือนการย้อนคำ"
                onClick={() => setNoticeDismissed(reset.id)}
              >
                ปิด
              </button>
            </div>
            <p>
              <b>“{reset.word}”</b>{' '}
              {reset.reason === 'duplicate' ? (
                <>
                  {reset.duplicateKind === 'word'
                    ? 'ใช้คำเต็มซ้ำกับ'
                    : 'พยางค์ซ้ำกับ'}{' '}
                  “{reset.previous}”
                  {reset.duplicateKind !== 'word' && (
                    <>
                      {' '}
                      ที่พยางค์ <b>{reset.syllables.join(' / ')}</b>
                    </>
                  )}
                  {reset.previousPlayerName && (
                    <>
                      {' '}
                      ({reset.previousPlayerName}
                      {reset.previousTurn === 0
                        ? ' คำตั้งต้น'
                        : ` ตาที่ ${reset.previousTurn}`}
                      )
                    </>
                  )}
                </>
              ) : reset.reason === 'not_noun' ? (
                <>
                  {reset.explanation}
                  {Boolean(reset.suggestions?.length) && (
                    <> ลองใช้ {reset.suggestions?.join(' / ')}</>
                  )}
                </>
              ) : (
                'เจ้าของห้องตัดสินว่าไม่ผ่าน'
              )}
            </p>
            {reset.reusable.length > 0 && (
              <p>ใช้ใหม่ได้: {reset.reusable.map((w) => w.text).join(', ')}</p>
            )}
            {reset.appealed ? (
              <small>เจ้าของห้องรับรองคำนี้แล้ว</small>
            ) : (
              game.status === 'playing' &&
              game.isHost &&
              last?.id === (reset.resumeId ?? reset.previousId) && (
                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={() => send('appeal', { eventId: reset.id })}
                >
                  ทบทวนแล้วรับรอง “{reset.word}”
                </button>
              )
            )}
          </div>
        )}

        {share && game.offlineHost && (
          <div className="offline-host-banner" role="status">
            <AlertCircle size={16} aria-hidden="true" />
            <span>เจ้าของห้องขาดการเชื่อมต่อ ระบบจะโอนสิทธิ์ให้อัตโนมัติ</span>
          </div>
        )}

        {game.notice && (
          <p className="turn-notice" role="status">
            {game.notice.startsWith('สุ่มได้') && (
              <Shuffle size={16} aria-hidden="true" />
            )}
            <span>{game.notice}</span>
          </p>
        )}

        {game.aiError && (
          <div className="inline-error" role="status">
            <AlertCircle size={18} aria-hidden="true" />
            <span>{game.aiError}</span>
            {game.isHost && (
              <button
                type="button"
                className="text-button"
                disabled={busy}
                onClick={() => send('retry')}
              >
                ลองใหม่
              </button>
            )}
          </div>
        )}

        {game.status === 'ended' && !game.continuation && (
          <div
            className={`results-card ${
              game.competition?.setComplete
                ? 'is-victory'
                : game.result
                  ? 'is-elimination'
                  : 'is-paused'
            }`}
          >
            <span className="results-icon" aria-hidden="true">
              {game.competition?.setComplete ? (
                <Trophy size={26} />
              ) : game.result ? (
                <Skull size={26} />
              ) : (
                <PauseCircle size={26} />
              )}
            </span>
            <div>
              <h2>
                {game.competition?.setComplete
                  ? `${playerName(game, game.competition?.winnerId)} ชนะเซ็ตที่ ${game.competition.set}/${totalSets}`
                  : game.result
                    ? `${playerName(game, game.result?.loserId)} ตกรอบจากเซ็ตนี้`
                    : 'เจ้าของห้องพักช่วงคำ'}
              </h2>
              {(() => {
                const reason = describeElimination(game);
                return (
                  <>
                    {reason && game.result && (
                      <p className="results-reason">
                        <strong>
                          {playerName(game, game.result.loserId)} ตกรอบ
                        </strong>{' '}
                        ({reason.title.replace(/^สาเหตุ:\s*/, '')}
                        {reason.detail ? ` — ${reason.detail}` : ''})
                      </p>
                    )}
                    <p>
                      {game.manual
                        ? 'เปิดคำด้านล่างเพื่อเสนอและยืนยันผลตรวจ'
                        : game.pending
                          ? `ยังมี ${game.pending} คำรอผลวิเคราะห์ ดูรายละเอียดด้านล่าง`
                          : 'ดูผลตรวจและช่วยกันยืนยันฐานคำด้านล่าง'}
                    </p>
                  </>
                );
              })()}
            </div>
            {game.isHost && (
              <div className="results-actions">
                {game.competition?.setComplete && !roundComplete ? (
                  <>
                    {game.manual && (
                      <input
                        className="results-seed-input"
                        value={nextSetSeed}
                        onChange={(e) => setNextSetSeed(e.target.value)}
                        placeholder={`คำตั้งต้นเซ็ต ${game.competition.set + 1}`}
                        maxLength={200}
                        aria-label={`คำตั้งต้นเซ็ตที่ ${game.competition.set + 1}`}
                      />
                    )}
                    <button
                      type="button"
                      className="button primary"
                      disabled={busy || (game.manual && !nextSetSeed.trim())}
                      onClick={async () => {
                        const ok = await send('start', {
                          manual: game.manual,
                          text: game.manual ? nextSetSeed : undefined,
                          randomStarter: Boolean(game.randomStarter),
                          countdown: true,
                        });
                        if (ok) setNextSetSeed('');
                      }}
                    >
                      <Play size={16} aria-hidden="true" />
                      {`เริ่มเซ็ตที่ ${game.competition.set + 1}`}
                    </button>
                    <button
                      type="button"
                      className="text-button"
                      disabled={busy}
                      onClick={() => send('lobby')}
                    >
                      ไปหน้าห้องรอ
                    </button>
                  </>
                ) : (
                  <>
                    {!game.competition?.setComplete && !game.result && (
                      <button
                        type="button"
                        className="button primary"
                        disabled={busy}
                        onClick={() => send('resumeReview')}
                      >
                        <Play size={16} aria-hidden="true" /> กลับไปเล่นต่อจากคำเดิม
                      </button>
                    )}
                    <button
                      type="button"
                      className="button subtle"
                      disabled={busy}
                      onClick={() => send('lobby')}
                    >
                      <RotateCcw size={16} aria-hidden="true" />
                      {game.competition?.setComplete
                        ? `เริ่มรอบใหม่ (${totalSets} เซ็ต)`
                        : 'ไปหน้าห้องรอ'}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {game.status === 'playing' ? (
          <section className="halo-stage-section" aria-label="คำปัจจุบันและเวลา">
            {(() => {
              const wordLen = last?.text.length ?? 0;
              const sizeClass =
                wordLen > 18 ? 'is-long' : wordLen > 10 ? 'is-medium' : '';
              const urgent = urgentTurn;
              const circumference = 615.75;
              const dashOffset =
                remaining === null
                  ? 0
                  : circumference * (1 - Math.min(1, remaining / game.turnSeconds));
              const ringStateClass = urgent
                ? 'is-urgent'
                : debating
                  ? 'is-challenge'
                  : isYouOut
                    ? 'is-you-out'
                    : isYourOnlineTurn
                      ? 'is-your-turn'
                      : isWaitingOthers
                        ? 'is-waiting'
                        : 'is-active';
              return (
                <div
                  className={`halo-ring-wrap ${ringStateClass} ${flashEvent ? `ring-flash-${flashEvent}` : ''}`}
                  aria-label={
                    sending
                      ? 'พักเวลา กำลังส่งคำ'
                      : remaining === null
                        ? 'ไม่จับเวลา'
                        : `เหลือ ${remaining} วินาที`
                  }
                >
                  <svg
                    className="halo-ring-svg"
                    viewBox="0 0 220 220"
                    aria-hidden="true"
                  >
                    <circle className="halo-track" cx="110" cy="110" r="98" />
                    <circle
                      className="halo-progress"
                      cx="110"
                      cy="110"
                      r="98"
                      strokeDasharray={circumference}
                      strokeDashoffset={dashOffset}
                    />
                  </svg>
                  <div
                    key={last?.id ?? 'seed'}
                    className="halo-word-inner word-tile-stage"
                  >
                    <span className="halo-timer-pill">
                      {sending
                        ? 'กำลังส่ง'
                        : debating
                          ? 'ชาเลนจ์'
                          : isYourOnlineTurn
                            ? remaining === null
                              ? 'ตาคุณ · ∞'
                              : `ตาคุณ · ${String(remaining).padStart(2, '0')} วิ`
                            : remaining === null
                              ? '∞ ไม่จับเวลา'
                              : `${String(remaining).padStart(2, '0')} วิ`}
                    </span>
                    <h1 className={`halo-word-title ${sizeClass}`}>{last?.text}</h1>
                    {last?.syllables && (
                      <div className="halo-syllables">
                        {last.syllables.map((s, i) => (
                          <span key={i}>{s}</span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}
            <div className="halo-meta-bar">
              <span>
                คำที่ {game.wordCount} ·{' '}
                {last?.playerId
                  ? playerName(game, last.playerId)
                  : game.manual
                    ? 'ผู้เล่น'
                    : 'ฐานคำ'}
              </span>
              <span
                className={`check-label ${last?.check === 'valid' ? 'verified' : ''}`}
              >
                {verificationLabel(last)}
              </span>
            </div>
          </section>
        ) : (
          <div className="current-word-card">
            <div className="current-word-label">
              <span>{last?.playerId ? 'คำล่าสุดในเซ็ต' : 'คำตั้งต้นของวง'}</span>
              <span
                className={`check-label ${last?.check === 'valid' ? 'verified' : ''}`}
              >
                {verificationLabel(last)}
              </span>
            </div>

            <div className="word-and-clock">
              <div
                key={last?.id ?? 'seed'}
                className="current-word-text word-tile-stage"
              >
                <h1>{last?.text}</h1>
                {last?.syllables && (
                  <div className="syllable-chips">
                    {last.syllables.map((s, i) => (
                      <span key={i}>{s}</span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="current-word-footer">
              <span>
                คำของ{' '}
                {last?.playerId
                  ? playerName(game, last.playerId)
                  : game.manual
                    ? 'ผู้เล่น'
                    : 'ฐานคำ'}
              </span>
              <span>คำที่ {game.wordCount}</span>
            </div>
          </div>
        )}

        <ChallengePanel
          key={game.challenge?.id ?? `open:${last?.id}`}
          game={game}
          busy={busy}
          now={now + serverOffset.current}
          send={send}
        />

        {activeSpellingPrompt && (
          <SpellingPromptDialog
            key={`${activeSpellingPrompt.id}:${activeSpellingPrompt.text}`}
            prompt={activeSpellingPrompt}
            ownerName={playerName(game, activeSpellingPrompt.playerId)}
            busy={busy}
            onConfirm={async (suggestedWord) => {
              const ok = await send('confirmSpelling', {
                wordId: activeSpellingPrompt.id,
                suggestedWord,
              });
              if (ok) setOpenSpellingId(null);
              return ok;
            }}
            onExplain={async (explanation, opts) => {
              const ok = await send('explainSpelling', {
                wordId: activeSpellingPrompt.id,
                explanation,
                asPersonName: opts?.asPersonName === true,
                keepOriginalAsAlt: opts?.keepOriginalAsAlt === true,
              });
              if (ok) setOpenSpellingId(null);
              return ok;
            }}
            onClose={closeSpellingPopup}
          />
        )}

        {activeMeaningPrompt && (
          <MeaningPromptDialog
            key={`${activeMeaningPrompt.id}:${activeMeaningPrompt.text}`}
            prompt={activeMeaningPrompt}
            ownerName={playerName(game, activeMeaningPrompt.playerId)}
            busy={busy}
            onSelect={async (optionIndex) => {
              const ok = await send('confirmMeaning', {
                wordId: activeMeaningPrompt.id,
                optionIndex,
              });
              if (ok) setOpenMeaningId(null);
              return ok;
            }}
            onExplain={async ({ explanation, asPersonName }) => {
              const ok = await send('explainMeaning', {
                wordId: activeMeaningPrompt.id,
                explanation,
                asPersonName,
              });
              if (ok) setOpenMeaningId(null);
              return ok;
            }}
            onClose={closeMeaningPopup}
          />
        )}

        {game.status === 'playing' && Boolean(meaningPrompts.length) && (
          <section
            className="uncertain-box"
            aria-label="คำที่มีหลายความหมายรอยืนยัน"
          >
            <div className="uncertain-head">
              <strong>
                <AlertCircle size={18} aria-hidden="true" />
                คำที่มีหลายความหมาย ({meaningPrompts.length})
              </strong>
              <span>เลือกความหมายที่ตั้งใจใช้ในตานี้</span>
            </div>
            <div className="uncertain-list">
              {meaningPrompts.map((p) => {
                const isOwner =
                  game.mode === 'shared'
                    ? game.isHost
                    : game.youId === p.playerId;
                return (
                  <div key={p.id} className="uncertain-item">
                    <div className="uncertain-item-top">
                      <div>
                        <strong>“{p.text}” ({p.options.length} ความหมาย)</strong>
                        <small>
                          คำของ {playerName(game, p.playerId)}
                          {p.playNumber ? ` (ตาที่ ${p.playNumber})` : ''}
                        </small>
                      </div>
                      {isOwner ? (
                        <button
                          type="button"
                          className="button subtle small-button"
                          disabled={busy || sending || debating}
                          onClick={() => setOpenMeaningId(p.id)}
                        >
                          เลือกความหมาย
                        </button>
                      ) : (
                        <small>รอ {playerName(game, p.playerId)} เลือกความหมาย</small>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {game.status === 'playing' && Boolean(spellingPrompts.length) && (
          <section
            className="uncertain-box"
            aria-label="คำที่รอยืนยันการสะกด"
          >
            <div className="uncertain-head">
              <strong>
                <AlertCircle size={18} aria-hidden="true" />
                คำที่รอยืนยันตัวสะกด ({spellingPrompts.length})
              </strong>
              <span>โมเดลถามเจ้าของคำว่าหมายถึงคำที่แนะนำหรือไม่</span>
            </div>
            <div className="uncertain-list">
              {spellingPrompts.map((p) => {
                const isOwner =
                  game.mode === 'shared'
                    ? game.isHost
                    : game.youId === p.playerId;
                return (
                  <div key={p.id} className="uncertain-item">
                    <div className="uncertain-item-top">
                      <div>
                        <strong>
                          “{p.text}” → “{p.suggestions[0]}”
                        </strong>
                        <small>
                          คำของ {playerName(game, p.playerId)}
                          {p.playNumber ? ` (ตาที่ ${p.playNumber})` : ''}
                        </small>
                      </div>
                      {isOwner ? (
                        <button
                          type="button"
                          className="button subtle small-button"
                          disabled={busy || sending || debating}
                          onClick={() => setOpenSpellingId(p.id)}
                        >
                          เปิดหน้าต่างยืนยัน
                        </button>
                      ) : (
                        <small>รอ {playerName(game, p.playerId)} ยืนยัน</small>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {game.status === 'playing' &&
          Boolean(game.uncertainWords?.length) && (
            <section
              className="uncertain-box"
              aria-label="คำที่โมเดลไม่แน่ใจ"
            >
              <div className="uncertain-head">
                <strong>
                  <AlertCircle size={18} aria-hidden="true" />
                  คำที่โมเดลสงสัย ({game.uncertainWords.length})
                </strong>
                <span>ผู้เล่นเจ้าของคำหรือเจ้าของห้องแก้คำได้ทันที</span>
              </div>
              <div className="uncertain-list">
                {game.uncertainWords.map((u) => {
                  const canEditWord =
                    game.mode === 'shared'
                      ? game.isHost
                      : game.isHost || game.youId === u.playerId;
                  const editing = editingWordId === u.id;
                  return (
                    <div key={u.id} className="uncertain-item">
                      <div className="uncertain-item-top">
                        <div>
                          <strong>“{u.text}”</strong>
                          <small>
                            คำของ {playerName(game, u.playerId)}
                            {u.playNumber ? ` (ตาที่ ${u.playNumber})` : ''}
                          </small>
                        </div>
                        {canEditWord && !editing && (
                          <button
                            type="button"
                            className="button subtle small-button"
                            disabled={busy || sending || debating}
                            onClick={() => {
                              setEditingWordId(u.id);
                              setEditDraft(u.text);
                            }}
                          >
                            <Pencil size={15} aria-hidden="true" /> แก้คำ
                          </button>
                        )}
                      </div>
                      {u.reason && <p className="uncertain-reason">{u.reason}</p>}
                      {u.suggestions.length > 0 && (
                        <div className="uncertain-suggestions">
                          <span>คำแนะนำ:</span>
                          {u.suggestions.map((s) =>
                            canEditWord ? (
                              <button
                                key={s}
                                type="button"
                                className="text-button"
                                disabled={busy || sending || debating}
                                onClick={() => {
                                  setEditingWordId(u.id);
                                  setEditDraft(s);
                                }}
                              >
                                {s}
                              </button>
                            ) : (
                              <span key={s}>{s}</span>
                            )
                          )}
                        </div>
                      )}
                      {editing && (
                        <form
                          className="uncertain-edit-form"
                          onSubmit={async (e) => {
                            e.preventDefault();
                            if (!editDraft.trim()) return;
                            if (
                              await send('editWord', {
                                wordId: u.id,
                                text: editDraft,
                              })
                            ) {
                              setEditingWordId(null);
                              setEditDraft('');
                            }
                          }}
                        >
                          <label className="sr-only" htmlFor={`edit-${u.id}`}>
                            คำใหม่แทน {u.text}
                          </label>
                          <input
                            id={`edit-${u.id}`}
                            value={editDraft}
                            onChange={(e) => setEditDraft(e.target.value)}
                            maxLength={200}
                            placeholder="พิมพ์คำนามใหม่…"
                            disabled={busy}
                          />
                          <button
                            type="submit"
                            className="button primary small-button"
                            disabled={
                              busy ||
                              !editDraft.trim() ||
                              editDraft.trim() === u.text.trim()
                            }
                          >
                            บันทึกคำใหม่
                          </button>
                          <button
                            type="button"
                            className="text-button muted"
                            disabled={busy}
                            onClick={() => {
                              setEditingWordId(null);
                              setEditDraft('');
                            }}
                          >
                            ยกเลิก
                          </button>
                        </form>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

        {game.status === 'playing' && !debating && isHostPaused && (
          <div className="paused-review-banner" role="status">
            <div>
              <strong>คุณกำลังพักตรวจคำ</strong>
              <p>เพื่อนยังเล่นต่อตามปกติ กดกลับเข้าเกมเมื่อพร้อม</p>
            </div>
            <button
              type="button"
              className="button primary"
              disabled={busy}
              onClick={() => send('resumeReview')}
            >
              <Play size={16} aria-hidden="true" /> กลับเข้าเกม
            </button>
          </div>
        )}

        {game.status === 'playing' && !debating && !isHostPaused && isYouOut && (
          <div className="submit-area relay-dock is-eliminated" role="status">
            <div className="eliminated-dock-banner">
              <span className="eliminated-dock-icon" aria-hidden="true">
                <Skull size={18} />
              </span>
              <div>
                <strong>คุณตกรอบในเซ็ตนี้แล้ว</strong>
                <small>
                  กำลังดู {current?.name ?? 'เพื่อน'} ต่อคำ · เหลือ{' '}
                  {game.players.filter((p) => p.active).length} คน
                </small>
              </div>
            </div>
          </div>
        )}

        {game.status === 'playing' && !debating && !isHostPaused && !isYouOut && (
          <div
            key={isTurn ? `turn-${game.turnNumber}` : 'waiting'}
            className={`submit-area relay-dock ${isTurn ? 'is-your-turn' : 'waiting-turn'} ${isYourOnlineTurn ? 'is-online-turn' : ''} ${urgentTurn && canType ? 'is-urgent' : ''}`}
          >
            <div className="your-turn">
              <span
                className={`avatar small-avatar color-${game.turnIndex % 4}`}
                aria-hidden="true"
              >
                {current?.name.slice(0, 1)}
              </span>
              <strong>
                {isTurn
                  ? share
                    ? `ถึงตาคุณแล้ว! (${current?.name})`
                    : `ถึงตา ${current?.name}`
                  : `รอ ${current?.name}`}
              </strong>
              {isTurn && (
                <span className="your-turn-pill">
                  {urgentTurn && canType ? 'รีบพิมพ์!' : 'พิมพ์เลย'}
                </span>
              )}
              <button
                type="button"
                className={`text-button mobile-inline-pass ${pendingConfirm === 'pass' ? 'confirm-danger-chip' : 'muted'}`}
                disabled={!canType || busy}
                aria-label={pendingConfirm === 'pass' ? 'กดอีกครั้งเพื่อยืนยันยอมแพ้' : 'ยอมแพ้'}
                onClick={() =>
                  requestTwoStep('pass', () => void send('pass', { turn: game.turnNumber }))
                }
              >
                <SkipForward size={14} aria-hidden="true" />{' '}
                {pendingConfirm === 'pass' ? 'ยืนยัน?' : 'ยอมแพ้'}
              </button>
            </div>

            <form onSubmit={submit} className="word-form relay-capsule">
              <label className="sr-only" htmlFor="next-word">
                คำที่จะเชื่อม
              </label>
              <input
                ref={input}
                id="next-word"
                placeholder={isTurn ? 'พิมพ์คำนามที่เชื่อมกัน…' : 'รอเพื่อนต่อคำ…'}
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                maxLength={200}
                disabled={!canType || busy}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <button
                className="button primary"
                type="submit"
                disabled={!canType || busy || !text.trim()}
                aria-label="ส่งคำ"
              >
                <span>{sending ? 'กำลังส่ง…' : 'เชื่อมคำ'}</span>
                {sending ? (
                  <LoaderCircle size={18} className="spin" aria-hidden="true" />
                ) : (
                  <Send size={18} aria-hidden="true" />
                )}
              </button>
            </form>

            <div className={`input-footnote ${sending ? 'is-sending' : ''}`}>
              <span>{sending ? 'พักเวลาไว้ รอรับคำ…' : ''}</span>
              <button
                type="button"
                className={`text-button ${pendingConfirm === 'pass' ? 'confirm-danger-chip' : 'muted'}`}
                disabled={!canType || busy}
                onClick={() =>
                  requestTwoStep('pass', () => void send('pass', { turn: game.turnNumber }))
                }
              >
                <SkipForward size={16} aria-hidden="true" />{' '}
                {pendingConfirm === 'pass' ? 'กดอีกครั้งเพื่อยืนยันยอมแพ้' : 'ยอมแพ้ตกรอบ'}
              </button>
            </div>
          </div>
        )}

        {game.status === 'playing' &&
          !debating &&
          game.isHost &&
          last?.playerId &&
          (!last.phaseId || last.phaseId === game.roundId) && (
            <div className="word-detail">
              <span>ทบทวนคำล่าสุด</span>
              <div className="word-actions">
                <button
                  type="button"
                  className={`text-button ${pendingConfirm === 'accept' ? 'confirm-ok-chip' : ''}`}
                  disabled={busy}
                  onClick={() =>
                    requestTwoStep('accept', () => void send('accept', { wordId: last.id }))
                  }
                >
                  <Check size={16} aria-hidden="true" />{' '}
                  {pendingConfirm === 'accept' ? 'กดอีกครั้งเพื่อยืนยัน' : 'รับรองคำ'}
                </button>
                <button
                  type="button"
                  className={`text-button danger-text ${pendingConfirm === 'reject' ? 'confirm-danger-chip' : ''}`}
                  disabled={busy}
                  onClick={() =>
                    requestTwoStep('reject', () => void send('reject', { wordId: last.id }))
                  }
                >
                  <Undo2 size={16} aria-hidden="true" />{' '}
                  {pendingConfirm === 'reject' ? 'ยืนยันตัดสินผิด?' : 'ตัดสินว่าผิด'}
                </button>
              </div>
            </div>
          )}

        {game.status === 'ended' && game.competition?.setComplete && (
          <section className="set-summary" aria-labelledby="set-summary-heading">
            <h2 id="set-summary-heading">
              {roundComplete
                ? `ครบ ${totalSets} เซ็ต สรุปผลรอบที่ ${game.competition.round}`
                : `ตารางคะแนนรอบที่ ${game.competition.round} (จบเซ็ต ${game.competition.set}/${totalSets})`}
            </h2>
            {roundComplete && (() => {
              const sorted = [...game.players].sort(
                (a, b) => b.roundScore - a.roundScore || b.score - a.score
              );
              const ranked = sorted.map((player, idx) => {
                let rank = 1;
                if (idx > 0) {
                  const prev = sorted[idx - 1];
                  const tied =
                    prev.roundScore === player.roundScore &&
                    prev.score === player.score;
                  if (tied) {
                    const firstTie = sorted.findIndex(
                      (x) =>
                        x.roundScore === player.roundScore &&
                        x.score === player.score
                    );
                    rank = firstTie + 1;
                  } else {
                    rank = idx + 1;
                  }
                }
                const colorIdx = game.players.findIndex((p) => p.id === player.id);
                return { player, rank, visualSlot: idx + 1, colorIdx };
              });
              const topThree = ranked.slice(0, 3);
              const podiumOrder =
                topThree.length >= 3
                  ? [topThree[1], topThree[0], topThree[2]]
                  : topThree.length === 2
                    ? [topThree[1], topThree[0]]
                    : topThree;
              const history = game.competition?.history ?? [];

              return (
                <div className="podium-section" aria-label="แท่นประกาศรางวัลประจำรอบ">
                  <p className="round-winner-line">
                    <Crown size={17} aria-hidden="true" />
                    <strong>
                      {roundWinners.length > 1 ? 'ผู้ชนะร่วมรอบนี้' : 'แชมป์รอบที่ ' + game.competition!.round}
                      :{' '}
                      {roundWinners.map((p) => p.name).join(', ')}
                    </strong>
                  </p>
                  <div
                    className={`podium-grid ${podiumOrder.length === 2 ? 'is-two' : ''}`}
                  >
                    {podiumOrder.map((entry) => (
                      <div
                        key={entry.player.id}
                        className={`podium-slot place-${entry.visualSlot} rank-${entry.rank}`}
                      >
                        <div className="podium-player">
                          <span className="podium-medal" aria-hidden="true">
                            {entry.rank === 1 ? (
                              <Trophy size={20} />
                            ) : (
                              <Medal size={18} />
                            )}
                          </span>
                          <span
                            className={`avatar color-${entry.colorIdx % 4}`}
                            aria-hidden="true"
                          >
                            {entry.player.name.slice(0, 1)}
                          </span>
                          <strong className="podium-name" title={entry.player.name}>
                            {entry.player.name}
                          </strong>
                          <span className="podium-points">
                            {entry.player.roundScore} แต้ม
                          </span>
                        </div>
                        <div className="podium-stand">
                          <strong>อันดับ {entry.rank}</strong>
                          <small>รวม {entry.player.score}</small>
                        </div>
                      </div>
                    ))}
                  </div>
                  {history.length > 0 && (
                    <div className="past-champions" aria-label="ผู้ชนะรอบที่ผ่านมา">
                      {history.map((item) => {
                        const maxPts = Math.max(
                          ...game.players.map((p) => item.points[p.id] ?? 0)
                        );
                        const winners = game.players
                          .filter((p) => (item.points[p.id] ?? 0) === maxPts)
                          .map((p) => p.name)
                          .join(', ');
                        return (
                          <span key={item.round} className="past-champion-pill">
                            <Trophy size={13} aria-hidden="true" /> รอบ {item.round}:{' '}
                            {winners} ({maxPts})
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}
            <div className="score-table-wrap">
              <table className="score-table">
                <thead>
                  <tr>
                    <th scope="col">ผู้เล่น</th>
                    {Array.from({ length: totalSets }, (_, idx) => idx + 1).map(
                      (setNum) => (
                        <th
                          key={setNum}
                          scope="col"
                          className={
                            setNum === game.competition?.set
                              ? 'is-current-set'
                              : undefined
                          }
                        >
                          เซ็ต {setNum}
                        </th>
                      )
                    )}
                    <th scope="col">รวมรอบ</th>
                    <th scope="col">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {[...game.players]
                    .sort((a, b) => b.roundScore - a.roundScore || b.score - a.score)
                    .map((p) => {
                      const isWinner =
                        roundComplete &&
                        roundWinners.some((w) => w.id === p.id);
                      return (
                        <tr
                          key={p.id}
                          className={isWinner ? 'is-round-winner' : undefined}
                        >
                          <th scope="row">{p.name}</th>
                          {Array.from(
                            { length: totalSets },
                            (_, idx) => idx + 1
                          ).map((setNum) => {
                            const doneSet =
                              game.competition?.completedSets?.find(
                                (s) => s.number === setNum
                              );
                            const pts = doneSet
                              ? (doneSet.points[p.id] ?? 0)
                              : null;
                            return (
                              <td
                                key={setNum}
                                className={
                                  setNum === game.competition?.set
                                    ? 'is-current-set'
                                    : undefined
                                }
                              >
                                {pts === null ? '–' : pts}
                              </td>
                            );
                          })}
                          <td className="is-round-total">{p.roundScore}</td>
                          <td className="is-grand-total">{p.score}</td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        <RoundReview game={game} busy={busy} send={send} />
      </section>

      <aside className="history-panel" inert={Boolean(game.continuation || game.startCountdown)}>
        <div className="panel-heading">
          <h2>
            <RotateCcw size={16} aria-hidden="true" /> คำที่รีเซ็ต
          </h2>
          <span className="count-pill">{game.events.length}</span>
        </div>

        {game.events.length === 0 ? (
          <div className="empty-resets">
            <div aria-hidden="true">
              <Link2 size={24} />
            </div>
            <strong>สายคำยังไปได้สวย</strong>
          </div>
        ) : (
          <div className="reset-history">
            {[...game.events].reverse().map((event) => (
              <article key={event.id}>
                <div className="reset-meta">
                  <span>
                    {event.reason === 'duplicate'
                      ? event.duplicateKind === 'word'
                        ? 'คำเต็มซ้ำ'
                        : 'พยางค์ซ้ำ'
                      : event.reason === 'not_noun'
                        ? 'ไม่ผ่านคำนาม'
                        : 'ผู้เล่นตัดสิน'}
                  </span>
                  <time>
                    {new Date(event.at).toLocaleTimeString('th-TH', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </time>
                </div>
                <strong>
                  {event.playerName}: {event.word}
                </strong>
                <p>
                  {event.reason === 'duplicate' ? (
                    <>
                      ซ้ำ “{event.previous}”
                      {event.previousPlayerName && (
                        <>
                          {' '}
                          ({event.previousPlayerName}
                          {event.previousTurn === 0
                            ? ' คำตั้งต้น'
                            : ` ตาที่ ${event.previousTurn}`}
                          )
                        </>
                      )}
                      {event.duplicateKind !== 'word' && (
                        <>
                          <br />
                          <b>{event.syllables.join(' / ')}</b>
                        </>
                      )}
                    </>
                  ) : event.reason === 'not_noun' ? (
                    event.explanation
                  ) : (
                    'เจ้าของห้องยกเลิกคำนี้'
                  )}
                </p>
                {event.appealed && (
                  <span className="appealed-label">ทบทวนและรับรองแล้ว</span>
                )}
                {event.reusable.length > 0 ? (
                  <>
                    <small>นำกลับมาใช้ได้</small>
                    <div className="reusable-chips">
                      {event.reusable.map((word, i) => (
                        <span key={i}>{word.text}</span>
                      ))}
                    </div>
                  </>
                ) : (
                  <small>ยังไม่มีคำต่อท้าย</small>
                )}
              </article>
            ))}
          </div>
        )}

        {Boolean(game.releasedWords?.length) && (
          <div className="reset-history">
            <h3>คำที่พักไว้ ใช้ใหม่ได้</h3>
            <div className="reusable-chips">
              {game.releasedWords!.map((w, i) => (
                <span key={i}>{w.text}</span>
              ))}
            </div>
          </div>
        )}

      </aside>
    </main>
  );
}
