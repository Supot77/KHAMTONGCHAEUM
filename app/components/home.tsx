'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  MonitorSmartphone,
  Users,
  Plus,
  X,
  Link2,
  ArrowUpRight,
  Timer,
  Infinity as InfinityIcon,
  Shuffle,
  ListOrdered,
  ClipboardCheck,
  ChevronRight,
  LogIn,
  Sparkles,
} from 'lucide-react';
import { CHECKER_INIT_KEY } from './checker-board';

type Props = {
  busy: boolean;
  configured: boolean;
  connect: (
    action: 'create' | 'join',
    payload: Record<string, unknown>
  ) => Promise<boolean>;
  onSetup: () => void;
};

type PlayMode = 'shared' | 'online' | 'checker';

const NICKNAME_KEY = 'khamtongchaeum-nickname-v1';

const MODE_LABELS: Record<PlayMode, string> = {
  online: 'ห้องออนไลน์',
  shared: 'เครื่องเดียวกัน',
  checker: 'โหมดกรรมการตรวจคำซ้ำ',
};

export function Home({ busy, configured, connect, onSetup }: Props) {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2>(1);
  const [mode, setMode] = useState<PlayMode>('online');
  const [join, setJoin] = useState(true);
  const [names, setNames] = useState(['', '']);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [seconds, setSeconds] = useState(30);
  const [setsPerRound, setSetsPerRound] = useState<3 | 5>(5);
  const [randomStarter, setRandomStarter] = useState(true);
  const [checkerStart, setCheckerStart] = useState<'blank' | 'random' | 'custom'>('blank');
  const [checkerSeed, setCheckerSeed] = useState('');
  const [checkerManual, setCheckerManual] = useState(false);
  const [savedCheckerCount, setSavedCheckerCount] = useState(0);

  useEffect(() => {
    try {
      const savedName = localStorage.getItem(NICKNAME_KEY);
      if (savedName) {
        setName(savedName);
        setNames((prev) => (prev[0] ? prev : [savedName, ...prev.slice(1)]));
      }
      const raw = localStorage.getItem('khamtongchaeum-checker-v1');
      if (raw) {
        const parsed = JSON.parse(raw) as { items?: unknown[] };
        if (Array.isArray(parsed.items)) {
          setSavedCheckerCount(parsed.items.length);
        }
      }
    } catch {
      /* ignore blocked storage */
    }
  }, []);

  function chooseMode(next: PlayMode) {
    setMode(next);
    setStep(2);
  }

  function rememberNickname(value: string) {
    const clean = value.trim();
    if (!clean) return;
    try {
      localStorage.setItem(NICKNAME_KEY, clean);
    } catch {
      /* ignore blocked storage */
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (mode === 'checker') {
      try {
        sessionStorage.setItem(
          CHECKER_INIT_KEY,
          JSON.stringify({
            startType: checkerStart,
            seedText: checkerStart === 'custom' ? checkerSeed : undefined,
            manualMode: checkerManual,
          })
        );
      } catch {
        /* ignore blocked storage */
      }
      router.push('/checker');
      return;
    }
    if (mode === 'online') rememberNickname(name);
    else if (names[0]) rememberNickname(names[0]);

    await connect(mode === 'online' && join ? 'join' : 'create', {
      mode,
      names,
      name,
      code: code.toUpperCase().trim(),
      seconds,
      setsPerRound,
      randomStarter,
    });
  }

  return (
    <main id="main-content" className="home-layout">
      <section className="intro">
        <h1>
          ต่อคำให้<span className="violet">ไหล</span>{' '}
          <br />
          อย่าให้พยางค์<span className="underline-coral">ซ้ำ</span>
        </h1>
        <p className="intro-description">
          หนึ่งคำ เชื่อมไปได้อีกหลายเรื่อง{' '}
          <br />
          ชวนเพื่อนมาต่อคำนาม แล้วดูว่าใครจะไปได้ไกลกว่า
        </p>

        <div
          className="word-art"
          aria-label="ตัวอย่าง ทะเล เชื่อมกับ ปลา เชื่อมกับ แมว"
        >
          <span className="art-caption">ความหมายเชื่อมกัน พยางค์ไม่ซ้ำ</span>
          <div className="art-chain">
            <span className="art-tile art-one">
              ทะเล<span>ทะ / เล</span>
            </span>
            <Link2 className="art-connector" aria-hidden="true" />
            <span className="art-tile art-two">
              ปลา<span>ปลา</span>
            </span>
            <Link2 className="art-connector" aria-hidden="true" />
            <span className="art-tile art-three">
              แมว<span>แมว</span>
            </span>
          </div>
          <div className="art-footnote">
            <Users size={15} aria-hidden="true" />
            <span>ความเชื่อมโยง เพื่อนในวงเป็นคนตัดสิน</span>
          </div>
        </div>

        <div className="home-facts">
          <span>
            <Users size={16} aria-hidden="true" /> 2 ถึง 8 คน
          </span>
          <span>
            <Timer size={16} aria-hidden="true" /> ตั้งเวลาได้
          </span>
          <span>
            <Shuffle size={16} aria-hidden="true" /> สุ่มคนเริ่มได้
          </span>
        </div>
      </section>

      <section className="setup-card" aria-labelledby="setup-heading">
        {step === 1 ? (
          <>
            <div className="wizard-head">
              <span className="wizard-step-pill">ขั้นที่ 1 / 2</span>
            </div>
            <h2 id="setup-heading">เลือกโหมดที่ต้องการเล่น</h2>
            <p className="muted">กดเลือก 1 แบบ เพื่อไปกรอกชื่อและตั้งค่าเฉพาะโหมด</p>

            <div className="wizard-mode-stack" role="group" aria-label="เลือกโหมดเล่น">
              <button
                type="button"
                className="wizard-mode-card"
                onClick={() => chooseMode('online')}
              >
                <span className="wizard-mode-icon" aria-hidden="true">
                  <Users size={22} />
                </span>
                <span className="wizard-mode-copy">
                  <strong>ห้องออนไลน์ (คนละเครื่อง)</strong>
                  <span>สร้างห้องรับรหัส 6 หลัก หรือกรอกรหัสเข้าห้องเพื่อน</span>
                </span>
                <ChevronRight size={20} className="wizard-chevron" aria-hidden="true" />
              </button>

              <button
                type="button"
                className="wizard-mode-card"
                onClick={() => chooseMode('shared')}
              >
                <span className="wizard-mode-icon" aria-hidden="true">
                  <MonitorSmartphone size={22} />
                </span>
                <span className="wizard-mode-copy">
                  <strong>เล่นเครื่องเดียวกัน</strong>
                  <span>นั่งด้วยกัน ผลัดกันพิมพ์ 2–8 คนในมือถือเครื่องเดียว</span>
                </span>
                <ChevronRight size={20} className="wizard-chevron" aria-hidden="true" />
              </button>

              <button
                type="button"
                className="wizard-mode-card"
                onClick={() => chooseMode('checker')}
              >
                <span className="wizard-mode-icon" aria-hidden="true">
                  <ClipboardCheck size={22} />
                </span>
                <span className="wizard-mode-copy">
                  <strong>โหมดกรรมการตรวจคำซ้ำ</strong>
                  <span>
                    เล่นปากเปล่า / หน้าชั้น พิมพ์ตรวจคำซ้ำทันทีไม่ต้องสร้างห้อง
                  </span>
                  {savedCheckerCount > 0 && (
                    <small className="wizard-saved-note">
                      มีรอบค้างอยู่ {savedCheckerCount} คำ
                    </small>
                  )}
                </span>
                <ChevronRight size={20} className="wizard-chevron" aria-hidden="true" />
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="wizard-head wizard-head-split">
              <button
                type="button"
                className="text-button wizard-back"
                onClick={() => setStep(1)}
              >
                <ArrowLeft size={16} aria-hidden="true" /> เปลี่ยนโหมด
              </button>
              <span className="wizard-step-pill">ขั้นที่ 2 / 2 · {MODE_LABELS[mode]}</span>
            </div>

            {mode === 'online' && (
              <>
                <h2 id="setup-heading">ตั้งค่าห้องออนไลน์</h2>
                <p className="muted">เลือกเข้าห้องเพื่อน หรือสร้างห้องใหม่เป็นเจ้าของห้อง</p>
                <div className="tabs wizard-submode-tabs" role="tablist" aria-label="ตัวเลือกห้องออนไลน์">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={join}
                    className={join ? 'active' : ''}
                    onClick={() => setJoin(true)}
                  >
                    <LogIn size={15} aria-hidden="true" /> เข้าห้องเพื่อน
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={!join}
                    className={!join ? 'active' : ''}
                    onClick={() => setJoin(false)}
                  >
                    <Sparkles size={15} aria-hidden="true" /> สร้างห้องใหม่
                  </button>
                </div>
              </>
            )}

            {mode === 'shared' && (
              <>
                <h2 id="setup-heading">ใส่ชื่อและกติกาในวง</h2>
                <p className="muted">ใส่ชื่อผู้เล่น 2–8 คน แล้วปรับเวลาและจำนวนเซ็ต</p>
              </>
            )}

            {mode === 'checker' && (
              <>
                <h2 id="setup-heading">ตั้งค่าโหมดกรรมการตรวจคำซ้ำ</h2>
                <p className="muted">ไม่ต้องใส่ชื่อผู้เล่น เลือกคำเริ่มและกดเปิดกระดานได้เลย</p>
              </>
            )}

            <form onSubmit={submit} className="setup-form wizard-form">
              {mode === 'checker' ? (
                <>
                  {savedCheckerCount > 0 && (
                    <button
                      type="button"
                      className="button primary wide"
                      onClick={() => router.push('/checker')}
                    >
                      เปิดต่อจากรอบเดิม ({savedCheckerCount} คำ)
                      <ArrowRight size={18} aria-hidden="true" />
                    </button>
                  )}

                  <fieldset className="time-field">
                    <legend>การเริ่มคำแรก</legend>
                    <div className="time-options starter-options">
                      <button
                        type="button"
                        className={checkerStart === 'blank' ? 'active' : ''}
                        aria-pressed={checkerStart === 'blank'}
                        onClick={() => setCheckerStart('blank')}
                      >
                        เริ่มจากว่าง
                      </button>
                      <button
                        type="button"
                        className={checkerStart === 'random' ? 'active' : ''}
                        aria-pressed={checkerStart === 'random'}
                        onClick={() => setCheckerStart('random')}
                      >
                        <Shuffle size={15} aria-hidden="true" /> สุ่มจากฐานคำ
                      </button>
                      <button
                        type="button"
                        className={checkerStart === 'custom' ? 'active' : ''}
                        aria-pressed={checkerStart === 'custom'}
                        onClick={() => setCheckerStart('custom')}
                      >
                        พิมพ์คำเอง
                      </button>
                    </div>
                  </fieldset>

                  {checkerStart === 'custom' && (
                    <div>
                      <label className="field-label" htmlFor="checker-home-seed">
                        คำตั้งต้นของรอบ
                      </label>
                      <input
                        id="checker-home-seed"
                        placeholder="เช่น ทะเล"
                        required
                        maxLength={200}
                        autoComplete="off"
                        value={checkerSeed}
                        onChange={(e) => setCheckerSeed(e.target.value)}
                      />
                    </div>
                  )}

                  <label className="manual-option">
                    <input
                      type="checkbox"
                      checked={checkerManual}
                      onChange={(e) => setCheckerManual(e.target.checked)}
                    />
                    <span>
                      ตรวจเอง (ไม่ใช้ AI)
                      <small>ตรวจคำเต็มซ้ำทันที และแบ่งพยางค์เองเมื่อต้องการ</small>
                    </span>
                  </label>
                </>
              ) : mode === 'shared' ? (
                <fieldset>
                  <legend>
                    ใครอยู่ในวงบ้าง?{' '}
                    <span className="field-hint">{names.length}/8 คน</span>
                  </legend>
                  <div className="name-grid">
                    {names.map((value, i) => (
                      <div className="name-field" key={i}>
                        <span className={`avatar color-${i % 4}`} aria-hidden="true">
                          {i + 1}
                        </span>
                        <input
                          aria-label={`ชื่อผู้เล่น ${i + 1}`}
                          placeholder={`ผู้เล่น ${i + 1}`}
                          required
                          maxLength={20}
                          autoComplete="off"
                          value={value}
                          onChange={(e) =>
                            setNames(
                              names.map((n, index) => (index === i ? e.target.value : n))
                            )
                          }
                        />
                        {names.length > 2 && (
                          <button
                            type="button"
                            className="remove-name"
                            aria-label={`ลบผู้เล่น ${i + 1}`}
                            onClick={() =>
                              setNames(names.filter((_, index) => index !== i))
                            }
                          >
                            <X size={16} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  {names.length < 8 && (
                    <button
                      className="text-button add-player"
                      type="button"
                      onClick={() => setNames([...names, ''])}
                    >
                      <Plus size={16} aria-hidden="true" /> เพิ่มผู้เล่น
                    </button>
                  )}
                </fieldset>
              ) : (
                <>
                  <label className="field-label" htmlFor="player-name">
                    ชื่อเล่นของคุณ
                  </label>
                  <input
                    id="player-name"
                    placeholder="เช่น นนท์ / พิมพ์ชื่อให้เพื่อนจำง่าย"
                    autoComplete="nickname"
                    required
                    maxLength={20}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                  {join && (
                    <>
                      <label className="field-label" htmlFor="room-code">
                        รหัสห้อง 6 หลัก (ถามจากเพื่อนที่สร้างห้อง)
                      </label>
                      <input
                        className="code-input"
                        id="room-code"
                        placeholder="ABC234"
                        required
                        minLength={6}
                        maxLength={6}
                        autoComplete="off"
                        value={code}
                        onChange={(e) =>
                          setCode(
                            e.target.value.toUpperCase().replace(/[^A-Z2-9]/g, '')
                          )
                        }
                      />
                    </>
                  )}
                </>
              )}

              {mode !== 'checker' && !(mode === 'online' && join) && (
                <>
                  <fieldset className="time-field">
                    <legend>
                      <Timer size={16} aria-hidden="true" /> เวลาต่อตา
                    </legend>
                    <div className="time-options">
                      {[15, 30, 45, 60, 0].map((time) => (
                        <button
                          key={time}
                          type="button"
                          className={seconds === time ? 'active' : ''}
                          aria-pressed={seconds === time}
                          aria-label={time ? `${time} วินาที` : 'ไม่จับเวลา'}
                          onClick={() => setSeconds(time)}
                        >
                          {time || <InfinityIcon size={18} aria-hidden="true" />}
                        </button>
                      ))}
                      <span>วินาที</span>
                    </div>
                    <p className="field-caption">
                      ปรับเวลาเพิ่มหรือลดในหน้าห้องรอได้ก่อนเริ่มเกม
                    </p>
                  </fieldset>

                  <fieldset className="time-field">
                    <legend>จำนวนเซ็ตต่อรอบ</legend>
                    <div className="time-options">
                      {([3, 5] as const).map((count) => (
                        <button
                          key={count}
                          type="button"
                          className={setsPerRound === count ? 'active' : ''}
                          aria-pressed={setsPerRound === count}
                          onClick={() => setSetsPerRound(count)}
                        >
                          {count} เซ็ต
                        </button>
                      ))}
                    </div>
                    <p className="field-caption">
                      แต่ละเซ็ตเริ่มคำใหม่ และรวมแต้มเมื่อครบเซ็ตที่เลือก
                    </p>
                  </fieldset>

                  <fieldset className="time-field">
                    <legend>
                      <Shuffle size={16} aria-hidden="true" /> ผู้เล่นเริ่มต้น
                    </legend>
                    <div className="time-options starter-options">
                      <button
                        type="button"
                        className={randomStarter ? 'active' : ''}
                        aria-pressed={randomStarter}
                        onClick={() => setRandomStarter(true)}
                      >
                        <Shuffle size={16} aria-hidden="true" /> สุ่มคนเริ่ม
                      </button>
                      <button
                        type="button"
                        className={!randomStarter ? 'active' : ''}
                        aria-pressed={!randomStarter}
                        onClick={() => setRandomStarter(false)}
                      >
                        <ListOrdered size={16} aria-hidden="true" /> ตามลำดับ
                      </button>
                    </div>
                    <p className="field-caption">
                      {randomStarter
                        ? 'สุ่มผู้เล่นเริ่มคำแรกใหม่ทุกเซ็ต และกดสุ่มดูล่วงหน้าในห้องรอได้'
                        : 'เริ่มจากผู้เล่นคนแรกในรายชื่อตามลำดับ'}
                    </p>
                  </fieldset>
                </>
              )}

              <button
                className={
                  mode === 'checker' && savedCheckerCount > 0
                    ? 'button subtle wide'
                    : 'button primary wide'
                }
                disabled={busy}
                type="submit"
              >
                {mode === 'checker'
                  ? savedCheckerCount > 0
                    ? 'เริ่มรอบใหม่ในโหมดตรวจคำซ้ำ'
                    : 'เปิดโหมดตรวจคำซ้ำ'
                  : busy
                    ? 'กำลังเปิดวง…'
                    : mode === 'shared'
                      ? 'ตั้งวงเลย'
                      : join
                        ? 'เข้าห้องเพื่อน'
                        : 'สร้างห้องของเรา'}
                <ArrowRight size={18} aria-hidden="true" />
              </button>
            </form>
          </>
        )}

        <div className="setup-bottom">
          <span
            className={`small-dot ${configured ? 'green' : ''}`}
            aria-hidden="true"
          />
          <span>
            {configured ? 'พร้อมตรวจคำอัตโนมัติ' : 'ยังไม่ได้เชื่อมระบบตรวจคำ'}
          </span>
          {!configured && (
            <button type="button" className="text-button" onClick={onSetup}>
              ตั้งค่า <ArrowUpRight size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
