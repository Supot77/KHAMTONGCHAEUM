'use client';
import { useState } from 'react';
import { Check, MessageSquareText, Sparkles } from 'lucide-react';
import { Dialog } from './dialog';
import type { PublicGame } from '@/lib/game';

export type SpellingPrompt = NonNullable<PublicGame['spellingPrompts']>[number];

type Props = {
  prompt: SpellingPrompt;
  ownerName: string;
  busy: boolean;
  onConfirm: (suggestedWord: string) => Promise<boolean>;
  onExplain: (explanation: string, options?: { asPersonName?: boolean; keepOriginalAsAlt?: boolean }) => Promise<boolean>;
  onClose: () => void;
};

export function SpellingPromptDialog({
  prompt,
  ownerName,
  busy,
  onConfirm,
  onExplain,
  onClose,
}: Props) {
  const [mode, setMode] = useState<'confirm' | 'explain'>('confirm');
  const [selected, setSelected] = useState(prompt.suggestions[0] ?? '');
  const [explanation, setExplanation] = useState('');
  const [asPersonName, setAsPersonName] = useState(false);
  const [keepOriginalAsAlt, setKeepOriginalAsAlt] = useState(false);
  const [localError, setLocalError] = useState('');

  async function handleConfirm() {
    if (!selected || busy) return;
    setLocalError('');
    await onConfirm(selected);
  }

  async function handleExplain(e: React.FormEvent) {
    e.preventDefault();
    const clean = explanation.trim();
    if (!clean || busy) {
      setLocalError('กรุณาอธิบายเพิ่มเติมก่อนส่ง');
      return;
    }
    setLocalError('');
    await onExplain(clean, { asPersonName, keepOriginalAsAlt });
  }

  return (
    <Dialog title="ตรวจสอบการสะกดคำ" onClose={onClose}>
      <p className="dialog-intro">
        คำว่า <strong>“{prompt.text}”</strong> (คำของ {ownerName})
        โมเดลพบว่าอาจสะกดไม่ถูกต้อง
      </p>

      <div className="spelling-question">
        <span className="spelling-question-label">
          <Sparkles size={16} aria-hidden="true" /> คุณหมายถึงคำนี้หรือไม่?
        </span>
        {prompt.suggestions.length > 1 ? (
          <div className="spelling-choices" role="radiogroup" aria-label="คำที่โมเดลแนะนำ">
            {prompt.suggestions.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                className={`spelling-word-chip ${selected === suggestion ? 'is-selected' : ''}`}
                disabled={busy}
                onClick={() => setSelected(suggestion)}
              >
                {suggestion}
              </button>
            ))}
          </div>
        ) : (
          <div className="spelling-target">“{selected}”</div>
        )}
        {prompt.reason && <p className="spelling-reason">{prompt.reason}</p>}
      </div>

      {mode === 'confirm' ? (
        <div className="dialog-actions spelling-actions">
          <button
            type="button"
            className="button subtle"
            disabled={busy}
            onClick={onClose}
          >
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
            <MessageSquareText size={16} aria-hidden="true" /> ไม่ใช่
          </button>
          <button
            type="button"
            className="button primary"
            disabled={busy || !selected}
            onClick={() => void handleConfirm()}
          >
            <Check size={16} aria-hidden="true" /> ยืนยัน ใช้คำว่า “{selected}”
          </button>
        </div>
      ) : (
        <form onSubmit={(e) => void handleExplain(e)}>
          <div className="spelling-person-opts">
            <label className="manual-option">
              <input
                type="checkbox"
                checked={asPersonName}
                onChange={(e) => setAsPersonName(e.target.checked)}
                disabled={busy}
              />
              <span>เป็นชื่อคน / ชื่อเล่น</span>
            </label>
            <label className="manual-option">
              <input
                type="checkbox"
                checked={keepOriginalAsAlt}
                onChange={(e) => setKeepOriginalAsAlt(e.target.checked)}
                disabled={busy}
              />
              <span>เก็บความหมายเดิมคู่กันในฐานคำ (2 ความหมาย)</span>
            </label>
          </div>
          <label className="field-label">
            อธิบายเพิ่มเติมเกี่ยวกับคำว่า “{prompt.text}”
            <textarea
              value={explanation}
              onChange={(e) =>
                setExplanation(e.target.value.replace(/[\r\n]+/g, ' '))
              }
              maxLength={500}
              rows={3}
              placeholder="เช่น เป็นชื่อคน / ชื่อเล่น คำทับศัพท์ หรือความหมายที่ต้องการใช้…"
              disabled={busy}
              autoFocus
            />
          </label>
          {localError && <p className="spelling-error">{localError}</p>}
          <div className="dialog-actions spelling-actions">
            <button
              type="button"
              className="button subtle"
              disabled={busy}
              onClick={onClose}
            >
              ปิด
            </button>
            <button
              type="button"
              className="button subtle"
              disabled={busy}
              onClick={() => {
                setMode('confirm');
                setLocalError('');
              }}
            >
              ย้อนกลับ
            </button>
            <button
              type="submit"
              className="button primary"
              disabled={busy || !explanation.trim()}
            >
              ส่งคำอธิบายให้โมเดลตรวจ
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
