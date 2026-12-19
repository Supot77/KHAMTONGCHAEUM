'use client';
import { useState } from 'react';
import { Check, MessageSquareText, UserRound } from 'lucide-react';
import { Dialog } from './dialog';
import type { PublicGame } from '@/lib/game';

export type MeaningPrompt = NonNullable<PublicGame['meaningPrompts']>[number];

const CATEGORY_TH: Record<string, string> = {
  noun: 'คำนาม',
  verb: 'คำกริยา',
  adjective: 'คำคุณศัพท์',
  adverb: 'คำวิเศษณ์',
  sentence: 'ประโยค',
  phrase: 'วลี',
  other: 'ประเภทอื่น',
  uncertain: 'ยังไม่แน่ใจ',
};

const NOUN_TH: Record<string, string> = {
  common: 'นามทั่วไป',
  proper: 'ชื่อเฉพาะ',
  person: 'ชื่อคน',
  nominalized: 'อาการนาม',
  song: 'ชื่อเพลง',
  movie: 'ภาพยนตร์',
  series: 'ซีรีส์',
  none: '',
};

type Props = {
  prompt: MeaningPrompt;
  ownerName: string;
  busy: boolean;
  onSelect: (optionIndex: number) => Promise<boolean>;
  onExplain: (input: { explanation: string; asPersonName: boolean }) => Promise<boolean>;
  onClose: () => void;
};

export function MeaningPromptDialog({
  prompt,
  ownerName,
  busy,
  onSelect,
  onExplain,
  onClose,
}: Props) {
  const [mode, setMode] = useState<'pick' | 'explain'>('pick');
  const [explanation, setExplanation] = useState('');
  const [asPersonName, setAsPersonName] = useState(false);
  const [localError, setLocalError] = useState('');

  async function handleExplain(e: React.FormEvent) {
    e.preventDefault();
    const clean = explanation.trim();
    if (!clean || busy) {
      setLocalError('กรุณาอธิบายความหมายเพิ่มเติมก่อนส่ง');
      return;
    }
    setLocalError('');
    await onExplain({ explanation: clean, asPersonName });
  }

  return (
    <Dialog title="เลือกความหมายของคำ" onClose={onClose}>
      <p className="dialog-intro">
        คำว่า <strong>“{prompt.text}”</strong> (คำของ {ownerName})
        มีได้หลายความหมายในฐานข้อมูล คุณหมายถึงความหมายไหน?
      </p>

      {mode === 'pick' ? (
        <>
          <div className="meaning-options" role="group" aria-label="ตัวเลือกความหมาย">
            {prompt.options.map((opt) => {
              const typeText =
                opt.category === 'noun' && opt.nounType !== 'none'
                  ? `${CATEGORY_TH[opt.category]} · ${NOUN_TH[opt.nounType]}`
                  : CATEGORY_TH[opt.category] ?? opt.category;
              return (
                <button
                  key={opt.index}
                  type="button"
                  className={`meaning-option ${opt.valid ? 'is-valid' : 'is-invalid'}`}
                  disabled={busy}
                  onClick={() => void onSelect(opt.index)}
                >
                  <div className="meaning-option-head">
                    <span className="meaning-option-badge">
                      {opt.nounType === 'person' && <UserRound size={14} aria-hidden="true" />}
                      {typeText}
                    </span>
                    <span className={`meaning-verdict-pill ${opt.valid ? 'is-ok' : 'is-no'}`}>
                      {opt.valid ? (
                        <>
                          <Check size={13} aria-hidden="true" /> ใช้ได้
                        </>
                      ) : (
                        'ไม่ใช่คำนาม'
                      )}
                    </span>
                  </div>
                  <strong>{opt.meaning}</strong>
                  {opt.titleContext && <small>{opt.titleContext}</small>}
                </button>
              );
            })}
          </div>
          <div className="dialog-actions spelling-actions">
            <button type="button" className="button subtle" disabled={busy} onClick={onClose}>
              ปิด
            </button>
            <button
              type="button"
              className="button subtle"
              disabled={busy}
              onClick={() => {
                setMode('explain');
                setLocalError('');
              }}
            >
              <MessageSquareText size={16} aria-hidden="true" /> เพิ่มความหมายอื่น / ชื่อคน
            </button>
          </div>
        </>
      ) : (
        <form onSubmit={(e) => void handleExplain(e)}>
          <label className="manual-option">
            <input
              type="checkbox"
              checked={asPersonName}
              onChange={(e) => setAsPersonName(e.target.checked)}
              disabled={busy}
            />
            <span>เป็นชื่อคน / ชื่อเล่น</span>
          </label>
          <label className="field-label">
            อธิบายความหมายที่ต้องการสำหรับ “{prompt.text}”
            <textarea
              value={explanation}
              onChange={(e) => setExplanation(e.target.value.replace(/[\r\n]+/g, ' '))}
              maxLength={500}
              rows={3}
              placeholder="เช่น เป็นชื่อเล่นคนไทย หรือชื่อบุคคลสำคัญ…"
              disabled={busy}
              autoFocus
            />
          </label>
          {localError && <p className="spelling-error">{localError}</p>}
          <div className="dialog-actions spelling-actions">
            <button type="button" className="button subtle" disabled={busy} onClick={() => setMode('pick')}>
              ย้อนกลับ
            </button>
            <button type="submit" className="button primary" disabled={busy || !explanation.trim()}>
              ส่งให้โมเดลตรวจและเก็บเพิ่ม
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
