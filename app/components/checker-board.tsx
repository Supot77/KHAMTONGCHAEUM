'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  ArrowUpRight,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCheck,
  HelpCircle,
  Link2,
  LoaderCircle,
  Pencil,
  Plus,
  RotateCcw,
  Send,
  Settings2,
  Shuffle,
  Sparkles,
  Trash2,
  Undo2,
  User,
  X,
} from 'lucide-react';
import {
  appendCheckerWord,
  applyCheckerAnalyses,
  applyCheckerSpellingExplanation,
  checkerStatusLabel,
  checkerWordsNeedingCheck,
  confirmCheckerSpelling,
  createSeedItem,
  editCheckerItem,
  evaluateCheckerChain,
  isCheckerSpellingPrompt,
  markCheckerWordsAnalyzing,
  markCheckerWordsError,
  overrideCheckerItem,
  removeCheckerItem,
  retryCheckerErrorWords,
  undoLastCheckerItem,
} from '@/lib/checker';
import type { CheckerItem } from '@/lib/checker';
import { normalize, validateSyllables } from '@/lib/game';
import type { WordAnalysis } from '@/lib/word-analysis';
import { Dialog } from './dialog';
import { SpellingPromptDialog } from './spelling-prompt-dialog';

const STORAGE_KEY = 'khamtongchaeum-checker-v1';
export const CHECKER_INIT_KEY = 'khamtongchaeum-checker-init-v1';

type StoredCheckerState = {
  roundNumber: number;
  manualMode: boolean;
  items: CheckerItem[];
};

type ProviderStatus = {
  configured: boolean;
  model: string;
};

type CheckerApiResponse = {
  word?: { text: string; analysis: WordAnalysis };
  analyses?: Record<string, WordAnalysis>;
  analysis?: WordAnalysis | null;
  unresolved?: string[];
  error?: string | null;
  retryAfter?: number;
  configured?: boolean;
  model?: string;
};

type InitPayload = {
  startType: 'blank' | 'random' | 'custom';
  seedText?: string;
  manualMode?: boolean;
};

const EMPTY_STATE: StoredCheckerState = {
  roundNumber: 1,
  manualMode: false,
  items: [],
};

async function checkerRequest(
  payload: Record<string, unknown>,
  timeoutMs = 15000
): Promise<CheckerApiResponse> {
  const response = await fetch('/api/checker', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = (await response.json()) as CheckerApiResponse & { error?: string };
  if (!response.ok) {
    throw new Error(data.error ?? 'เชื่อมต่อระบบตรวจคำไม่ได้ กรุณาลองใหม่');
  }
  return data;
}

function formatNumberLabel(item: CheckerItem): string {
  return item.isSeed ? 'คำตั้งต้น' : `#${item.playNumber}`;
}

function describeCheckerRejection(item: CheckerItem): string {
  if (item.status === 'duplicate') {
    if (item.duplicateKind === 'word') {
      const who = item.matchedSpeaker ? ` (${item.matchedSpeaker})` : '';
      const targetNum =
        item.matchedPlayNumber === 0
          ? 'คำตั้งต้น'
          : `คำที่ #${item.matchedPlayNumber}`;
      return `ใช้คำเต็มซ้ำกับ ${targetNum} “${item.matchedText}”${who}`;
    }
    const who = item.matchedSpeaker ? ` (${item.matchedSpeaker})` : '';
    const targetNum =
      item.matchedPlayNumber === 0
        ? 'คำตั้งต้น'
        : `คำที่ #${item.matchedPlayNumber}`;
    return `พยางค์ซ้ำกับ ${targetNum} “${item.matchedText}”${who} ที่พยางค์ ${item.repeated.join(' / ')}`;
  }
  if (item.status === 'not_noun') {
    const suggestions = item.analysis?.suggestions?.length
      ? ` · ลองใช้ ${item.analysis.suggestions.join(' / ')}`
      : '';
    return `${item.analysis?.reason || 'ไม่ใช่คำนามตามกติกา'}${suggestions}`;
  }
  return '';
}

export function CheckerBoard() {
  const [hydrated, setHydrated] = useState(false);
  const [state, setState] = useState<StoredCheckerState>(EMPTY_STATE);
  const [provider, setProvider] = useState<ProviderStatus | null>(null);
  const [wordInput, setWordInput] = useState('');
  const [speakerInput, setSpeakerInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [aiError, setAiError] = useState('');
  const [nextCheckAt, setNextCheckAt] = useState(0);
  const [dismissedAlertKey, setDismissedAlertKey] = useState('');
  const [modal, setModal] = useState<'rules' | 'setup' | 'newRound' | null>(null);
  const [customSeedInput, setCustomSeedInput] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editWordDraft, setEditWordDraft] = useState('');
  const [editSpeakerDraft, setEditSpeakerDraft] = useState('');
  const [editSyllablesDraft, setEditSyllablesDraft] = useState('');
  const [openSpellingId, setOpenSpellingId] = useState<string | null>(null);
  const [dismissedSpelling, setDismissedSpelling] = useState<Record<string, boolean>>({});
  const [newestFirst, setNewestFirst] = useState(false);
  const [filterMode, setFilterMode] = useState<'all' | 'active' | 'rejected'>('all');

  const wordInputRef = useRef<HTMLInputElement>(null);
  const analyzingRef = useRef(false);
  const manualModeRef = useRef(state.manualMode);
  manualModeRef.current = state.manualMode;
  const itemsRef = useRef(state.items);
  itemsRef.current = state.items;

  const refreshProvider = useCallback(async () => {
    try {
      const response = await fetch('/api/status', { cache: 'no-store' });
      if (response.ok) {
        setProvider((await response.json()) as ProviderStatus);
      }
    } catch {
      setProvider(null);
    }
  }, []);

  const startNewRoundWithRandom = useCallback(async (manualMode: boolean) => {
    setBusy(true);
    setError('');
    setAiError('');
    try {
      const res = await checkerRequest({ action: 'seed' });
      if (!res.word) throw new Error('สุ่มคำตั้งต้นไม่สำเร็จ');
      const seedItem = createSeedItem({
        text: res.word.text,
        analysis: res.word.analysis,
        manual: false,
      });
      setState((prev) => ({
        roundNumber: prev.items.length ? prev.roundNumber + 1 : prev.roundNumber,
        manualMode,
        items: [seedItem],
      }));
      setDismissedAlertKey('');
      setEditingId(null);
      setModal(null);
      wordInputRef.current?.focus();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'สุ่มคำตั้งต้นไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  }, []);

  // Load persisted checker state + optional Home handoff on mount.
  useEffect(() => {
    let loaded = EMPTY_STATE;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredCheckerState>;
        if (Array.isArray(parsed.items)) {
          loaded = {
            roundNumber:
              typeof parsed.roundNumber === 'number' && parsed.roundNumber >= 1
                ? parsed.roundNumber
                : 1,
            manualMode: Boolean(parsed.manualMode),
            items: parsed.items,
          };
        }
      }
    } catch {
      /* ignore blocked storage */
    }

    let init: InitPayload | null = null;
    try {
      const rawInit = sessionStorage.getItem(CHECKER_INIT_KEY);
      if (rawInit) {
        sessionStorage.removeItem(CHECKER_INIT_KEY);
        init = JSON.parse(rawInit) as InitPayload;
      }
    } catch {
      /* ignore blocked storage */
    }

    if (init) {
      const nextManual = Boolean(init.manualMode);
      if (init.startType === 'custom' && init.seedText?.trim()) {
        try {
          const seedItem = createSeedItem({
            text: init.seedText,
            manual: true,
          });
          setState({
            roundNumber: loaded.items.length ? loaded.roundNumber + 1 : loaded.roundNumber,
            manualMode: nextManual,
            items: [seedItem],
          });
        } catch {
          setState({
            roundNumber: loaded.items.length ? loaded.roundNumber + 1 : loaded.roundNumber,
            manualMode: nextManual,
            items: [],
          });
        }
      } else if (init.startType === 'random') {
        setState({
          roundNumber: loaded.items.length ? loaded.roundNumber + 1 : loaded.roundNumber,
          manualMode: nextManual,
          items: [],
        });
        void startNewRoundWithRandom(nextManual);
      } else {
        setState({
          roundNumber: loaded.items.length ? loaded.roundNumber + 1 : loaded.roundNumber,
          manualMode: nextManual,
          items: [],
        });
      }
    } else {
      setState(loaded);
    }

    setHydrated(true);
    void refreshProvider();
  }, [refreshProvider, startNewRoundWithRandom]);

  // Persist to localStorage whenever state changes after hydration.
  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* ignore storage quota/privacy mode */
    }
  }, [state, hydrated]);

  const evaluation = useMemo(
    () => evaluateCheckerChain(state.items, state.manualMode),
    [state.items, state.manualMode]
  );

  // Background AI analysis queue for uncached words.
  useEffect(() => {
    if (!hydrated || state.manualMode) return;
    const queued = checkerWordsNeedingCheck(evaluation.items, state.manualMode);
    if (!queued.length) return;
    if (analyzingRef.current) return;

    const delay = Math.max(0, nextCheckAt - Date.now());
    const timer = setTimeout(() => {
      if (analyzingRef.current) return;
      const currentQueued = checkerWordsNeedingCheck(state.items, state.manualMode);
      if (!currentQueued.length) return;
      const batch = currentQueued.slice(0, 6);

      analyzingRef.current = true;
      setState((prev) => ({
        ...prev,
        items: markCheckerWordsAnalyzing(prev.items, batch),
      }));

      void checkerRequest({ action: 'analyze', words: batch }, 55000)
        .then((res) => {
          const analyses = res.analyses ?? {};
          const unresolved = res.unresolved ?? [];
          setState((prev) => {
            let nextItems = applyCheckerAnalyses(
              prev.items,
              analyses,
              prev.manualMode
            ).items;
            if (unresolved.length) {
              nextItems = markCheckerWordsError(
                nextItems,
                unresolved,
                prev.manualMode
              ).items;
            }
            return { ...prev, items: nextItems };
          });
          if (res.error) {
            setAiError(res.error);
            setNextCheckAt(Date.now() + (res.retryAfter || 15000));
          } else {
            setAiError('');
            setNextCheckAt(0);
          }
        })
        .catch((err) => {
          const message =
            err instanceof Error ? err.message : 'ตรวจคำไม่ได้ชั่วคราว';
          setState((prev) => ({
            ...prev,
            items: markCheckerWordsError(prev.items, batch, prev.manualMode).items,
          }));
          setAiError(message);
          setNextCheckAt(Date.now() + 15000);
        })
        .finally(() => {
          analyzingRef.current = false;
        });
    }, delay);

    return () => clearTimeout(timer);
  }, [
    hydrated,
    state.items,
    state.manualMode,
    evaluation.items,
    nextCheckAt,
    provider?.configured,
  ]);

  const spellingPrompts = useMemo(
    () =>
      !state.manualMode
        ? evaluation.items.filter((i) => i.inChain && isCheckerSpellingPrompt(i))
        : [],
    [evaluation.items, state.manualMode]
  );

  const activeSpellingPrompt = useMemo(() => {
    const found =
      spellingPrompts.find((p) => p.id === openSpellingId) ??
      spellingPrompts.find((p) => !dismissedSpelling[`${p.id}:${p.text}`]) ??
      null;
    if (!found || !found.analysis) return null;
    return {
      item: found,
      prompt: {
        id: found.id,
        text: found.text,
        playerId: found.speaker || 'ผู้เล่น',
        playNumber: found.playNumber,
        reason: found.analysis.reason,
        suggestions: found.analysis.suggestions.filter(
          (s) => normalize(s) !== normalize(found.text)
        ),
        syllables: found.syllables,
      },
    };
  }, [spellingPrompts, openSpellingId, dismissedSpelling]);

  const uncertainItems = useMemo(
    () =>
      !state.manualMode
        ? evaluation.items.filter(
            (i) =>
              i.inChain &&
              i.status === 'review' &&
              !isCheckerSpellingPrompt(i)
          )
        : [],
    [evaluation.items, state.manualMode]
  );

  // Show prominent alert for the latest rejected word (if not dismissed).
  const latestRejected = useMemo(() => {
    const rejected = evaluation.items.filter((i) => !i.inChain);
    return rejected.at(-1) ?? null;
  }, [evaluation.items]);

  const alertKey = latestRejected
    ? `${latestRejected.id}:${latestRejected.status}:${latestRejected.text}`
    : '';
  const showAlert = Boolean(latestRejected && alertKey !== dismissedAlertKey);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!wordInput.trim() || busy) return;
    setError('');
    const submittedText = wordInput;
    const submittedSpeaker = speakerInput;

    let addedItemId = '';
    let addedWord = '';
    let isImmediateDuplicate = false;
    try {
      const { item, evaluation: nextEval } = appendCheckerWord(itemsRef.current, {
        text: submittedText,
        speaker: submittedSpeaker,
        manualMode: manualModeRef.current,
      });
      addedItemId = item.id;
      addedWord = item.text;
      isImmediateDuplicate = item.status === 'duplicate';
      itemsRef.current = nextEval.items;
      setState((prev) => ({ ...prev, items: nextEval.items }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'คำไม่ถูกต้อง');
      return;
    }

    setWordInput('');
    setSpeakerInput('');
    setDismissedAlertKey('');
    wordInputRef.current?.focus();

    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(10);
      } catch {
        /* ignore */
      }
    }

    // Fast dictionary lookup for instant feedback when cached (skip for immediate duplicates).
    if (!manualModeRef.current && addedWord && !isImmediateDuplicate) {
      try {
        const res = await checkerRequest(
          { action: 'lookup', words: [addedWord] },
          6000
        );
        if (res.analyses && Object.hasOwn(res.analyses, addedWord)) {
          const found = res.analyses[addedWord];
          setState((prev) => ({
            ...prev,
            items: applyCheckerAnalyses(
              prev.items,
              { [addedWord]: found },
              prev.manualMode,
              { [addedWord]: 'database' }
            ).items,
          }));
        }
      } catch {
        /* Ignore fast lookup failures; background analyzer / local word check handles it */
      }
    }
    void addedItemId;
  }

  function handleOverride(id: string) {
    setError('');
    setState((prev) => ({
      ...prev,
      items: overrideCheckerItem(prev.items, id, prev.manualMode).items,
    }));
  }

  function handleRemove(id: string) {
    setError('');
    if (editingId === id) setEditingId(null);
    setState((prev) => ({
      ...prev,
      items: removeCheckerItem(prev.items, id, prev.manualMode).items,
    }));
  }

  function handleUndo() {
    setError('');
    setEditingId(null);
    setState((prev) => ({
      ...prev,
      items: undoLastCheckerItem(prev.items, prev.manualMode).items,
    }));
    wordInputRef.current?.focus();
  }

  function startEdit(item: CheckerItem) {
    setEditingId(item.id);
    setEditWordDraft(item.text);
    setEditSpeakerDraft(item.speaker ?? '');
    setEditSyllablesDraft(item.syllables ? item.syllables.join(' / ') : '');
    setError('');
  }

  async function saveEdit(e: React.FormEvent, item: CheckerItem) {
    e.preventDefault();
    if (!editWordDraft.trim()) return;
    setError('');

    let parsedSyllables: string[] | undefined;
    if (editSyllablesDraft.trim()) {
      const parts = editSyllablesDraft
        .split('/')
        .map((s) => s.trim())
        .filter(Boolean);
      try {
        parsedSyllables = validateSyllables(editWordDraft.trim(), parts);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'ผลแบ่งพยางค์ไม่ตรงรูปเขียนเดิม'
        );
        return;
      }
    }

    let editedWord = '';
    try {
      setState((prev) => {
        const nextEval = editCheckerItem(
          prev.items,
          item.id,
          editWordDraft,
          prev.manualMode,
          editSpeakerDraft
        );
        const updatedItem = nextEval.items.find((x) => x.id === item.id);
        editedWord = updatedItem?.text ?? '';
        if (parsedSyllables && updatedItem) {
          return {
            ...prev,
            items: overrideCheckerItem(
              nextEval.items,
              item.id,
              prev.manualMode,
              parsedSyllables
            ).items,
          };
        }
        return { ...prev, items: nextEval.items };
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'แก้คำไม่สำเร็จ');
      return;
    }

    setEditingId(null);

    if (!manualModeRef.current && !parsedSyllables && editedWord) {
      try {
        const res = await checkerRequest(
          { action: 'lookup', words: [editedWord] },
          6000
        );
        if (res.analyses && Object.hasOwn(res.analyses, editedWord)) {
          setState((prev) => ({
            ...prev,
            items: applyCheckerAnalyses(
              prev.items,
              { [editedWord]: res.analyses![editedWord] },
              prev.manualMode,
              { [editedWord]: 'database' }
            ).items,
          }));
        }
      } catch {
        /* fallback to background analyzer */
      }
    }
  }

  async function handleConfirmSpelling(item: CheckerItem, suggestedWord: string) {
    setBusy(true);
    setError('');
    try {
      let cachedAnalysis: WordAnalysis | undefined;
      if (!state.manualMode) {
        try {
          const res = await checkerRequest(
            { action: 'lookup', words: [suggestedWord] },
            6000
          );
          cachedAnalysis = res.analyses?.[suggestedWord];
        } catch {
          /* ignore */
        }
      }
      setState((prev) => ({
        ...prev,
        items: confirmCheckerSpelling(
          prev.items,
          item.id,
          suggestedWord,
          prev.manualMode,
          cachedAnalysis
        ).items,
      }));
      setOpenSpellingId(null);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ยืนยันคำสะกดไม่สำเร็จ');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleExplainSpelling(item: CheckerItem, explanation: string) {
    if (!item.analysis) return false;
    setBusy(true);
    setError('');
    try {
      let revisedAnalysis: WordAnalysis | undefined;
      if (!state.manualMode && provider?.configured) {
        const res = await checkerRequest(
          {
            action: 'explainSpelling',
            word: item.text,
            original: item.analysis,
            explanation,
          },
          55000
        );
        if (res.analysis) revisedAnalysis = res.analysis;
      }
      setState((prev) => ({
        ...prev,
        items: applyCheckerSpellingExplanation(
          prev.items,
          item.id,
          explanation,
          revisedAnalysis,
          prev.manualMode
        ).items,
      }));
      setOpenSpellingId(null);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ส่งคำอธิบายไม่สำเร็จ');
      return false;
    } finally {
      setBusy(false);
    }
  }

  function startNewRoundBlank() {
    setError('');
    setAiError('');
    setEditingId(null);
    setDismissedAlertKey('');
    setState((prev) => ({
      ...prev,
      roundNumber: prev.items.length ? prev.roundNumber + 1 : prev.roundNumber,
      items: [],
    }));
    setModal(null);
    wordInputRef.current?.focus();
  }

  async function startNewRoundCustom(e: React.FormEvent) {
    e.preventDefault();
    if (!customSeedInput.trim()) return;
    setError('');
    setAiError('');
    try {
      const seedItem = createSeedItem({
        text: customSeedInput,
        manual: true,
      });
      setState((prev) => ({
        ...prev,
        roundNumber: prev.items.length ? prev.roundNumber + 1 : prev.roundNumber,
        items: [seedItem],
      }));
      setCustomSeedInput('');
      setEditingId(null);
      setDismissedAlertKey('');
      setModal(null);
      wordInputRef.current?.focus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'คำตั้งต้นไม่ถูกต้อง');
    }
  }

  const displayedItems = useMemo(() => {
    const filtered = evaluation.items.filter((item) => {
      if (filterMode === 'active') return item.inChain;
      if (filterMode === 'rejected') return !item.inChain;
      return true;
    });
    return newestFirst ? [...filtered].reverse() : filtered;
  }, [evaluation.items, filterMode, newestFirst]);

  const anchor = evaluation.activeAnchor;

  return (
    <div className="app-shell">
      <header className="site-header">
        <Link
          className="brand"
          href="/"
          aria-label="คำต้องเชื่อม หน้าแรก"
        >
          <span className="brand-mark" aria-hidden="true">
            <Link2 size={22} />
          </span>
          <span>
            คำต้อง<span className="violet">เชื่อม</span>
            <small>โหมดกรรมการตรวจคำซ้ำ</small>
          </span>
        </Link>
        <nav aria-label="เมนูหลัก">
          <Link className="nav-button" href="/">
            เล่นเกม
          </Link>
          <Link className="nav-button" href="/dictionary">
            <BookOpen size={17} aria-hidden="true" />
            <span>คลังคำ</span>
          </Link>
          <button
            type="button"
            className="nav-button"
            onClick={() => setModal('rules')}
          >
            <HelpCircle size={18} aria-hidden="true" />
            <span>วิธีใช้</span>
          </button>
          <button
            type="button"
            className="icon-button settings-button"
            onClick={() => setModal('setup')}
            aria-label="การตั้งค่าระบบตรวจคำ"
          >
            <Settings2 size={18} aria-hidden="true" />
          </button>
        </nav>
      </header>

      {error && (
        <div className="global-error" role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <span>{error}</span>
          <button
            type="button"
            className="icon-button"
            aria-label="ปิดข้อความผิดพลาด"
            onClick={() => setError('')}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      )}

      <main id="main-content" className="checker-layout">
        <section className="checker-top-panel" aria-label="ตั้งค่าและควบคุมโหมดตรวจคำซ้ำ">
          <div className="checker-toolbar-row">
            <div className="checker-round-info">
              <span className="live-chip">
                <ClipboardCheck size={15} aria-hidden="true" />
                รอบที่ {state.roundNumber}
              </span>
              <div className="checker-stats">
                <span>ในสาย {evaluation.activeCount} คำ</span>
                <span>ไม่ผ่าน {evaluation.rejectedCount} คำ</span>
                {!state.manualMode && evaluation.pendingCount > 0 && (
                  <span className="checker-pending-stat">
                    <LoaderCircle size={14} className="spin" aria-hidden="true" />
                    รอตรวจ {evaluation.pendingCount} คำ
                  </span>
                )}
              </div>
            </div>

            <div className="checker-toolbar-actions">
              <label className="checker-mode-toggle">
                <input
                  type="checkbox"
                  checked={state.manualMode}
                  onChange={(e) => {
                    setState((prev) => ({
                      ...prev,
                      manualMode: e.target.checked,
                    }));
                    setAiError('');
                  }}
                />
                <span>
                  {state.manualMode ? 'ตรวจเอง (ไม่ใช้ AI)' : 'ตรวจด้วย AI'}
                </span>
              </label>

              <button
                type="button"
                className="button subtle small-button"
                disabled={busy || !state.items.length}
                onClick={handleUndo}
              >
                <Undo2 size={16} aria-hidden="true" /> ย้อนกลับ
              </button>
            </div>
          </div>

          <div className="checker-setup-bar">
            <span className="checker-setup-label">ตั้งค่ารอบ:</span>
            <button
              type="button"
              className="button subtle small-button"
              disabled={busy}
              onClick={() => void startNewRoundWithRandom(state.manualMode)}
            >
              <Shuffle size={15} aria-hidden="true" /> สุ่มคำตั้งต้น
            </button>
            <button
              type="button"
              className="button subtle small-button"
              disabled={busy || !state.items.length}
              onClick={startNewRoundBlank}
            >
              <RotateCcw size={15} aria-hidden="true" /> ล้างเริ่มว่าง
            </button>
            <form
              onSubmit={(e) => void startNewRoundCustom(e)}
              className="checker-inline-seed-form"
            >
              <label className="sr-only" htmlFor="top-custom-seed">
                ตั้งคำตั้งต้นเอง
              </label>
              <input
                id="top-custom-seed"
                value={customSeedInput}
                onChange={(e) => setCustomSeedInput(e.target.value)}
                placeholder="ตั้งคำตั้งต้นเอง…"
                maxLength={200}
                autoComplete="off"
              />
              <button
                type="submit"
                className="button subtle small-button"
                disabled={busy || !customSeedInput.trim()}
              >
                ตั้งคำแรก
              </button>
            </form>
          </div>
        </section>

        {!state.manualMode && provider && !provider.configured && (
          <div className="provider-notice checker-provider-banner">
            <div>
              <strong>ยังไม่ได้ตั้งคีย์ Gemini</strong>
              <p>ตรวจคำซ้ำและฐานคำได้ ส่วนคำใหม่ให้กดตรวจเอง</p>
            </div>
            <button
              type="button"
              className="text-button"
              onClick={() => setModal('setup')}
            >
              ตั้งค่า <ArrowUpRight size={14} aria-hidden="true" />
            </button>
          </div>
        )}

        {aiError && !state.manualMode && (
          <div className="inline-error" role="status">
            <AlertCircle size={18} aria-hidden="true" />
            <span>{aiError}</span>
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setAiError('');
                setNextCheckAt(0);
                setState((prev) => ({
                  ...prev,
                  items: retryCheckerErrorWords(prev.items, prev.manualMode).items,
                }));
              }}
            >
              ลองตรวจใหม่
            </button>
          </div>
        )}

        <section className="submit-area is-your-turn checker-entry-strip" aria-label="ส่งคำตรวจ">
          <div className="checker-entry-anchor">
            {anchor ? (
              <>
                <span className="checker-entry-label">ต่อจาก:</span>
                <strong className="checker-entry-word">{anchor.text}</strong>
                {anchor.syllables && (
                  <span className="checker-entry-syllables">
                    ({anchor.syllables.join(' / ')})
                  </span>
                )}
              </>
            ) : (
              <span className="checker-entry-label">คำแรกของรอบ</span>
            )}
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="checker-entry-form">
            <div className="checker-word-field">
              <label className="sr-only" htmlFor="checker-word">
                คำที่ผู้เล่นพูด
              </label>
              <input
                ref={wordInputRef}
                id="checker-word"
                placeholder={
                  anchor
                    ? `พิมพ์คำนามที่ต่อจาก “${anchor.text}”…`
                    : 'พิมพ์คำนามคำแรก…'
                }
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                maxLength={200}
                value={wordInput}
                onChange={(e) => setWordInput(e.target.value)}
              />
            </div>
            <div className="checker-speaker-field">
              <label className="sr-only" htmlFor="checker-speaker">
                ชื่อผู้พูด (ไม่บังคับ)
              </label>
              <User size={16} className="checker-speaker-icon" aria-hidden="true" />
              <input
                id="checker-speaker"
                placeholder="ผู้พูด (ไม่บังคับ)"
                autoComplete="off"
                maxLength={20}
                value={speakerInput}
                onChange={(e) => setSpeakerInput(e.target.value)}
              />
            </div>
            <button
              type="submit"
              className="button primary checker-entry-submit"
              disabled={busy || !wordInput.trim()}
            >
              <span>ส่งตรวจคำ</span>
              <Send size={17} aria-hidden="true" />
            </button>
          </form>
        </section>

        {showAlert && latestRejected && (
          <section className="reset-alert checker-reject-alert" role="alert">
            <div className="reset-alert-title">
              <AlertCircle size={20} aria-hidden="true" />
              <strong>
                {formatNumberLabel(latestRejected)} “{latestRejected.text}”{' '}
                {latestRejected.speaker ? `(${latestRejected.speaker}) ` : ''}
                ไม่ผ่าน — {checkerStatusLabel(latestRejected)}
              </strong>
              <button
                type="button"
                className="text-button"
                aria-label="ปิดการแจ้งเตือนคำไม่ผ่าน"
                onClick={() => setDismissedAlertKey(alertKey)}
              >
                ปิด
              </button>
            </div>
            <p>{describeCheckerRejection(latestRejected)}</p>
            <p className="checker-alert-anchor">
              ต่อจาก:{' '}
              <strong>
                {anchor
                  ? `${formatNumberLabel(anchor)} “${anchor.text}”`
                  : 'คำแรกได้เลย'}
              </strong>
            </p>
            <div className="checker-alert-actions">
              <button
                type="button"
                className="button subtle small-button"
                onClick={() => handleOverride(latestRejected.id)}
              >
                <Check size={15} aria-hidden="true" /> อนุโลมให้ผ่าน
              </button>
              <button
                type="button"
                className="button subtle small-button"
                onClick={() => startEdit(latestRejected)}
              >
                <Pencil size={15} aria-hidden="true" /> แก้คำ
              </button>
              <button
                type="button"
                className="text-button danger-text"
                onClick={() => handleRemove(latestRejected.id)}
              >
                <Trash2 size={15} aria-hidden="true" /> ลบออกจากรายการ
              </button>
            </div>
          </section>
        )}

        {activeSpellingPrompt && (
          <SpellingPromptDialog
            key={`${activeSpellingPrompt.item.id}:${activeSpellingPrompt.item.text}`}
            prompt={activeSpellingPrompt.prompt}
            ownerName={activeSpellingPrompt.item.speaker || 'ผู้เล่น'}
            busy={busy}
            onConfirm={(suggestedWord) =>
              handleConfirmSpelling(activeSpellingPrompt.item, suggestedWord)
            }
            onExplain={(explanation) =>
              handleExplainSpelling(activeSpellingPrompt.item, explanation)
            }
            onClose={() => {
              const key = `${activeSpellingPrompt.item.id}:${activeSpellingPrompt.item.text}`;
              setOpenSpellingId(null);
              setDismissedSpelling((prev) => ({ ...prev, [key]: true }));
            }}
          />
        )}

        {(spellingPrompts.length > 0 || uncertainItems.length > 0) && (
          <section className="uncertain-box" aria-label="คำที่รอยืนยันหรือทบทวน">
            <div className="uncertain-head">
              <strong>
                <Sparkles size={18} aria-hidden="true" />
                คำที่ต้องยืนยันเพิ่มเติม ({spellingPrompts.length + uncertainItems.length})
              </strong>
              <span>กรรมการกดยืนยันตัวสะกด แก้คำ หรืออนุโลมให้ผ่านได้</span>
            </div>
            <div className="uncertain-list">
              {spellingPrompts.map((p) => (
                <div key={p.id} className="uncertain-item">
                  <div className="uncertain-item-top">
                    <div>
                      <strong>
                        {formatNumberLabel(p)} “{p.text}” → “
                        {p.analysis?.suggestions[0]}”
                      </strong>
                      <small>
                        {p.speaker ? `ผู้พูด: ${p.speaker} · ` : ''}
                        {p.analysis?.reason}
                      </small>
                    </div>
                    <div className="checker-row-actions">
                      <button
                        type="button"
                        className="button subtle small-button"
                        onClick={() => setOpenSpellingId(p.id)}
                      >
                        เปิดหน้าต่างยืนยัน
                      </button>
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => handleOverride(p.id)}
                      >
                        อนุโลมผ่าน
                      </button>
                    </div>
                  </div>
                </div>
              ))}
              {uncertainItems.map((u) => (
                <div key={u.id} className="uncertain-item">
                  <div className="uncertain-item-top">
                    <div>
                      <strong>
                        {formatNumberLabel(u)} “{u.text}”
                      </strong>
                      <small>
                        {u.speaker ? `ผู้พูด: ${u.speaker} · ` : ''}
                        {u.analysis?.reason || 'AI ยังไม่แน่ใจว่าเป็นคำนามหรือไม่'}
                      </small>
                    </div>
                    <div className="checker-row-actions">
                      <button
                        type="button"
                        className="button subtle small-button"
                        onClick={() => handleOverride(u.id)}
                      >
                        <Check size={15} aria-hidden="true" /> อนุโลมผ่าน
                      </button>
                      <button
                        type="button"
                        className="button subtle small-button"
                        onClick={() => startEdit(u)}
                      >
                        <Pencil size={15} aria-hidden="true" /> แก้คำ
                      </button>
                      <button
                        type="button"
                        className="text-button danger-text"
                        onClick={() => handleRemove(u.id)}
                      >
                        ลบ
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="checker-history-card" aria-labelledby="checker-list-heading">
          <div className="checker-history-header">
            <div className="panel-heading">
              <h2 id="checker-list-heading">
                <Link2 size={18} aria-hidden="true" /> กระดานคำ
              </h2>
              <span className="count-pill">{evaluation.items.length}</span>
            </div>

            <div className="checker-history-controls">
              <div className="checker-filter-pills" role="group" aria-label="กรองรายการคำ">
                <button
                  type="button"
                  className={filterMode === 'all' ? 'active' : ''}
                  aria-pressed={filterMode === 'all'}
                  onClick={() => setFilterMode('all')}
                >
                  ทั้งหมด ({evaluation.items.length})
                </button>
                <button
                  type="button"
                  className={filterMode === 'active' ? 'active' : ''}
                  aria-pressed={filterMode === 'active'}
                  onClick={() => setFilterMode('active')}
                >
                  ในสาย ({evaluation.activeCount})
                </button>
                <button
                  type="button"
                  className={filterMode === 'rejected' ? 'active' : ''}
                  aria-pressed={filterMode === 'rejected'}
                  onClick={() => setFilterMode('rejected')}
                >
                  ไม่ผ่าน ({evaluation.rejectedCount})
                </button>
              </div>

              <button
                type="button"
                className="text-button"
                onClick={() => setNewestFirst((v) => !v)}
              >
                <ArrowUpDown size={15} aria-hidden="true" />
                {newestFirst ? 'ล่าสุดก่อน' : '1 → ล่าสุด'}
              </button>
            </div>
          </div>

          {(() => {
            const editingItem = editingId
              ? displayedItems.find((i) => i.id === editingId) ??
                evaluation.items.find((i) => i.id === editingId)
              : undefined;
            if (!editingItem) return null;
            return (
              <form
                className="checker-edit-form checker-edit-panel"
                onSubmit={(e) => void saveEdit(e, editingItem)}
              >
                <div className="checker-edit-panel-head">
                  <strong>แก้คำ {formatNumberLabel(editingItem)}</strong>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="ปิดหน้าต่างแก้คำ"
                    onClick={() => setEditingId(null)}
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                </div>
                <div className="checker-edit-grid">
                  <label className="field-label">
                    คำศัพท์
                    <input
                      value={editWordDraft}
                      onChange={(e) => setEditWordDraft(e.target.value)}
                      maxLength={200}
                      required
                    />
                  </label>
                  <label className="field-label">
                    ผู้พูด (ไม่บังคับ)
                    <input
                      value={editSpeakerDraft}
                      onChange={(e) => setEditSpeakerDraft(e.target.value)}
                      maxLength={20}
                      placeholder="เว้นว่างได้"
                    />
                  </label>
                  <label className="field-label">
                    แบ่งพยางค์เองคั่นด้วย / (ไม่บังคับ)
                    <input
                      value={editSyllablesDraft}
                      onChange={(e) => setEditSyllablesDraft(e.target.value)}
                      maxLength={400}
                      placeholder="เช่น ทะ / เล"
                    />
                  </label>
                </div>
                <div className="checker-edit-actions">
                  <button type="submit" className="button primary small-button">
                    บันทึกการแก้
                  </button>
                  <button
                    type="button"
                    className="button subtle small-button"
                    onClick={() => setEditingId(null)}
                  >
                    ยกเลิก
                  </button>
                </div>
              </form>
            );
          })()}

          {displayedItems.length === 0 ? (
            <div className="checker-empty-list">
              <p>
                {evaluation.items.length === 0
                  ? 'ยังไม่มีคำบนกระดาน — พิมพ์คำด้านบนหรือกดสุ่มคำตั้งต้นได้เลย'
                  : 'ไม่มีคำในตัวกรองนี้'}
              </p>
            </div>
          ) : (
            <ol className="checker-chain-board">
              {displayedItems.map((item, idx) => {
                const isAnchor = anchor?.id === item.id;
                const isRejected = !item.inChain;
                const isEditing = editingId === item.id;
                const badgeClass = isRejected
                  ? 'is-rejected'
                  : item.status === 'valid' || item.manualOverride || item.isSeed
                    ? 'is-valid'
                    : item.status === 'review' || item.status === 'error'
                      ? 'is-review'
                      : 'is-pending';
                const showConnector = idx < displayedItems.length - 1;

                return (
                  <li key={item.id} className="checker-tile-unit">
                    <div
                      className={`checker-tile ${
                        isRejected ? 'is-rejected' : ''
                      } ${isAnchor ? 'is-anchor' : ''} ${isEditing ? 'is-editing' : ''}`}
                    >
                      <div className="checker-tile-top">
                        <span
                          className={`checker-seq-badge ${
                            item.isSeed ? 'is-seed' : isRejected ? 'is-rejected' : ''
                          }`}
                        >
                          {formatNumberLabel(item)}
                        </span>
                        {item.speaker && (
                          <span className="checker-speaker-pill">
                            <User size={11} aria-hidden="true" /> {item.speaker}
                          </span>
                        )}
                        {isAnchor && (
                          <span className="starter-pill">ล่าสุด</span>
                        )}
                        {(!item.isSeed || isRejected) && (
                          <span className={`checker-status-badge ${badgeClass}`}>
                            {checkerStatusLabel(item)}
                          </span>
                        )}
                      </div>

                      <div className="checker-tile-main">
                        <strong className="checker-tile-word">{item.text}</strong>
                        {item.syllables && (
                          <div className="checker-row-syllables">
                            {item.syllables.map((s, sIdx) => {
                              const isRepeated =
                                item.duplicateKind === 'syllable' &&
                                item.repeated.includes(s);
                              return (
                                <span
                                  key={sIdx}
                                  className={isRepeated ? 'is-repeated' : undefined}
                                >
                                  {s}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {isRejected && (
                        <p className="checker-reject-detail">
                          {describeCheckerRejection(item)}
                        </p>
                      )}

                      {!isRejected &&
                        item.status === 'review' &&
                        item.analysis?.reason && (
                          <p className="checker-note-detail">
                            {item.analysis.reason}
                          </p>
                        )}

                      <div className="checker-tile-actions">
                        {(isRejected ||
                          item.status === 'review' ||
                          item.status === 'error' ||
                          item.status === 'waiting_analysis') && (
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => handleOverride(item.id)}
                          >
                            <Check size={14} aria-hidden="true" /> อนุโลม
                          </button>
                        )}
                        <button
                          type="button"
                          className="text-button muted"
                          aria-label={`แก้คำ ${item.text}`}
                          onClick={() =>
                            isEditing ? setEditingId(null) : startEdit(item)
                          }
                        >
                          <Pencil size={14} aria-hidden="true" /> แก้
                        </button>
                        <button
                          type="button"
                          className="text-button danger-text"
                          aria-label={`ลบคำ ${item.text}`}
                          onClick={() => handleRemove(item.id)}
                        >
                          <Trash2 size={14} aria-hidden="true" /> ลบ
                        </button>
                      </div>
                    </div>

                    {showConnector && (
                      <span className="checker-tile-connector" aria-hidden="true">
                        {newestFirst ? (
                          <ArrowLeft size={16} />
                        ) : (
                          <ArrowRight size={16} />
                        )}
                      </span>
                    )}
                  </li>
                );
              })}

              {anchor && !newestFirst && filterMode !== 'rejected' && (
                <li className="checker-tile-unit checker-next-unit">
                  <span className="checker-tile-connector" aria-hidden="true">
                    <ArrowRight size={16} />
                  </span>
                  <button
                    type="button"
                    className="checker-next-slot"
                    onClick={() => wordInputRef.current?.focus()}
                  >
                    <Plus size={18} aria-hidden="true" />
                    <span>ต่อจาก “{anchor.text}”</span>
                  </button>
                </li>
              )}
            </ol>
          )}
        </section>
      </main>

      <footer className="site-footer">
        <span>
          <Link2 size={16} aria-hidden="true" /> โหมดกรรมการตรวจคำซ้ำ · เก็บข้อมูลในเครื่องนี้
        </span>
        <span>
          ตรวจคำเต็มซ้ำทุกคำในสาย · ตรวจพยางค์ซ้ำเฉพาะคำก่อนหน้า (เสียงเหมือน เขียนต่าง ใช้ได้)
        </span>
      </footer>

      {modal === 'newRound' && (
        <Dialog title="เริ่มรอบใหม่" onClose={() => setModal(null)}>
          <p className="dialog-intro">
            ล้างรายการคำในรอบนี้ แล้วเลือกรูปแบบการเริ่มคำแรกของรอบใหม่
          </p>
          <div className="checker-newround-actions">
            <button
              type="button"
              className="button primary wide"
              disabled={busy}
              onClick={() => void startNewRoundWithRandom(state.manualMode)}
            >
              <Shuffle size={18} aria-hidden="true" /> สุ่มคำตั้งต้นจากฐานคำ
            </button>
            <button
              type="button"
              className="button subtle wide"
              disabled={busy}
              onClick={startNewRoundBlank}
            >
              <Plus size={18} aria-hidden="true" /> เริ่มจากว่าง (พิมพ์คำแรกเองทีหลัง)
            </button>
          </div>
          <form onSubmit={(e) => void startNewRoundCustom(e)} className="checker-custom-seed-form">
            <label className="field-label" htmlFor="custom-seed-input">
              หรือพิมพ์คำตั้งต้นเอง
            </label>
            <div className="checker-custom-seed-row">
              <input
                id="custom-seed-input"
                value={customSeedInput}
                onChange={(e) => setCustomSeedInput(e.target.value)}
                placeholder="เช่น ทะเล"
                maxLength={200}
              />
              <button
                type="submit"
                className="button subtle"
                disabled={busy || !customSeedInput.trim()}
              >
                ใช้คำนี้
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {modal === 'rules' && (
        <Dialog title="วิธีใช้โหมดตรวจคำซ้ำ (เล่นหน้าชั้น)" onClose={() => setModal(null)}>
          <div className="rules-content">
            <p className="dialog-intro">
              ออกแบบสำหรับกรรมการ ครู หรือพิธีกรที่ยืนคุมเกมออฟไลน์หน้าชั้นเรียน ใช้เช็กคำซ้ำด้วยระบบเดียวกับเกมปกติโดยไม่ต้องตั้งห้องหรือใส่ชื่อผู้เล่นล่วงหน้า
            </p>
            <ol>
              <li>
                <strong>พิมพ์คำที่ผู้เล่นพูดทีละคำ</strong>
                <p>
                  ใส่เฉพาะคำศัพท์ (และใส่ชื่อผู้พูดได้ถ้าต้องการ) ระบบจะตรวจคำเต็มซ้ำกับทุกคำในสายทันที แล้วส่งคำใหม่ให้ฐานคำและ AI ช่วยแบ่งพยางค์และตรวจคำนาม
                </p>
              </li>
              <li>
                <strong>เมื่อพบคำซ้ำหรือคำที่ไม่ใช่คำนาม</strong>
                <p>
                  หน้าจอจะแจ้งเตือนเด่นชัดพร้อมระบุว่าซ้ำกับคำลำดับที่เท่าไหร่หรือพยางค์ไหน และ <strong>ไม่นับคำนั้นเข้าสายคำโดยอัตโนมัติ</strong> เพื่อให้คนถัดไปต่อจากคำล่าสุดที่ผ่านได้เลย
                </p>
              </li>
              <li>
                <strong>กรรมการอนุโลม แก้คำ หรือย้อนกลับได้</strong>
                <p>
                  หากต้องการอนุโลมให้ผ่าน แก้คำที่พิมพ์ตก หรือลบคำออกจากรายการ กดได้ทันทีในรายการคำที่เรียงตามลำดับอยู่ด้านล่าง
                </p>
              </li>
              <li>
                <strong>เริ่มรอบใหม่ได้ทุกเมื่อ</strong>
                <p>
                  เลือกเริ่มจากว่าง สุ่มคำตั้งต้นจากฐานคำ หรือพิมพ์คำตั้งต้นเอง รายการจะบันทึกอยู่ในเบราว์เซอร์เครื่องนี้ ไม่หมดอายุกลางคัน
                </p>
              </li>
            </ol>
            <button
              type="button"
              className="button primary wide"
              onClick={() => setModal(null)}
            >
              เข้าใจแล้ว
            </button>
          </div>
        </Dialog>
      )}

      {modal === 'setup' && (
        <Dialog title="ระบบวิเคราะห์คำ" onClose={() => setModal(null)}>
          <div
            className={`provider-state ${provider?.configured ? 'ready' : ''}`}
          >
            {provider?.configured ? (
              <CheckCircle2 size={22} aria-hidden="true" />
            ) : (
              <AlertCircle size={22} aria-hidden="true" />
            )}
            <div>
              <strong>
                {provider?.configured
                  ? 'เชื่อม Gemini แล้ว'
                  : 'ยังไม่ได้เชื่อม Gemini'}
              </strong>
              <p>
                {provider?.configured
                  ? 'โมเดลพร้อมแบ่งพยางค์และจัดประเภทคำใหม่ คำที่เคยตรวจแล้วดึงจากฐานคำทันที'
                  : 'เจ้าของเว็บต้องตั้ง GEMINI_API_KEY ที่เซิร์ฟเวอร์ก่อน (ยังตรวจคำเต็มซ้ำและคำในฐานได้)'}
              </p>
            </div>
          </div>
          <div className="setup-instructions">
            <p>สำหรับเจ้าของเว็บ</p>
            <ol>
              <li>
                สร้างคีย์ใน{' '}
                <a
                  href="https://aistudio.google.com/api-keys"
                  target="_blank"
                  rel="noreferrer"
                >
                  Google AI Studio <ArrowUpRight size={14} aria-hidden="true" />
                </a>{' '}
                เลือกโปรเจกต์ Free Tier
              </li>
              <li>
                เครื่องพัฒนา: ใส่คีย์ใน <code>.env.local</code> ที่ตัวแปร{' '}
                <code>GEMINI_API_KEY</code> แล้วเริ่มเซิร์ฟเวอร์ใหม่
              </li>
              <li>
                เว็บที่เผยแพร่: ตั้งตัวแปรลับชื่อเดียวกันในระบบโฮสต์ แล้วเผยแพร่เวอร์ชันอีกครั้ง
              </li>
            </ol>
          </div>
          <button
            type="button"
            className="button subtle wide"
            onClick={() => void refreshProvider()}
          >
            <Settings2 size={18} aria-hidden="true" />
            ตรวจการเชื่อมต่ออีกครั้ง
          </button>
        </Dialog>
      )}
    </div>
  );
}
