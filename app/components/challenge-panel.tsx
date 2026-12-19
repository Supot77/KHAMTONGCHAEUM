'use client';
import { useEffect, useState } from 'react';
import { Flag, MessageCircle, Vote, CheckCircle2 } from 'lucide-react';
import { playerName } from '@/lib/player-name';
import type { PublicGame } from '@/lib/game';

type Props = {
  game: PublicGame;
  busy: boolean;
  now: number;
  send: (action: string, payload?: Record<string, unknown>) => Promise<boolean>;
};

export function ChallengePanel({ game, busy, send }: Props) {
  const challenge = game.challenge;
  const last = game.chain.at(-1);
  const shared = game.mode === 'shared' && game.isHost;
  const eligible = game.players.filter(
    (p) =>
      p.active &&
      p.id !== last?.playerId &&
      p.id !== game.players[game.turnIndex]?.id
  );
  const [actor, setActor] = useState('');
  const [reason, setReason] = useState('');
  const [argument, setArgument] = useState('');
  const [voteActor, setVoteActor] = useState('');

  useEffect(() => {
    setArgument('');
  }, [challenge?.id, challenge?.phase]);

  const actorId = shared
    ? eligible.some((p) => p.id === actor)
      ? actor
      : eligible[0]?.id
    : game.youId;
  const name = (id: string) => playerName(game, id);

  if (challenge) {
    const speaker =
      challenge.phase === 'owner' ? challenge.ownerId : challenge.challengerId;
    const isDebating = ['owner', 'challenger'].includes(challenge.phase);
    const canSpeak =
      game.status === 'playing' &&
      isDebating &&
      (shared || game.youId === speaker);
    const readyIds = challenge.readyIds ?? [];
    const youReady = readyIds.includes(game.youId);
    const canPressReady =
      game.status === 'playing' &&
      isDebating &&
      (shared || game.isHost || (!youReady && game.players.some((p) => p.active && p.id === game.youId)));
    const voters = game.players.filter((p) => challenge.voterIds.includes(p.id));
    const voterId = shared
      ? voters.some((p) => p.id === voteActor)
        ? voteActor
        : (voters.find((p) => !challenge.votedIds.includes(p.id))?.id ??
          voters[0]?.id)
      : game.youId;

    return (
      <section
        className={`challenge-panel ${isDebating || challenge.phase === 'vote' ? 'is-mode-active' : ''}`}
        aria-label="โหมดชาเลนจ์คำเชื่อม"
      >
        <div className="panel-heading">
          <h2>
            <MessageCircle size={18} aria-hidden="true" /> โหมดชาเลนจ์
          </h2>
          <span className="challenge-mode-badge">
            {challenge.phase === 'vote'
              ? 'กำลังโหวต · ไม่จำกัดเวลา'
              : isDebating
                ? 'คุยและกดพร้อมโหวต · ไม่จำกัดเวลา'
                : challenge.phase === 'cancelled'
                  ? 'ยุติแล้ว'
                  : 'ตัดสินแล้ว'}
          </span>
        </div>

        <p className="challenge-pair">
          <strong>{challenge.previous}</strong>
          <span aria-hidden="true">→</span>
          <strong>{challenge.word}</strong>
        </p>

        <p>
          <b>{name(challenge.challengerId)}:</b> {challenge.opening}
        </p>
        {challenge.ownerArgument && (
          <p>
            <b>{name(challenge.ownerId)}:</b> {challenge.ownerArgument}
          </p>
        )}
        {challenge.challengerArgument && (
          <p>
            <b>{name(challenge.challengerId)} โต้แย้ง:</b>{' '}
            {challenge.challengerArgument}
          </p>
        )}

        {isDebating && (
          <div className="challenge-debate-box">
            <p className="challenge-phase">
              ช่วงคุยกันระหว่าง {name(challenge.ownerId)} กับ{' '}
              {name(challenge.challengerId)} (ไม่จำกัดเวลา)
            </p>
            {canSpeak && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void send('debate', {
                    challengeId: challenge.id,
                    actorId: speaker,
                    text: argument,
                    finish: true,
                  });
                  setArgument('');
                }}
              >
                <label className="field-label">
                  คำชี้แจงของ {name(speaker)} (ไม่บังคับ)
                  <textarea
                    key={`${challenge.id}:${challenge.phase}`}
                    value={argument}
                    onChange={(e) =>
                      setArgument(e.target.value.replace(/[\r\n]/g, ' '))
                    }
                    maxLength={1000}
                    placeholder="อธิบายว่าคำสองคำเชื่อมกันหรือไม่ อย่างไร"
                  />
                </label>
                {argument.trim() && (
                  <div className="challenge-actions">
                    <button
                      className="button subtle"
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        send('debate', {
                          challengeId: challenge.id,
                          actorId: speaker,
                          text: argument,
                          finish: false,
                        })
                      }
                    >
                      บันทึกคำชี้แจง
                    </button>
                    <button className="button primary" disabled={busy} type="submit">
                      ส่งคำชี้แจงและพร้อมโหวต
                    </button>
                  </div>
                )}
              </form>
            )}
            <div className="challenge-actions">
              {canPressReady ? (
                <button
                  type="button"
                  className="button primary"
                  disabled={busy}
                  onClick={() =>
                    send('readyVote', {
                      challengeId: challenge.id,
                      actorId: shared ? speaker : game.youId,
                    })
                  }
                >
                  <CheckCircle2 size={18} aria-hidden="true" />
                  {shared
                    ? 'พร้อมโหวต · เปิดให้เพื่อนโหวต'
                    : game.isHost
                      ? 'เปิดช่วงโหวตเลย'
                      : 'พร้อมโหวต'}
                </button>
              ) : (
                youReady && (
                  <span className="challenge-ready-note">
                    <CheckCircle2 size={16} aria-hidden="true" />{' '}
                    คุณกดพร้อมโหวตแล้ว รออีกฝ่ายหรือเจ้าของห้องเปิดโหวต
                  </span>
                )
              )}
            </div>
          </div>
        )}

        {challenge.phase === 'vote' && (
          <div className="challenge-vote-box">
            <p className="challenge-phase">
              <Vote size={18} aria-hidden="true" /> ผู้เล่นที่เหลือโหวตตัดสิน (
              {challenge.votesCast}/{challenge.voterIds.length} คน)
            </p>
            {(() => {
              const awaiting = voters.filter((p) => !challenge.votedIds.includes(p.id));
              return awaiting.length > 0 ? (
                <p className="challenge-awaiting">
                  กำลังรอ: {awaiting.map((p) => p.name).join(', ')}
                </p>
              ) : null;
            })()}
            {shared && (
              <label className="field-label">
                ผู้โหวต
                <select
                  value={voterId}
                  onChange={(e) => setVoteActor(e.target.value)}
                >
                  {voters.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {challenge.votedIds.includes(p.id) ? ' (โหวตแล้ว)' : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {shared || challenge.voterIds.includes(game.youId) ? (
              <>
                {!shared && challenge.youVote !== null && (
                  <p className="challenge-ready-note" role="status">
                    <CheckCircle2 size={16} aria-hidden="true" /> คุณโหวตแล้ว:{' '}
                    <strong>{challenge.youVote ? 'เชื่อมกัน' : 'ไม่เชื่อมกัน'}</strong>{' '}
                    (เปลี่ยนใจได้ก่อนโหวตครบ)
                  </p>
                )}
                <div className="challenge-actions">
                  <button
                    type="button"
                    className={`button ${!shared && challenge.youVote === true ? 'primary' : shared ? 'primary' : 'subtle'}`}
                    aria-pressed={!shared ? challenge.youVote === true : undefined}
                    disabled={busy}
                    onClick={() =>
                      send('vote', {
                        challengeId: challenge.id,
                        actorId: voterId,
                        connected: true,
                      })
                    }
                  >
                    เชื่อมกัน
                  </button>
                  <button
                    type="button"
                    className={`button ${!shared && challenge.youVote === false ? 'primary' : 'subtle'}`}
                    aria-pressed={!shared ? challenge.youVote === false : undefined}
                    disabled={busy}
                    onClick={() =>
                      send('vote', {
                        challengeId: challenge.id,
                        actorId: voterId,
                        connected: false,
                      })
                    }
                  >
                    ไม่เชื่อมกัน
                  </button>
                </div>
              </>
            ) : (
              <p>รอเพื่อนที่เหลือโหวตตัดสิน</p>
            )}
          </div>
        )}

        {challenge.result && (
          <div className="challenge-result">
            <strong>
              {challenge.result.connected ? 'คำเชื่อมกัน' : 'คำไม่เชื่อมกัน'} ·{' '}
              {name(challenge.result.winnerId)} ได้ 2 แต้ม
            </strong>
            <p>{challenge.result.reason}</p>
          </div>
        )}

        {challenge.phase === 'cancelled' && (
          <p>ยุติชาเลนจ์เนื่องจากมีผลแพ้อื่นของช่วงนี้</p>
        )}
      </section>
    );
  }

  if (
    game.status !== 'playing' ||
    game.players.filter((p) => p.active).length < 3 ||
    !last?.playerId ||
    (last.phaseId && last.phaseId !== game.roundId) ||
    !eligible.some((p) => p.id === actorId)
  ) {
    return null;
  }

  return (
    <details className="challenge-open">
      <summary>
        <span className="challenge-open-label">
          <Flag size={18} aria-hidden="true" />
          <span>
            <strong>สงสัยว่า “{last.text}” ไม่เชื่อมกัน?</strong>
            <small>กดเพื่อท้าความเชื่อมโยง</small>
          </span>
        </span>
        <span className="challenge-trigger-pill">ชาเลนจ์คำนี้</span>
      </summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send('challenge', {
            actorId,
            wordId: last.id,
            turn: game.turnNumber,
            reason,
          });
        }}
      >
        {shared && (
          <label className="field-label">
            ผู้ชาเลนจ์
            <select value={actorId} onChange={(e) => setActor(e.target.value)}>
              {eligible.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field-label">
          คำสองคำไม่เชื่อมกันอย่างไร?
          <textarea
            required
            value={reason}
            onChange={(e) => setReason(e.target.value.replace(/[\r\n]/g, ' '))}
            maxLength={1000}
          />
        </label>
        <button
          className="button subtle"
          type="submit"
          disabled={busy || !reason.trim()}
        >
          เข้าโหมดชาเลนจ์
        </button>
      </form>
    </details>
  );
}
