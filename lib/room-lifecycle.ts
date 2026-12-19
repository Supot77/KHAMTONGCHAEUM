export const ROOM_IDLE_MS = 60 * 60 * 1000;
export const PRESENCE_INTERVAL_MS = 30 * 1000;
export const ONLINE_MS = 75 * 1000;
export const HOST_OFFLINE_MS = 2 * 60 * 1000;
export const CREATE_LIMIT_MAX = 10;
export const CREATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
// Zero is the compatibility default for rooms created by an older app deployment.
export const ROOM_ACTIVITY_SQL = 'COALESCE(NULLIF(last_active_at,0),updated_at)';
// Race-safe batched deletion: recheck idle timestamp on the outer DELETE so a concurrent heartbeat cannot be lost.
export const DELETE_EXPIRED_ROOMS_SQL = `DELETE FROM rooms WHERE ${ROOM_ACTIVITY_SQL} <= ? AND code IN (SELECT code FROM rooms WHERE ${ROOM_ACTIVITY_SQL} <= ? LIMIT 1000) RETURNING code`;
export const DELETE_EXPIRED_LIMITS_SQL = `DELETE FROM creation_limits WHERE key IN (SELECT key FROM creation_limits WHERE reset_at <= ? LIMIT 1000) RETURNING key`;
export const DELETE_ORPHAN_PRESENCE_SQL = `DELETE FROM room_presence WHERE code NOT IN (SELECT code FROM rooms) RETURNING code`;
export const DELETE_ORPHAN_META_SQL = `DELETE FROM room_meta WHERE code NOT IN (SELECT code FROM rooms) RETURNING code`;
export class RoomUnavailableError extends Error {
  constructor(message='ไม่พบห้องนี้แล้ว (เจ้าของห้องอาจปิดห้อง หรือห้องไม่มีผู้ใช้งานครบ 1 ชั่วโมง)'){super(message);}
}
