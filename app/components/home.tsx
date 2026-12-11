'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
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

export function Home({ busy, configured, connect, onSetup }: Props) {
  const router = useRouter();
  const [mode, setMode] = useState<'shared' | 'online' | 'checker'>('shared');
  const [join, setJoin] = useState(false);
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
          ต่อคำให้<span className="violet">ไหล</span>
          <br />
          อย่าให้พยางค์<span className="underline-coral">ซ้ำ</span>
        </h1>
        <p className="intro-description">
          หนึ่งคำ เชื่อมไปได้อีกหลายเรื่อง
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
        <h2 id="setup-heading">วันนี้เล่นแบบไหนดี?</h2>
        <p className="muted">เลือกโหมด แล้วชวนเพื่อนมาเชื่อมคำ</p>

        <div className="mode-options mode-options-three">
          <button
            type="button"
            className={`mode-option ${mode === 'shared' ? 'selected' : ''}`}
            aria-pressed={mode === 'shared'}
            onClick={() => setMode('shared')}
          >
            <MonitorSmartphone size={22} aria-hidden="true" />
            <strong>เครื่องเดียวกัน</strong>
            <span>ผลัดกันพิมพ์ในวง</span>
            <i className="radio-dot" aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`mode-option ${mode === 'online' ? 'selected' : ''}`}
            aria-pressed={mode === 'online'}
            onClick={() => setMode('online')}
          >
            <Users size={22} aria-hidden="true" />
            <strong>ห้องออนไลน์</strong>
            <span>คนละเครื่อง ก็เล่นได้</span>
            <i className="radio-dot" aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`mode-option ${mode === 'checker' ? 'selected' : ''}`}
            aria-pressed={mode === 'checker'}
            onClick={() => setMode('checker')}
          >
            <ClipboardCheck size={22} aria-hidden="true" />
            <strong>ตรวจคำซ้ำ</strong>
            <span>โหมดกรรมการเล่นหน้าชั้น</span>
            <i className="radio-dot" aria-hidden="true" />
          </button>
        </div>

        {mode === 'online' && (
          <div className="tabs">
            <button
              type="button"
              aria-pressed={!join}
              className={!join ? 'active' : ''}
              onClick={() => setJoin(false)}
            >
              สร้างห้อง
            </button>
            <button
              type="button"
              aria-pressed={join}
              className={join ? 'active' : ''}
              onClick={() => setJoin(true)}
            >
              เข้าห้องเพื่อน
            </button>
          </div>
        )}

        <form onSubmit={submit} className="setup-form">
          {mode === 'checker' ? (
            <>
              <div className="checker-home-summary">
                <strong>โหมดกรรมการสำหรับเล่นออฟไลน์ / หน้าชั้นเรียน</strong>
                <p className="field-caption">
                  ไม่ต้องสร้างห้องหรือใส่ชื่อผู้เล่น พิมพ์คำที่ผู้เล่นพูดทีละคำเพื่อตรวจคำเต็มซ้ำ พยางค์ซ้ำ และชนิดคำนามด้วยฐานคำและ AI พร้อมแสดงลำดับคำทั้งหมด
                </p>
              </div>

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

              {savedCheckerCount > 0 && (
                <button
                  type="button"
                  className="button subtle wide"
                  onClick={() => router.push('/checker')}
                >
                  เปิดต่อจากรอบเดิม ({savedCheckerCount} คำ)
                </button>
              )}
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
                placeholder="ชื่อที่เพื่อนเรียก"
                autoComplete="nickname"
                required
                maxLength={20}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              {join && (
                <>
                  <label className="field-label" htmlFor="room-code">
                    รหัสห้อง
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

          <button className="button primary wide" disabled={busy} type="submit">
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
