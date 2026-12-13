import type { PublicGame } from './game.ts';

export type EliminationDescription = {
  title: string;
  detail: string | null;
};

/**
 * Formats a human-readable Thai explanation for why the current set elimination occurred.
 */
export function describeElimination(game: PublicGame): EliminationDescription | null {
  const result = game.result;
  if (!result) return null;

  const event =
    game.events.find((e) => e.playerId === result.loserId && e.at === result.at) ??
    game.events.at(-1);

  switch (result.reason) {
    case 'timeout':
      return { title: 'สาเหตุ: หมดเวลาคิดคำ', detail: null };
    case 'surrender':
      return { title: 'สาเหตุ: กดยอมแพ้', detail: null };
    case 'leave':
      return { title: 'สาเหตุ: ออกจากห้องระหว่างเล่น', detail: null };
    case 'pause':
      return { title: 'สาเหตุ: เจ้าของห้องพักตรวจคำจนจบเซ็ต', detail: null };
    case 'human':
      return {
        title: event
          ? `สาเหตุ: เจ้าของห้องตัดสินว่า “${event.word}” ไม่ผ่าน`
          : 'สาเหตุ: เจ้าของห้องตัดสินว่าไม่ผ่าน',
        detail: null,
      };
    case 'not_noun':
      return {
        title: event
          ? `สาเหตุ: “${event.word}” ไม่ผ่านกติกาคำนาม`
          : 'สาเหตุ: ไม่ผ่านกติกาคำนาม',
        detail: event?.explanation ?? null,
      };
    case 'duplicate': {
      if (!event) return { title: 'สาเหตุ: คำหรือพยางค์ซ้ำ', detail: null };
      const kind = event.duplicateKind === 'word' ? 'ใช้คำเต็มซ้ำกับ' : 'พยางค์ซ้ำกับ';
      const syllables =
        event.duplicateKind !== 'word' && event.syllables.length
          ? `ที่พยางค์ ${event.syllables.join(' / ')}`
          : '';
      const owner = event.previousPlayerName
        ? `${event.previousPlayerName}${
            event.previousTurn === 0
              ? ' (คำตั้งต้น)'
              : event.previousTurn !== undefined
                ? ` ตาที่ ${event.previousTurn}`
                : ''
          }`
        : '';
      const detail = [syllables, owner].filter(Boolean).join(' · ') || null;
      return {
        title: `สาเหตุ: “${event.word}” ${kind} “${event.previous}”`,
        detail,
      };
    }
    case 'challenge': {
      const c = game.challenge;
      if (!c?.result) {
        return { title: 'สาเหตุ: แพ้ชาเลนจ์ความเชื่อมโยง', detail: null };
      }
      const verdict = c.result.connected
        ? `ผลชาเลนจ์: “${c.previous} → ${c.word}” เชื่อมกัน (ผู้ชาเลนจ์ตกรอบ)`
        : `ผลชาเลนจ์: “${c.previous} → ${c.word}” ไม่เชื่อมกัน (เจ้าของคำตกรอบ)`;
      return {
        title: verdict,
        detail: c.result.reason || null,
      };
    }
  }
}
