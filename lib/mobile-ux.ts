'use client';
import { useEffect } from 'react';

export function isLineInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Line\//i.test(navigator.userAgent);
}

function execCommandCopy(text: string): boolean {
  if (typeof document === 'undefined') return false;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  try {
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

/**
 * Copies text synchronously inside a user tap/click handler.
 * LINE and older Android WebViews often reject async clipboard writes outside the gesture stack.
 */
export function copyTextSync(text: string): boolean {
  if (typeof window === 'undefined') return false;
  if (!isLineInAppBrowser() && navigator.clipboard && window.isSecureContext) {
    try {
      void navigator.clipboard.writeText(text).catch(() => {
        execCommandCopy(text);
      });
      return true;
    } catch {
      return execCommandCopy(text);
    }
  }
  const copied = execCommandCopy(text);
  if (copied) return true;
  if (navigator.clipboard && window.isSecureContext) {
    try {
      void navigator.clipboard.writeText(text).catch(() => {});
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export async function shareInvite(params: {
  title: string;
  text: string;
  url: string;
}): Promise<'shared' | 'copied' | 'failed'> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share(params);
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'failed';
      }
    }
  }
  return copyTextSync(params.url) ? 'copied' : 'failed';
}

export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;

    const acquire = async () => {
      try {
        if (!cancelled && document.visibilityState === 'visible') {
          sentinel = await navigator.wakeLock.request('screen');
        }
      } catch {
        /* unsupported, low-battery mode, or permission denied */
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void acquire();
    };

    void acquire();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      void sentinel?.release().catch(() => {});
    };
  }, [active]);
}

export function useVisualViewportHeight() {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const update = () => {
      const h = window.visualViewport?.height ?? window.innerHeight;
      document.documentElement.style.setProperty('--app-vh', `${Math.round(h)}px`);
    };
    update();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', update);
    window.addEventListener('resize', update);
    return () => {
      vv?.removeEventListener('resize', update);
      window.removeEventListener('resize', update);
    };
  }, []);
}
