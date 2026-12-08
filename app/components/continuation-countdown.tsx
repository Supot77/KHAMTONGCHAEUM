'use client';
import { describeElimination } from '@/lib/elimination-reason';
import { playerName } from '@/lib/player-name';
import type { PublicGame } from '@/lib/game';

export function ContinuationCountdown({
  game,
  now,
}: {
  game: PublicGame;
  now: number;
}) {
  const start = game.startCountdown;
  const next = game.continuation;
  if (!start && !next) return null;

  const name = (id: string) => playerName(game, id);

  if (start) {
    const seconds = Math.max(0, Math.ceil((start.at - now) / 1000));
    return (
      <div className="continuation-backdrop">
        <section
          className="continuation-card"
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          <p className="continuation-ready">เตรียมตัวเริ่มเกม</p>
          <h2>
            กำลังจะเริ่มเซ็ต {game.competition?.set ?? 1}/{game.setsPerRound ?? 5}
          </h2>
          <div
            key={seconds}
            className="continuation-number"
            aria-label={seconds ? `เริ่มใน ${seconds} วินาที` : 'กำลังเริ่ม'}
          >
            {seconds || 'เริ่ม'}
          </div>
          <p className="continuation-starter">
            {game.randomStarter ? 'สุ่มได้ ' : 'เริ่มที่ '}
            <strong>{name(start.starterId)}</strong>
          </p>
          <p className="continuation-word">เตรียมเชื่อมคำแรกพร้อมกัน</p>
          <small>
            {game.players.filter((p) => p.active).length} คน ·{' '}
            {game.turnSeconds ? `${game.turnSeconds} วินาที/ตา` : 'ไม่จับเวลา'}
          </small>
        </section>
      </div>
    );
  }

  const seconds = Math.max(0, Math.ceil((next!.at - now) / 1000));
  const reason = describeElimination(game);

  return (
    <div className="continuation-backdrop">
      <section
        className="continuation-card"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        <p className="continuation-out">{name(next!.loserId)} ตกรอบจากเซ็ตนี้</p>
        {reason && (
          <div className="continuation-reason">
            <strong>{reason.title}</strong>
            {reason.detail && <p>{reason.detail}</p>}
          </div>
        )}
        <h2>คนที่เหลือ เตรียมเชื่อมต่อ</h2>
        <div
          key={seconds}
          className="continuation-number"
          aria-label={seconds ? `เริ่มใน ${seconds} วินาที` : 'กำลังเริ่ม'}
        >
          {seconds || 'เริ่ม'}
        </div>
        <p className="continuation-starter">
          เริ่มที่ <strong>{name(next!.starterId)}</strong>
        </p>
        <p className="continuation-word">
          ต่อจาก <b>“{next!.word}”</b>
        </p>
        <small>
          เซ็ต {game.competition?.set ?? 1}/{game.setsPerRound ?? 5} · เหลือ{' '}
          {game.players.filter((p) => p.active).length} คน
        </small>
      </section>
    </div>
  );
}
