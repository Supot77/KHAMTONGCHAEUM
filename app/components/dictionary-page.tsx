'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Search,
  Save,
  LoaderCircle,
  Pencil,
  CheckCircle2,
  ArrowRight,
  X,
  ScanSearch,
  Clock3,
} from 'lucide-react';
import { useRoom } from './use-room';
import { playerName } from '@/lib/player-name';
import { CATEGORIES, NOUN_TYPES, ANALYSIS_POLICY } from '@/lib/word-analysis';
import type { AlternateMeaning, WordAnalysis } from '@/lib/word-analysis';
import type {
  DictionaryEntry,
  DictionaryFilter,
  DictionaryPage as WordPage,
} from '@/lib/dictionary';

const categoryLabel: Record<string, string> = {
  noun: 'คำนาม',
  verb: 'คำกริยา',
  adjective: 'คำคุณศัพท์',
  adverb: 'คำวิเศษณ์',
  sentence: 'ประโยค',
  phrase: 'วลี',
  other: 'ประเภทอื่น / คำสะกดเดิม',
  uncertain: 'ยังไม่แน่ใจ',
};

const nounLabel: Record<string, string> = {
  common: 'นามทั่วไป',
  proper: 'ชื่อเฉพาะ',
  person: 'ชื่อคน',
  nominalized: 'อาการนาม',
  song: 'ชื่อเพลง',
  movie: 'ภาพยนตร์',
  series: 'ซีรีส์',
  none: 'ไม่ใช่คำนาม',
};

type AiResult = {
  word: string;
  model: string;
  verdict: 'agree' | 'revise' | 'uncertain';
  analysis: WordAnalysis;
  reason: string;
};

type AnalyzeWord = (
  entry: DictionaryEntry,
  word: string,
  analysis: WordAnalysis,
  request: string
) => Promise<AiResult>;

async function call<T>(body: unknown, timeout = 15000): Promise<T> {
  const response = await fetch('/api/dictionary', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? 'อ่านหรือบันทึกคำไม่สำเร็จ');
  return data;
}

export function DictionaryPage() {
  const room = useRoom(false);
  const [query, setQuery] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [filter, setFilter] = useState<DictionaryFilter>('all');
  const [items, setItems] = useState<DictionaryEntry[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [selected, setSelected] = useState<DictionaryEntry | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const serial = useRef(0);
  const code = room.session?.code;
  const token = room.session?.token;
  const canEdit = Boolean(
    room.session && room.game && room.game.code === code && room.game.youId
  );

  const load = useCallback(
    async (
      search: string,
      after = '',
      append = false,
      nextFilter: DictionaryFilter = filter
    ) => {
      const id = ++serial.current;
      setLoading(true);
      setError('');
      try {
        const page = await call<WordPage>({
          action: 'list',
          query: search,
          after,
          filter: nextFilter,
        });
        if (id !== serial.current) return;
        setItems((old) => (append ? [...old, ...page.items] : page.items));
        setCursor(page.nextCursor);
        setTotal(page.total);
        if (typeof page.pendingCount === 'number') {
          setPendingCount(page.pendingCount);
        }
        setActiveQuery(search);
        if (!append) {
          setSelected(
            (old) =>
              page.items.find((item) => item.word === old?.word) ??
              page.items[0] ??
              null
          );
        }
      } catch (e) {
        if (id === serial.current) {
          setError(e instanceof Error ? e.message : 'อ่านคลังคำไม่สำเร็จ');
        }
      } finally {
        if (id === serial.current) setLoading(false);
      }
    },
    [filter]
  );

  useEffect(() => {
    void load('', '', false, 'all');
    return () => {
      serial.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function save(
    entry: DictionaryEntry,
    word: string,
    analysis: WordAnalysis
  ) {
    const result = await call<{ entry: DictionaryEntry }>({
      action: 'save',
      code,
      token,
      originalWord: entry.word,
      word,
      analysis,
      expectedUpdatedAt: entry.updatedAt,
    });
    setSelected(result.entry);
    setNotice('บันทึกแล้ว คำที่ส่งครั้งถัดไปจะใช้ข้อมูลนี้');
    await load(activeQuery, '', false, filter);
  }

  const analyze: AnalyzeWord = (entry, word, analysis, request) =>
    call<AiResult>(
      {
        action: 'analyze',
        code,
        token,
        originalWord: entry.word,
        word,
        analysis,
        request,
        expectedUpdatedAt: entry.updatedAt,
      },
      55000
    );

  return (
    <div className="app-shell">
      <header className="site-header">
        <a className="dictionary-brand" href="/">
          <span className="dictionary-mark" aria-hidden="true">
            <BookOpen size={22} />
          </span>
          <span>คำต้องเชื่อม</span>
        </a>
        <nav aria-label="เมนูหลัก">
          <a className="nav-button" href="/checker">
            ตรวจคำซ้ำ
          </a>
          <a className="dictionary-back" href="/">
            <ArrowLeft size={16} aria-hidden="true" /> กลับไปเกม
          </a>
        </nav>
      </header>

      <main id="main-content" className="dictionary-main">
        <section className="dictionary-intro">
          <h1>
            คลังคำศัพท์<span className="violet">ในเกม</span>
          </h1>
        </section>

        <form
          className="dictionary-search"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            void load(query.trim());
          }}
        >
          <Search size={22} aria-hidden="true" />
          <label className="sr-only" htmlFor="dictionary-search">
            ค้นหาคำศัพท์
          </label>
          <input
            id="dictionary-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            maxLength={200}
            placeholder="ค้นหาคำศัพท์ เช่น ทะเล"
          />
          <button type="submit" className="button primary" disabled={loading}>
            {loading ? (
              <LoaderCircle className="spin" size={18} aria-hidden="true" />
            ) : (
              <Search size={18} aria-hidden="true" />
            )}
            ค้นหา
          </button>
        </form>

        {canEdit && (
          <div className="dictionary-membership">
            <div className="dictionary-membership-meta">
              <span>
                ห้อง <strong>{code}</strong>
              </span>
              <span>
                <strong>
                  {room.game!.players.find((p) => p.id === room.game!.youId)?.name}
                </strong>
              </span>
            </div>
            <span>แก้ไขคำได้</span>
          </div>
        )}

        {notice && (
          <p className="dictionary-notice" role="status">
            <CheckCircle2 size={18} aria-hidden="true" />
            {notice}
          </p>
        )}
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}

        {room.game && room.game.pendingWords?.length > 0 && (
          <section
            className="dictionary-queue"
            aria-label="คำในห้องที่รอประมวลผล"
          >
            <div className="dictionary-queue-head">
              <strong>
                <Clock3 size={18} aria-hidden="true" />
                คำในห้อง {code} ที่รอประมวลผล ({room.game.pendingWords.length})
              </strong>
              <a className="text-button" href="/">
                กลับไปดูในห้อง <ArrowRight size={14} aria-hidden="true" />
              </a>
            </div>
            <div className="dictionary-queue-list">
              {room.game.pendingWords.map((pw) => {
                const statusText =
                  pw.check === 'error' || pw.languageStatus === 'error'
                    ? 'ตรวจไม่สำเร็จ'
                    : pw.languageStatus === 'analyzing'
                      ? 'กำลังวิเคราะห์'
                      : pw.check === 'review' ||
                          pw.languageStatus === 'uncertain'
                        ? 'โมเดลยังไม่แน่ใจ'
                        : 'รอคิวประมวลผล';
                return (
                  <div key={pw.id} className="dictionary-queue-item">
                    <div>
                      <strong>{pw.text}</strong>
                      <small>โดย {playerName(room.game!, pw.playerId)}</small>
                    </div>
                    <span
                      className={`dictionary-queue-status ${
                        pw.check === 'error' || pw.languageStatus === 'error'
                          ? 'is-error'
                          : ''
                      }`}
                    >
                      {statusText}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <div className="dictionary-layout">
          <aside className="dictionary-list" aria-label="รายการคำศัพท์">
            <div className="dictionary-list-heading">
              <h2>
                {filter === 'pending'
                  ? 'คำที่รอตรวจทาน'
                  : activeQuery
                    ? 'ผลการค้นหา'
                    : 'สำรวจคลังคำ'}
              </h2>
              <span aria-live="polite">
                {loading
                  ? 'กำลังค้นหา…'
                  : `แสดง ${items.length} จาก ${total} คำ`}
              </span>
            </div>
            <div className="dictionary-filter-tabs" role="tablist" aria-label="ตัวกรองคลังคำ">
              <button
                type="button"
                role="tab"
                aria-selected={filter === 'all'}
                className={filter === 'all' ? 'active' : ''}
                onClick={() => {
                  setFilter('all');
                  void load(activeQuery, '', false, 'all');
                }}
              >
                ทั้งหมด
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={filter === 'pending'}
                className={filter === 'pending' ? 'active' : ''}
                onClick={() => {
                  setFilter('pending');
                  void load(activeQuery, '', false, 'pending');
                }}
              >
                รอตรวจทาน ({pendingCount})
              </button>
            </div>
            {activeQuery && (
              <p className="dictionary-query">คำที่มี “{activeQuery}”</p>
            )}
            <div className="dictionary-rows" aria-busy={loading}>
              {items.map((entry) => (
                <button
                  type="button"
                  key={entry.word}
                  aria-pressed={selected?.word === entry.word}
                  className={`dictionary-row ${selected?.word === entry.word ? 'selected' : ''}`}
                  onClick={() => {
                    setSelected(entry);
                    setNotice('');
                  }}
                >
                  <span className="dictionary-row-title">
                    <strong>{entry.word}</strong>
                    <ArrowRight size={16} aria-hidden="true" />
                  </span>
                  <span>{entry.analysis.syllables.join(' / ')}</span>
                  <small>
                    {categoryLabel[entry.analysis.category]}
                    {entry.validationError
                      ? ' (ต้องตรวจทาน)'
                      : entry.source === 'players' && (
                          <CheckCircle2
                            size={14}
                            aria-label="ผู้เล่นยืนยันแล้ว"
                          />
                        )}
                  </small>
                </button>
              ))}
            </div>
            {!loading && !items.length && (
              <div className="dictionary-empty">
                <Search size={24} aria-hidden="true" />
                <p>ไม่พบคำนี้ในคลัง</p>
                <small>ลองใช้บางส่วนของคำ หรือคำสะกดอื่น</small>
              </div>
            )}
            {cursor && (
              <button
                className="dictionary-more"
                type="button"
                disabled={loading}
                onClick={() => void load(activeQuery, cursor, true, filter)}
              >
                ดูคำถัดไป <ArrowRight size={16} aria-hidden="true" />
              </button>
            )}
          </aside>

          <section
            className="dictionary-editor-panel"
            aria-label="รายละเอียดคำศัพท์"
            aria-busy={loading}
          >
            {selected ? (
              <DictionaryDefinition
                key={selected.word + ':' + selected.updatedAt}
                entry={selected}
                canEdit={canEdit}
                onAnalyze={analyze}
                onSave={save}
                onReload={() => {
                  setSelected(null);
                  void load(activeQuery, '', false, filter);
                }}
              />
            ) : (
              <div className="dictionary-empty dictionary-detail-empty">
                <BookOpen size={36} aria-hidden="true" />
                <h2>ค้นพบคำในวงของเรา</h2>
                <p>เลือกคำจากรายการเพื่ออ่านพยางค์และประเภทคำ</p>
                <small>
                  แสดงข้อมูลที่บันทึกไว้ในคลัง การค้นหาจะไม่เรียกโมเดล
                </small>
              </div>
            )}
          </section>
        </div>

        <footer className="dictionary-footnote">
          <BookOpen size={18} aria-hidden="true" />
          <p>
            คลังคำสำหรับกติกาเกมคำต้องเชื่อม การแก้ไขใช้กับคำที่ส่งครั้งถัดไป และเก็บประวัติผู้แก้ทุกครั้ง
          </p>
        </footer>
      </main>
    </div>
  );
}

function DictionaryDefinition({
  entry,
  onSave,
  onReload,
  onAnalyze,
  canEdit,
}: {
  entry: DictionaryEntry;
  canEdit: boolean;
  onAnalyze: AnalyzeWord;
  onSave: (
    entry: DictionaryEntry,
    word: string,
    analysis: WordAnalysis
  ) => Promise<void>;
  onReload: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const a = entry.analysis;

  return (
    <article className="dictionary-definition">
      <div className="dictionary-entry-top">
        <span
          className={`dictionary-source ${entry.source === 'players' ? 'confirmed' : ''}`}
        >
          {entry.source === 'players' ? (
            <CheckCircle2 size={15} aria-hidden="true" />
          ) : (
            <BookOpen size={15} aria-hidden="true" />
          )}{' '}
          {entry.source === 'players' ? 'ผู้เล่นยืนยัน' : 'โมเดลวิเคราะห์'}
        </span>
        {canEdit && (
          <button
            type="button"
            className="text-button"
            onClick={() => setEditing(!editing)}
          >
            {editing ? (
              <X size={16} aria-hidden="true" />
            ) : (
              <Pencil size={16} aria-hidden="true" />
            )}{' '}
            {editing ? 'ปิดการแก้ไข' : 'แก้ไขคำศัพท์'}
          </button>
        )}
      </div>

      <h2 className="dictionary-headword">{entry.word}</h2>

      <div className="dictionary-part-of-speech">
        <strong>{categoryLabel[a.category]}</strong>
        {a.category === 'noun' && <span>{nounLabel[a.nounType]}</span>}
      {Boolean(a.altMeanings?.length) && (
        <div className="alt-meaning-badges">
          {a.altMeanings!.map((m, idx) => (
            <span key={idx} className="alt-meaning-chip">
              ความหมายที่ {idx + 2}: {categoryLabel[m.category]}
              {m.category === 'noun' && m.nounType !== 'none' ? ` · ${nounLabel[m.nounType]}` : ''} — {m.meaning}
            </span>
          ))}
        </div>
      )}
        <span
          className={`dictionary-decision ${!entry.validationError && a.category === 'noun' ? 'accepted' : ''}`}
        >
          {entry.validationError
            ? 'ต้องแก้ข้อมูลก่อนใช้'
            : a.category === 'noun'
              ? 'ใช้ในเกมได้'
              : a.category === 'uncertain'
                ? 'รอผู้เล่นตรวจทาน'
                : 'ไม่ผ่านกติกาคำนาม'}
        </span>
      </div>

      {entry.validationError && (
        <div className="dictionary-validation-warning" role="note">
          <strong>ข้อมูลเดิมต้องตรวจทาน</strong>
          <p>
            คำนี้ยังอยู่ในคลัง เปิดแก้ไขเพื่อปรับพยางค์หรือให้ AI ช่วยวิเคราะห์ใหม่ได้
          </p>
          <small>{entry.validationError}</small>
        </div>
      )}

      {entry.policy !== ANALYSIS_POLICY && (
        <div className="dictionary-validation-warning" role="note">
          <strong>ข้อมูลจากกติกาการแบ่งรุ่นก่อน</strong>
          <p>
            คำนี้ยังใช้ข้อมูลเดิม ผู้เล่นในห้องส่งให้ AI วิเคราะห์หน่วยเสียงใหม่ได้โดยไม่แก้ผลเกมย้อนหลัง
          </p>
        </div>
      )}

      <section className="dictionary-reading">
        <div className="dictionary-reading-head">
          <h3>หน่วยเสียงสำหรับเกม</h3>
          <span className="dictionary-reading-count">
            {a.syllables.length} หน่วย
          </span>
        </div>
        <p>
          {a.syllables.map((part, i) => (
            <span key={i}>
              {i > 0 && <i aria-hidden="true">/</i>}
              <b>{part}</b>
            </span>
          ))}
        </p>
        <small>
          ใช้ตัวสะกดเดิม อนุญาตเสียงต่ออย่าง วิท / ท แต่ไม่เพิ่ม ติ หลัง วัติ
        </small>
      </section>

      <section className="dictionary-explanation">
        <h3>คำอธิบายการจัดประเภท</h3>
        <p>{a.reason}</p>
        {a.titleContext && (
          <div className="dictionary-context">
            <strong>ข้อมูลประกอบชื่อผลงาน</strong>
            <p>{a.titleContext}</p>
          </div>
        )}
        {a.suggestions.length > 0 && (
          <div className="dictionary-suggestions">
            <strong>รูปคำที่แนะนำ</strong>
            <p>{a.suggestions.join(', ')}</p>
          </div>
        )}
      </section>

      <div className="dictionary-provenance">
        <span>
          {entry.source === 'players'
            ? 'ข้อมูลที่ผู้เล่นช่วยตรวจทาน'
            : 'ผลวิเคราะห์อัตโนมัติ อาจมีข้อผิดพลาด'}
        </span>
        <time dateTime={new Date(entry.updatedAt).toISOString()}>
          อัปเดต{' '}
          {new Date(entry.updatedAt).toLocaleDateString('th-TH', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          })}
        </time>
      </div>

      {canEdit && editing && (
        <div className="dictionary-edit-area">
          <WordEditor
            entry={entry}
            onAnalyze={onAnalyze}
            onSave={onSave}
            onReload={onReload}
          />
        </div>
      )}
    </article>
  );
}

function WordEditor({
  entry,
  onSave,
  onReload,
  onAnalyze,
}: {
  entry: DictionaryEntry;
  onAnalyze: AnalyzeWord;
  onSave: (
    entry: DictionaryEntry,
    word: string,
    analysis: WordAnalysis
  ) => Promise<void>;
  onReload: () => void;
}) {
  const [word, setWord] = useState(entry.word);
  const [chunks, setChunks] = useState(entry.analysis.syllables.join(' / '));
  const [category, setCategory] = useState(entry.analysis.category);
  const [nounType, setNounType] = useState(entry.analysis.nounType);
  const [reason, setReason] = useState(entry.analysis.reason);
  const [suggestions, setSuggestions] = useState(
    entry.analysis.suggestions.join(' / ')
  );
  const [titleContext, setTitleContext] = useState(entry.analysis.titleContext);
  const firstAlt = entry.analysis.altMeanings?.[0];
  const [hasAlt, setHasAlt] = useState(Boolean(firstAlt));
  const [altCategory, setAltCategory] = useState<WordAnalysis['category']>(firstAlt?.category ?? 'noun');
  const [altNounType, setAltNounType] = useState<WordAnalysis['nounType']>(firstAlt?.nounType ?? 'person');
  const [altMeaning, setAltMeaning] = useState(firstAlt?.meaning ?? '');
  const [altTitleContext, setAltTitleContext] = useState(firstAlt?.titleContext ?? '');
  const [busy, setBusy] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [aiResult, setAiResult] = useState<AiResult | null>(null);
  const [aiRequest, setAiRequest] = useState('');
  const [applied, setApplied] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);

  const buildAltMeanings = (): AlternateMeaning[] | undefined => {
    const extra = entry.analysis.altMeanings?.slice(1) ?? [];
    if (!hasAlt || !altMeaning.trim()) return extra.length ? extra : undefined;
    const alt: AlternateMeaning = {
      category: altCategory,
      nounType: altCategory === 'noun' ? altNounType : 'none',
      meaning: altMeaning.trim(),
      ...(altTitleContext.trim() ? { titleContext: altTitleContext.trim() } : {}),
    };
    return [alt, ...extra].slice(0, 2);
  };

  const draft = (): WordAnalysis => {
    const altMeanings = buildAltMeanings();
    return {
      syllables: chunks
        .split('/')
        .map((s) => s.trim())
        .filter(Boolean),
      category,
      nounType: category === 'noun' ? nounType : 'none',
      reason,
      suggestions: suggestions
        .split('/')
        .map((s) => s.trim())
        .filter(Boolean),
      titleContext,
      ...(altMeanings?.length ? { altMeanings } : {}),
    };
  };

  async function askAi() {
    if (lock.current) return;
    lock.current = true;
    setAnalyzing(true);
    setError('');
    setAiResult(null);
    setApplied(false);
    try {
      setAiResult(await onAnalyze(entry, word, draft(), aiRequest));
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'AI วิเคราะห์ไม่สำเร็จ ข้อมูลที่แก้ยังอยู่ในฟอร์ม'
      );
    } finally {
      lock.current = false;
      setAnalyzing(false);
    }
  }

  function applyAi() {
    if (!aiResult || aiResult.word !== word) return;
    const a = aiResult.analysis;
    setChunks(a.syllables.join(' / '));
    setCategory(a.category);
    setNounType(a.nounType);
    setReason(a.reason);
    setSuggestions(a.suggestions.join(' / '));
    setTitleContext(a.titleContext);
    const nextAlt = a.altMeanings?.[0];
    setHasAlt(Boolean(nextAlt));
    setAltCategory(nextAlt?.category ?? 'noun');
    setAltNounType(nextAlt?.nounType ?? 'person');
    setAltMeaning(nextAlt?.meaning ?? '');
    setAltTitleContext(nextAlt?.titleContext ?? '');
    setApplied(true);
    setError('');
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await onSave(entry, word, draft());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'บันทึกไม่สำเร็จ');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <form
      className="dictionary-editor"
      onSubmit={submit}
      aria-busy={busy || analyzing}
    >
      <fieldset
        className="dictionary-editor-fields"
        disabled={busy || analyzing}
      >
        <h2>แก้ไขคำศัพท์</h2>
        <label>
          คำศัพท์
          <input
            required
            maxLength={200}
            value={word}
            onChange={(e) => setWord(e.target.value)}
          />
        </label>
        {word.trim() !== entry.word && (
          <p className="dictionary-rename-note">
            คำสะกดเดิมจะเก็บไว้เพื่อแจ้งว่าไม่ผ่าน พร้อมแนะนำคำสะกดใหม่ ไม่ลบประวัติเดิม
          </p>
        )}
        <label>
          แบ่งหน่วยเสียงด้วย /
          <input
            required
            maxLength={1000}
            value={chunks}
            onChange={(e) => setChunks(e.target.value)}
          />
        </label>
        <small>
          เช่น วิท / ท / ยา / ศาสตร์ หรือ อ / วัย / ย / วะ ใช้พยัญชนะท้ายซ้ำได้เมื่อออกเสียงต่อ แต่ วัติ ไม่เพิ่ม ติ · คำภาษาอังกฤษถอดเสียงเป็นพยางค์ไทยได้ เช่น apple เป็น แอป / เปิล
        </small>
        <div className="dictionary-selects">
          <label>
            ประเภทคำ
            <select
              value={category}
              onChange={(e) => {
                const next = e.target.value as WordAnalysis['category'];
                setCategory(next);
                setNounType(next === 'noun' ? 'common' : 'none');
              }}
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {categoryLabel[c]}
                </option>
              ))}
            </select>
          </label>
          <label>
            ชนิดคำนาม
            <select
              value={category === 'noun' ? nounType : 'none'}
              disabled={category !== 'noun'}
              onChange={(e) =>
                setNounType(e.target.value as WordAnalysis['nounType'])
              }
            >
              {NOUN_TYPES.filter((t) =>
                category === 'noun' ? t !== 'none' : t === 'none'
              ).map((t) => (
                <option key={t} value={t}>
                  {nounLabel[t]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          เหตุผลที่แก้
          <textarea
            required
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <label>
          คำแนะนำ (ไม่เกิน 3 คำ คั่นด้วย /)
          <input
            maxLength={605}
            value={suggestions}
            onChange={(e) => setSuggestions(e.target.value)}
          />
        </label>
        {['song', 'movie', 'series'].includes(nounType) &&
          category === 'noun' && (
            <label>
              ข้อมูลประกอบชื่อผลงาน
              <input
                required
                maxLength={300}
                value={titleContext}
                onChange={(e) => setTitleContext(e.target.value)}
              />
            </label>
          )}

        <section className="alt-meaning-box">
          <div className="alt-meaning-head">
            <label className="manual-option">
              <input
                type="checkbox"
                checked={hasAlt}
                onChange={(e) => setHasAlt(e.target.checked)}
              />
              <span>เพิ่มความหมายที่ 2 (เช่น ชื่อคน / คำนามอีกแบบ)</span>
            </label>
            {!hasAlt && (
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setHasAlt(true);
                  setAltCategory('noun');
                  setAltNounType('person');
                  if (!altMeaning) setAltMeaning('ชื่อคน / ชื่อเล่น');
                }}
              >
                + ตั้งเป็นชื่อคน
              </button>
            )}
          </div>
          {hasAlt && (
            <>
              <div className="dictionary-selects">
                <label>
                  ประเภทความหมายที่ 2
                  <select
                    value={altCategory}
                    onChange={(e) => {
                      const next = e.target.value as WordAnalysis['category'];
                      setAltCategory(next);
                      setAltNounType(next === 'noun' ? 'person' : 'none');
                    }}
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {categoryLabel[c]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  ชนิดคำนาม (ความหมายที่ 2)
                  <select
                    value={altCategory === 'noun' ? altNounType : 'none'}
                    disabled={altCategory !== 'noun'}
                    onChange={(e) => setAltNounType(e.target.value as WordAnalysis['nounType'])}
                  >
                    {NOUN_TYPES.filter((t) => (altCategory === 'noun' ? t !== 'none' : t === 'none')).map((t) => (
                      <option key={t} value={t}>
                        {nounLabel[t]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label>
                คำอธิบายความหมายที่ 2
                <input
                  required
                  maxLength={300}
                  value={altMeaning}
                  onChange={(e) => setAltMeaning(e.target.value)}
                  placeholder="เช่น ชื่อคน / ชื่อเล่นไทย"
                />
              </label>
              {altCategory === 'noun' && ['person', 'song', 'movie', 'series'].includes(altNounType) && (
                <label>
                  บริบทเพิ่มเติม ({altNounType === 'person' ? 'ไม่บังคับ' : 'บังคับ'})
                  <input
                    required={['song', 'movie', 'series'].includes(altNounType)}
                    maxLength={300}
                    value={altTitleContext}
                    onChange={(e) => setAltTitleContext(e.target.value)}
                    placeholder={altNounType === 'person' ? 'เช่น ศิลปิน / นักกีฬา (เว้นว่างได้)' : 'ระบุศิลปิน/ผู้สร้าง'}
                  />
                </label>
              )}
            </>
          )}
        </section>

        <section className="dictionary-ai-tools">
          <h3>
            <ScanSearch size={18} aria-hidden="true" /> ให้ AI ช่วยตรวจ
          </h3>
          <label>
            คำขอถึง AI (ไม่บังคับ)
            <textarea
              maxLength={500}
              value={aiRequest}
              onChange={(e) => setAiRequest(e.target.value)}
              placeholder="เช่น แยกหน่วยเสียงตามกติกาเกม วิท / ท / ยา และตรวจประเภทคำ"
            />
          </label>
          <button
            type="button"
            className="button subtle"
            disabled={busy || analyzing}
            onClick={() => void askAi()}
          >
            {analyzing ? (
              <LoaderCircle className="spin" size={18} aria-hidden="true" />
            ) : (
              <ScanSearch size={18} aria-hidden="true" />
            )}
            {analyzing ? 'กำลังรอ AI วิเคราะห์…' : 'ส่งให้ AI วิเคราะห์'}
          </button>
          <p className="muted small">
            ส่งคำและข้อมูลในฟอร์มให้ AI ตรวจใหม่ ผลจะยังไม่บันทึกจนกว่าคุณกดบันทึกคำ
          </p>
        </section>

        {analyzing && (
          <p className="dictionary-ai-wait" role="status" aria-live="polite">
            ส่งคำขอแล้ว กำลังรอคำตอบจาก AI กรุณารอสักครู่
          </p>
        )}

        {aiResult && (
          <section
            className="dictionary-ai-result"
            aria-label="ผลวิเคราะห์จาก AI"
            role="status"
          >
            <h3>
              AI ตอบกลับแล้ว:{' '}
              {aiResult.verdict === 'agree'
                ? 'เห็นด้วยกับข้อเสนอ'
                : aiResult.verdict === 'revise'
                  ? 'เสนอให้ปรับแก้'
                  : 'ยังไม่แน่ใจ'}
            </h3>
            <p>{aiResult.reason}</p>
            <p className="dictionary-ai-syllables">
              {aiResult.analysis.syllables.join(' / ')}
            </p>
            <p>
              {categoryLabel[aiResult.analysis.category]} (
              {nounLabel[aiResult.analysis.nounType]})
            </p>
            <small>โมเดล {aiResult.model}</small>
            <button
              type="button"
              className="button subtle"
              disabled={busy || analyzing || aiResult.word !== word || applied}
              onClick={applyAi}
            >
              {applied ? 'นำผลใส่ฟอร์มแล้ว' : 'นำผล AI มาใส่ฟอร์ม'}
            </button>
            {aiResult.word !== word && (
              <p>คุณเปลี่ยนคำศัพท์แล้ว กรุณาขอวิเคราะห์คำใหม่นี้อีกครั้ง</p>
            )}
            {applied && <p>ตรวจทานข้อมูลในฟอร์ม แล้วกดบันทึกคำเพื่อยืนยัน</p>}
          </section>
        )}

        {error && (
          <div role="alert" className="inline-error">
            <p>{error}</p>
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={onReload}
            >
              โหลดข้อมูลล่าสุด
            </button>
          </div>
        )}

        <button className="button primary" disabled={busy} type="submit">
          {busy ? (
            <LoaderCircle className="spin" size={18} aria-hidden="true" />
          ) : (
            <Save size={18} aria-hidden="true" />
          )}
          {busy ? 'กำลังบันทึก…' : 'บันทึกคำ'}
        </button>

        <p className="muted small">
          ฉบับวันที่ {new Date(entry.updatedAt).toLocaleString('th-TH')}{' '}
          (เก็บผู้แก้และประวัติทุกครั้ง)
        </p>
      </fieldset>
    </form>
  );
}
