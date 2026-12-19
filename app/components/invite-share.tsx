'use client';
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Link2, QrCode, Share2 } from 'lucide-react';
import { buildInviteUrl } from '@/lib/invite';
import { copyTextSync, shareInvite } from '@/lib/mobile-ux';

export function InviteShare({ code }: { code: string }) {
  const [origin, setOrigin] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [qrSvg, setQrSvg] = useState('');

  useEffect(() => {
    if (typeof window !== 'undefined') setOrigin(window.location.origin);
  }, []);

  const inviteUrl = origin ? buildInviteUrl(origin, code) : `/?room=${code}`;

  useEffect(() => {
    if (!showQr || !origin) return;
    let cancelled = false;
    void QRCode.toString(inviteUrl, {
      type: 'svg',
      width: 176,
      margin: 2,
      color: { dark: '#1b1c36', light: '#ffffff' },
    })
      .then((svg) => {
        if (!cancelled) setQrSvg(svg);
      })
      .catch(() => {
        if (!cancelled) setQrSvg('');
      });
    return () => {
      cancelled = true;
    };
  }, [showQr, origin, inviteUrl]);

  function onCopyLink() {
    if (copyTextSync(inviteUrl)) {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    }
  }

  async function onShare() {
    const result = await shareInvite({
      title: `คำต้องเชื่อม · ห้อง ${code}`,
      text: `ชวนมาเล่นคำต้องเชื่อมด้วยกัน! รหัสห้อง ${code}`,
      url: inviteUrl,
    });
    if (result === 'copied') {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    }
  }

  return (
    <div className="invite-share">
      <div className="invite-share-actions">
        <button type="button" className="button subtle small-button" onClick={onCopyLink}>
          {copiedLink ? <Check size={15} aria-hidden="true" /> : <Link2 size={15} aria-hidden="true" />}
          {copiedLink ? 'คัดลอกลิงก์แล้ว' : 'คัดลอกลิงก์เชิญ'}
        </button>
        <button type="button" className="button subtle small-button" onClick={() => void onShare()}>
          <Share2 size={15} aria-hidden="true" />
          แชร์ให้เพื่อน
        </button>
        <button
          type="button"
          className={`button subtle small-button ${showQr ? 'is-open' : ''}`}
          aria-expanded={showQr}
          onClick={() => setShowQr((prev) => !prev)}
        >
          <QrCode size={15} aria-hidden="true" />
          QR Code
        </button>
      </div>
      {showQr && qrSvg && (
        <div className="invite-qr-box" aria-label={`QR Code เข้าห้อง ${code}`}>
          <img
            src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg)}`}
            alt={`สแกนเพื่อเข้าห้อง ${code}`}
            width={176}
            height={176}
          />
          <small>สแกนเพื่อเปิดเข้าห้อง {code} ทันที</small>
        </div>
      )}
    </div>
  );
}
