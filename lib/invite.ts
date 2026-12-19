const ALLOWED_CODE_CHAR = /[^ABCDEFGHJKLMNPQRSTUVWXYZ23456789]/g;

export function sanitizeRoomCode(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw.toUpperCase().replace(ALLOWED_CODE_CHAR, '').slice(0, 6);
}

export function parseRoomFromSearch(search: string): string | null {
  try {
    const params = new URLSearchParams(search);
    const code = sanitizeRoomCode(params.get('room'));
    return code.length === 6 ? code : null;
  } catch {
    return null;
  }
}

export function buildInviteUrl(origin: string, code: string): string {
  const clean = sanitizeRoomCode(code);
  const base = origin.replace(/\/+$/, '');
  return `${base}/?room=${encodeURIComponent(clean)}`;
}
