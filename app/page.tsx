'use client';
import { useState } from 'react';
import {
  Link2,
  HelpCircle,
  Settings2,
  X,
  ArrowUpRight,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { useRoom } from './components/use-room';
import { Home } from './components/home';
import { GameBoard } from './components/game-board';
import { Dialog } from './components/dialog';

export default function Page() {
  const room = useRoom();
  const [modal, setModal] = useState<'rules' | 'setup' | 'leave' | 'close' | null>(null);
  const playing = room.game?.status === 'playing';

  return (
    <div className="app-shell" data-playing={playing ? 'true' : undefined}>
      <header className="site-header">
        <a
          className="brand"
          href="/"
          onClick={(e) => {
            e.preventDefault();
            if (room.session) setModal('leave');
            else window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          aria-label="คำต้องเชื่อม หน้าแรก"
        >
          <span className="brand-mark" aria-hidden="true">
            <Link2 size={22} />
          </span>
          <span>
            คำต้อง<span className="violet">เชื่อม</span>
            <small>เพื่อน คำ และความคิดไว</small>
          </span>
        </a>
        <nav aria-label="เมนูหลัก">
          <a className="nav-button" href="/checker">
            ตรวจคำซ้ำ
          </a>
          <a className="nav-button" href="/dictionary">
            คลังคำ
          </a>
          <button
            type="button"
            className="nav-button"
            onClick={() => setModal('rules')}
          >
            <HelpCircle size={18} aria-hidden="true" />
            <span>วิธีเล่น</span>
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

      {room.error && (
        <div className="global-error" role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <span>{room.error}</span>
          <button
            type="button"
            className="icon-button"
            aria-label="ปิดข้อความผิดพลาด"
            onClick={() => room.setError('')}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      )}

      {room.connectionError && (
        <div className="connection-error" role="status">
          <span>{room.connectionError}</span>
          <button
            type="button"
            className="text-button"
            onClick={() => void room.refresh()}
          >
            เชื่อมต่ออีกครั้ง
          </button>
          <button
            type="button"
            className="text-button"
            onClick={() => setModal('leave')}
          >
            กลับหน้าแรก
          </button>
        </div>
      )}

      {room.game ? (
        <GameBoard
          game={room.game}
          busy={room.busy}
          configured={Boolean(room.provider?.configured)}
          send={room.send}
          onSetup={() => setModal('setup')}
          onLeave={() => setModal('leave')}
          onCloseRoom={() => setModal('close')}
        />
      ) : room.session ? (
        <main id="main-content" className="loading-room">
          กำลังกลับเข้าวง…
        </main>
      ) : (
        <Home
          busy={room.busy}
          configured={Boolean(room.provider?.configured)}
          connect={room.connect}
          onSetup={() => setModal('setup')}
        />
      )}

      <footer className="site-footer">
        <span>
          <Link2 size={16} aria-hidden="true" /> คำต้องเชื่อม
        </span>
      </footer>

      {modal === 'rules' && (
        <Dialog title="เชื่อมคำยังไง?" onClose={() => setModal(null)}>
          <div className="rules-content">
            <p className="dialog-intro">
              ผลัดกันต่อคำนาม ให้ความหมายเชื่อมกับคำก่อนหน้า แล้วระวังพยางค์ที่เขียนซ้ำ
            </p>
            <ol>
              <li>
                <strong>เริ่มจากคำนามในฐานคำ และเลือกสุ่มคนเริ่มได้</strong>
                <p>
                  อ่านคำตั้งต้น แล้วให้ผู้เล่นคนแรก (เลือกสุ่มหรือเรียงตามชื่อได้) เชื่อมต่อด้วยคำนาม
                </p>
              </li>
              <li>
                <strong>ความหมาย คนในวงตัดสิน</strong>
                <p>
                  โมเดลแบ่งพยางค์และจัดประเภทเฉพาะคำที่ยังไม่มีในฐานข้อมูล โค้ดตรวจคำนามและเทียบพยางค์ ส่วนความเชื่อมโยงให้คนในวงตัดสิน
                </p>
              </li>
              <li>
                <strong>ห้ามใช้คำเดิมในเซ็ต และห้ามพยางค์ซ้ำกับคำก่อนหน้า</strong>
                <p>
                  คำเต็มตรวจเทียบทุกคำที่ยังมีผลในเซ็ต คำที่รีเซ็ตใช้ใหม่ได้
                  <br />
                  ทะเล ต่อ ทะเลสาบ ไม่ผ่าน เพราะซ้ำ “ทะ” และ “เล”
                  <br />
                  จันทร์ กับ จันทน์ เสียงเหมือนแต่เขียนต่างกัน ใช้ได้
                </p>
              </li>
              <li>
                <strong>กดส่งแล้วพักเวลา รอรับคำสำเร็จ</strong>
                <p>
                  นาฬิกาพักระหว่างส่งคำ เมื่อเซิร์ฟเวอร์รับคำสำเร็จจึงเปลี่ยนตาและเริ่มเวลาคนถัดไป ส่วนผลวิเคราะห์จากโมเดลตรวจย้อนหลังได้โดยไม่พักเกม หากพบคำผิด หมดเวลา หรือยอมแพ้ ผู้เล่นคนนั้นตกรอบในเซ็ต และคำที่ต่อท้ายคำผิดไม่นับ คนที่เหลือนับถอยหลัง 5 วินาทีแล้วเล่นต่อจากคำล่าสุดที่ใช้ได้
                </p>
              </li>
              <li>
                <strong>ใช้รูปคำนาม และชื่อผลงานจริง</strong>
                <p>
                  แปลงคำให้เป็นรูปคำนาม เช่น วิ่ง เป็น การวิ่ง, สุข เป็น ความสุข, แดง เป็น สีแดง
                  <br />
                  ชื่อเพลง ภาพยนตร์ และซีรีส์ใช้ได้แม้เป็นประโยคยาว ประโยคทั่วไปที่ไม่ใช่คำนามใช้ไม่ได้
                </p>
              </li>
              <li>
                <strong>จำเองตอนเล่น ตรวจร่วมกันตอนจบ</strong>
                <p>
                  ระหว่างเล่นเห็นเฉพาะคำล่าสุด เมื่อจบเซ็ตจึงเปิดรายการคำเพื่อแก้พยางค์และประเภท เจ้าของห้องยืนยันก่อนบันทึกคำแก้เข้าฐานข้อมูล
                </p>
              </li>
              <li>
                <strong>ชาเลนจ์ความเชื่อมโยง</strong>
                <p>
                  คนที่ยังอยู่ในเซ็ตซึ่งไม่ใช่เจ้าของคำและคนเล่นตาปัจจุบัน ชาเลนจ์คำล่าสุดได้ ต้องเหลืออย่างน้อย 3 คน เมื่อกดชาเลนจ์จะสลับเข้าโหมดชาเลนจ์แบบไม่จำกัดเวลา ให้คุยกันแล้วกดพร้อมโหวต จากนั้นผู้เล่นที่เหลือโหวตเลือก ช่วงนี้พักนาฬิกาต่อคำไว้
                </p>
                <p>
                  โหวตว่าเชื่อม ผู้ชาเลนจ์ตกรอบ; ไม่เชื่อม เจ้าของคำตกรอบ ผู้ชนะได้ 2 แต้ม ถ้าเสียงเท่ากันหรือไม่มีเสียง ให้ถือว่าคำเชื่อมกัน (ตัดสินโดยผู้เล่น ไม่ใช้โมเดล) แล้วกลับไปเล่นต่อตามกติกา
                </p>
              </li>
              <li>
                <strong>หนึ่งรอบเลือกได้ 3 หรือ 5 เซ็ต (ปรับเวลาในห้องรอได้)</strong>
                <p>
                  คัดคนแพ้ออกจนเหลือผู้ชนะเซ็ตเพียงคนเดียว แล้วทุกคนกลับมาเล่นเซ็ตถัดไป แต่ละเซ็ตเริ่มคำใหม่ (ปรับเวลาต่อตาและสุ่ม/เรียงคนเริ่มได้ในหน้าห้องรอ) รวมแต้มทุกเซ็ตเพื่อสรุปรอบใหญ่ สามคนสุดท้ายได้คนละ 1 แต้ม ผู้ชนะได้เพิ่ม 2 รวมเป็น 3 แต้ม คะแนนชาเลนจ์ได้เพิ่มแยกต่างหาก (+2 แต้ม)
                </p>
              </li>
              <li>
                <strong>โหมดพักตรวจคำ (เจ้าของห้อง)</strong>
                <p>
                  เจ้าของห้องกด “พักตรวจคำ” ระหว่างเล่นได้: ในห้องออนไลน์จะพักเฉพาะเจ้าของห้องและข้ามตาให้เพื่อนเล่นต่อ (ถ้าขณะพักมีเพื่อนเล่นต่อเหลือ 1 คน เซ็ตจะจบและเพื่อนคนนั้นชนะทันที) เมื่อตรวจคำเสร็จกด “กลับเข้าเกม” เพื่อร่วมต่อคำต่อได้หากเซ็ตยังไม่จบ ส่วนโหมดเครื่องเดียวกันจะหยุดเวลาทั้งวงชั่วคราวแล้วกดกลับไปเล่นต่อจากคำเดิมได้
                </p>
              </li>
              <li>
                <strong>การปิดห้องและโอนสิทธิ์เจ้าของห้อง</strong>
                <p>
                  เจ้าของห้องกด “ปิดห้อง” ได้ทุกเมื่อเพื่อยุติวงและลบห้องสำหรับทุกคนทันที หากเจ้าของห้องออนไลน์กดแค่ “ออกจากห้อง” ระบบจะโอนสิทธิ์ให้เพื่อนคนถัดไป ส่วนห้องที่ไม่มีผู้เล่นเหลือหรือไม่มีการใช้งานครบ 1 ชั่วโมงจะถูกปิดอัตโนมัติ
                </p>
              </li>
            </ol>
            <div className="rule-callout">
              แต้มสะสมต่อข้ามเซ็ตและข้ามรอบในห้องเดิม
              <br />
              เมื่อมีผู้เล่นไม่ถึง 3 คน ทุกคนเป็นกลุ่มสุดท้ายและได้คนละ 1 แต้ม
            </div>
            <button
              type="button"
              className="button primary wide"
              onClick={() => setModal(null)}
            >
              เข้าใจแล้ว มาเชื่อมคำกัน
            </button>
          </div>
        </Dialog>
      )}

      {modal === 'setup' && (
        <Dialog title="ระบบวิเคราะห์คำ" onClose={() => setModal(null)}>
          <div
            className={`provider-state ${room.provider?.configured ? 'ready' : ''}`}
          >
            {room.provider?.configured ? (
              <CheckCircle2 size={22} aria-hidden="true" />
            ) : (
              <AlertCircle size={22} aria-hidden="true" />
            )}
            <div>
              <strong>
                {room.provider?.configured
                  ? 'เชื่อม Gemini แล้ว'
                  : 'ยังไม่ได้เชื่อม Gemini'}
              </strong>
              <p>
                {room.provider?.configured
                  ? 'โมเดลพร้อมแบ่งพยางค์และจัดประเภทคำใหม่ คำแรกสุ่มจากฐานคำ'
                  : 'เจ้าของเว็บต้องตั้ง API Key ที่เซิร์ฟเวอร์ก่อน'}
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
            <p className="small">
              โควตาฟรีขึ้นกับบัญชี ไม่มีการเปลี่ยนไปใช้บริการเสียเงินอัตโนมัติ หากตรวจไม่สำเร็จ คำจะยังอยู่ในสถานะรอตรวจ
            </p>
            <p className="small">
              คีย์เก็บที่เซิร์ฟเวอร์เท่านั้น ผู้เล่นไม่ต้องใส่คีย์
            </p>
          </div>
          <button
            type="button"
            className="button subtle wide"
            onClick={() => void room.refreshProvider()}
          >
            <Settings2 size={18} aria-hidden="true" />
            ตรวจการเชื่อมต่ออีกครั้ง
          </button>
        </Dialog>
      )}

      {modal === 'leave' && (
        <Dialog title="ออกจากห้อง?" onClose={() => setModal(null)}>
          <p className="dialog-intro">
            {room.game?.mode === 'shared'
              ? 'วงที่เล่นบนเครื่องนี้จะถูกปิด และนำทุกชื่อออกจากห้อง'
              : room.game?.isHost
                ? 'คุณเป็นเจ้าของห้อง: หากกด “ออกจากห้อง” ระบบจะโอนสิทธิ์ให้เพื่อนคนถัดไป หรือเลือก “ปิดห้องถาวร” เพื่อยุติวงสำหรับทุกคนทันที'
                : 'ชื่อของคุณจะถูกนำออกจากห้อง ห้องจะปิดเมื่อไม่มีใครเหลือ'}
          </p>
          {room.error && (
            <p role="alert" className="inline-error">
              {room.error}
            </p>
          )}
          <div className="dialog-actions">
            <button
              type="button"
              className="button subtle"
              disabled={room.busy}
              onClick={() => setModal(null)}
            >
              อยู่ในวงต่อ
            </button>
            {room.game?.isHost && room.game.mode === 'online' && (
              <button
                type="button"
                className="button subtle danger-text"
                disabled={room.busy}
                onClick={async () => {
                  if (await room.closeRoom()) setModal(null);
                }}
              >
                ปิดห้องถาวร
              </button>
            )}
            <button
              type="button"
              className="button primary"
              disabled={room.busy}
              onClick={async () => {
                if (await room.leave()) setModal(null);
              }}
            >
              {room.busy ? 'กำลังออกจากห้อง…' : 'ยืนยันออกจากห้อง'}
            </button>
          </div>
        </Dialog>
      )}

      {modal === 'close' && (
        <Dialog title="ปิดห้องนี้ถาวร?" onClose={() => setModal(null)}>
          <p className="dialog-intro">
            {room.game?.mode === 'shared'
              ? 'วงที่เล่นบนเครื่องนี้จะถูกปิดทันที และลบข้อมูลห้องนี้ออกจากระบบ'
              : 'สมาชิกทุกคนในห้องจะออกจากวงทันที และห้องนี้จะถูกลบไม่สามารถกลับเข้าด้วยรหัสเดิมได้อีก'}
          </p>
          {room.error && (
            <p role="alert" className="inline-error">
              {room.error}
            </p>
          )}
          <div className="dialog-actions">
            <button
              type="button"
              className="button subtle"
              disabled={room.busy}
              onClick={() => setModal(null)}
            >
              ยังไม่ปิด
            </button>
            <button
              type="button"
              className="button primary"
              disabled={room.busy}
              onClick={async () => {
                if (await room.closeRoom()) setModal(null);
              }}
            >
              {room.busy ? 'กำลังปิดห้อง…' : 'ยืนยันปิดห้อง'}
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
