'use client';
import { useEffect, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { isLineInAppBrowser } from '@/lib/mobile-ux';

const DISMISS_KEY = 'khamtongchaeum-line-banner-dismissed';

export function LineBrowserBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!isLineInAppBrowser()) return;
    try {
      if (sessionStorage.getItem(DISMISS_KEY) === '1') return;
    } catch {
      /* ignore blocked storage */
    }
    setVisible(true);
  }, []);

  if (!visible) return null;

  return (
    <div className="line-iab-banner" role="region" aria-label="คำแนะนำสำหรับแอป LINE">
      <ExternalLink size={16} aria-hidden="true" />
      <span>
        เปิดผ่าน LINE อยู่ — แตะเมนู <strong>(⋯)</strong> มุมขวาบน → เลือก{' '}
        <strong>เปิดในเบราว์เซอร์เริ่มต้น</strong> (Chrome/Safari) เพื่อประสบการณ์ที่ลื่นกว่า
      </span>
      <button
        type="button"
        className="icon-button"
        aria-label="ปิดคำแนะนำ"
        onClick={() => {
          setVisible(false);
          try {
            sessionStorage.setItem(DISMISS_KEY, '1');
          } catch {
            /* ignore blocked storage */
          }
        }}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
