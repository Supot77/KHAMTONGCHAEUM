import type { Metadata, Viewport } from 'next';
import { Mitr, Sarabun } from 'next/font/google';
import './globals.css';

const mitr = Mitr({
  subsets: ['thai', 'latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mitr',
  display: 'swap',
});

const sarabun = Sarabun({
  subsets: ['thai', 'latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sarabun',
  display: 'swap',
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  interactiveWidget: 'resizes-content',
  themeColor: '#f3f4fe',
};

export const metadata: Metadata = {
  title: 'คำต้องเชื่อม · ชวนเพื่อนมาต่อคำ',
  description: 'เกมต่อคำนามกับเพื่อน เล่นเครื่องเดียวหรือห้องออนไลน์ ส่งคำแล้วเล่นต่อได้ทันที พร้อมตรวจพยางค์ซ้ำย้อนหลัง',
  icons: { icon: '/favicon.svg' },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="th" className={`${mitr.variable} ${sarabun.variable}`}>
      <body>
        <a className="skip-link" href="#main-content">ข้ามไปยังเนื้อหาหลัก</a>
        {children}
      </body>
    </html>
  );
}
