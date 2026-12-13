import { finishRound } from './game.ts';
import type { Game } from './game.ts';
import { playingIds, award } from './competition.ts';

export type Challenge = {
  id: string;
  wordId: string;
  ownerId: string;
  challengerId: string;
  previous: string;
  word: string;
  phase: 'owner' | 'challenger' | 'vote' | 'judging' | 'resolved' | 'cancelled';
  deadline: number | null;
  remainingMs: number | null;
  opening: string;
  ownerArgument: string;
  challengerArgument: string;
  readyIds?: string[];
  voterIds: string[];
  votes: Record<string, boolean>;
  result?: {
    connected: boolean;
    winnerId: string;
    loserId: string;
    by: 'vote' | 'model';
    reason: string;
  };
};

export function argumentText(input: unknown, required = false) {
  if (
    typeof input !== 'string' ||
    input.length > 1000 ||
    /[\u0000-\u001f\u007f]/.test(input)
  ) {
    throw new Error('คำอธิบายต้องไม่เกิน 1,000 ตัวอักษรและอยู่ในบรรทัดเดียว');
  }
  const text = input.trim();
  if (required && !text) throw new Error('อธิบายก่อนว่าคำไม่เชื่อมกันอย่างไร');
  return text;
}

export function openChallenge(
  game: Game,
  actorId: string,
  wordId: string,
  turn: number,
  reason: unknown,
  now: number
) {
  if (game.status !== 'playing' || game.turnNumber !== turn) {
    throw new Error('ตาเปลี่ยนแล้ว กรุณาตรวจคำล่าสุด');
  }
  if (game.challenge && !['resolved', 'cancelled'].includes(game.challenge.phase)) {
    throw new Error('มีชาเลนจ์ที่ยังไม่จบ');
  }
  const active = playingIds(game);
  const word = game.chain.at(-1);
  const previous = game.chain.at(-2);
  if (active.length < 3) {
    throw new Error('ชาเลนจ์ต้องมีผู้เล่นที่ยังอยู่ในเซ็ตอย่างน้อย 3 คน');
  }
  if (
    !active.includes(actorId) ||
    actorId === game.players[game.turnIndex].id ||
    actorId === word?.playerId
  ) {
    throw new Error('คนที่เล่นตาปัจจุบัน เจ้าของคำ และคนที่ตกรอบแล้ว ชาเลนจ์ไม่ได้');
  }
  if (
    !word ||
    !previous ||
    word.id !== wordId ||
    !word.playerId ||
    !active.includes(word.playerId) ||
    (word.phaseId && word.phaseId !== game.roundId)
  ) {
    throw new Error('ชาเลนจ์ได้เฉพาะคำล่าสุดที่ส่งในช่วงนี้ของผู้เล่นที่ยังอยู่');
  }
  game.challenge = {
    id: crypto.randomUUID(),
    wordId,
    ownerId: word.playerId,
    challengerId: actorId,
    previous: previous.text,
    word: word.text,
    phase: 'owner',
    deadline: null,
    remainingMs:
      game.deadline === null ? null : Math.max(0, game.deadline - now),
    opening: argumentText(reason, true),
    ownerArgument: '',
    challengerArgument: '',
    readyIds: [],
    voterIds: active.filter((id) => id !== actorId && id !== word.playerId),
    votes: {},
  };
  game.deadline = null;
  game.turnNumber++;
}

export function resolveChallenge(
  game: Game,
  connected: boolean,
  by: 'vote' | 'model',
  reason: string,
  now: number
) {
  const c = game.challenge;
  if (!c || game.status !== 'playing' || !['vote', 'judging'].includes(c.phase)) {
    return;
  }
  const winnerId = connected ? c.ownerId : c.challengerId;
  const loserId = connected ? c.challengerId : c.ownerId;
  c.phase = 'resolved';
  c.deadline = null;
  c.result = { connected, winnerId, loserId, by, reason };
  award(game, [winnerId], 2);
  finishRound(game, loserId, 'challenge', now);
}

function finishVote(game: Game, now: number) {
  const c = game.challenge!;
  const votes = Object.values(c.votes);
  const yes = votes.filter(Boolean).length;
  const no = votes.length - yes;
  if (yes === no) {
    const reason =
      votes.length === 0
        ? 'ไม่มีผู้โหวต ให้ถือว่าคำเชื่อมกัน'
        : `เสียงเท่ากัน (${yes} ต่อ ${no}) ให้ถือว่าคำเชื่อมกัน`;
    resolveChallenge(game, true, 'vote', reason, now);
  } else {
    resolveChallenge(
      game,
      yes > no,
      'vote',
      `เชื่อม ${yes} เสียง · ไม่เชื่อม ${no} เสียง`,
      now
    );
  }
}

export function advanceChallenge(game: Game, now: number): boolean {
  const c = game.challenge;
  if (!c || game.status !== 'playing' || c.deadline === null || now < c.deadline) {
    return false;
  }
  c.deadline = null;
  return true;
}

export function debate(
  game: Game,
  actorId: string,
  text: unknown,
  finish: boolean,
  _now: number
) {
  const c = game.challenge;
  if (!c || game.status !== 'playing') {
    throw new Error('ไม่มีชาเลนจ์ที่กำลังดีเบต');
  }
  const owner = c.phase === 'owner';
  if (
    !['owner', 'challenger'].includes(c.phase) ||
    actorId !== (owner ? c.ownerId : c.challengerId)
  ) {
    throw new Error('ยังไม่ถึงช่วงพูดของคุณ');
  }
  const argument = argumentText(text);
  if (owner) c.ownerArgument = argument;
  else c.challengerArgument = argument;

  if (finish) {
    c.readyIds ??= [];
    if (!c.readyIds.includes(actorId)) c.readyIds.push(actorId);
    c.phase = owner ? 'challenger' : 'vote';
    c.deadline = null;
  }
}

export function readyToVote(game: Game, actorId: string, force = false) {
  const c = game.challenge;
  if (!c || game.status !== 'playing') {
    throw new Error('ไม่มีชาเลนจ์ที่กำลังดำเนินอยู่');
  }
  if (!['owner', 'challenger'].includes(c.phase)) {
    throw new Error('เข้าสู่ช่วงโหวตแล้ว');
  }
  const active = playingIds(game);
  if (!active.includes(actorId)) {
    throw new Error('ผู้เล่นที่ตกรอบแล้วกดพร้อมโหวตไม่ได้');
  }
  c.readyIds ??= [];
  if (!c.readyIds.includes(actorId)) {
    c.readyIds.push(actorId);
  }
  const bothDebatersReady =
    c.readyIds.includes(c.ownerId) && c.readyIds.includes(c.challengerId);
  if (force || game.mode === 'shared' || bothDebatersReady) {
    c.phase = 'vote';
    c.deadline = null;
  } else if (c.phase === 'owner' && actorId === c.ownerId) {
    c.phase = 'challenger';
    c.deadline = null;
  } else if (c.phase === 'challenger' && actorId === c.challengerId) {
    c.phase = 'vote';
    c.deadline = null;
  }
}

export function castVote(
  game: Game,
  actorId: string,
  connected: unknown,
  now: number
) {
  const c = game.challenge;
  if (!c || game.status !== 'playing' || c.phase !== 'vote') {
    throw new Error('ยังไม่เปิดโหวตหรือปิดโหวตแล้ว');
  }
  if (!c.voterIds.includes(actorId) || typeof connected !== 'boolean') {
    throw new Error('เฉพาะผู้เล่นที่เหลือซึ่งไม่ได้ดีเบตเท่านั้นที่โหวตได้');
  }
  c.votes[actorId] = connected;
  if (c.voterIds.every((id) => Object.hasOwn(c.votes, id))) {
    finishVote(game, now);
  }
}
