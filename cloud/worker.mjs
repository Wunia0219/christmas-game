import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { createActivity, isAdminPath, recentLimit, recentNameScope } from '../scripts/activity.mjs';
import { firestore } from './firestore.mjs';
import { adminPhoneStorage } from './admin-phone.mjs';

const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
const cookieName = '__Host-ds_xmas_device';
// 快取只決定讀取欄位，每次授權仍以最新文件為準。
const lastBoundDevice = new Map();

export function adminRole(payload, env) {
  if (payload.email_verified !== true || payload.firebase?.sign_in_provider !== 'google.com' || !payload.email) return false;
  if (payload.email === env.ADMIN_EMAIL) return 'owner';
  return payload.email === env.STAFF_EMAIL ? 'staff' : false;
}

async function isAdmin(request, env) {
  const bearer = request.headers.get('Authorization')?.match(/^Bearer (\S+)$/);
  if (!bearer) return false;
  try {
    const { payload } = await jwtVerify(bearer[1], googleKeys, { algorithms: ['RS256'],
      issuer: 'https://securetoken.google.com/' + env.FIREBASE_PROJECT_ID, audience: env.FIREBASE_PROJECT_ID,
      requiredClaims: ['exp', 'iat', 'sub'] });
    return adminRole(payload, env);
  } catch { return false; }
}

export async function activityResponse(request, env, store = firestore(env), verifyAdmin = isAdmin) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  const headers = new Headers({ 'Cache-Control': 'private, no-store', 'Vary': 'Cookie, Authorization' });
  const reply = (code, data) => Response.json(data, { status: code, headers });
  const adminPath = isAdminPath(path);
  const role = adminPath && await verifyAdmin(request, env);
  if (adminPath && (!role || (role === 'staff' && path === '/api/admin' && method !== 'GET'))) return reply(403, { error: '限活動管理員登入。' });
  // Staff only need their role and the environment; never issue device credentials.
  if (role === 'staff' && path === '/api/admin') return reply(200, { role, environment: env.ACTIVITY_ENVIRONMENT });
  if (path === '/api/admin/check-phone') return reply(404, { error: '找不到此功能' });
  const ownerStatus = role === 'owner' && path === '/api/admin' && method === 'GET';
  const editingPlayer = path === '/api/admin/player';
  const readingDatabase = path === '/api/admin/data';
  const resolvingRecentNames = path === '/api/admin/recent-names';
  if ((readingDatabase && method !== 'GET') || (resolvingRecentNames && method !== 'POST'))
    return reply(405, { error: '不支援的操作' });
  if (method === 'POST' && ![url.origin, env.PLAYER_ORIGIN].includes(request.headers.get('Origin'))) {
    return reply(403, { error: '請從活動頁面進入遊戲。' });
  }
  if (!['GET', 'POST'].includes(method)) return reply(405, { error: '不支援的操作' });
  let data = {};
  if (method === 'POST') {
    try {
      const body = await request.text();
      if (body.length > (resolvingRecentNames ? 4096 : 2048)) return reply(413, { error: '請求過大' });
      data = JSON.parse(body);
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error();
    } catch { return reply(400, { error: '無效的請求' }); }
  }
  if (!env.ACTIVITY_SECRET) throw Error('Missing activity secret');
  const purgingPhoneData = role === 'owner' && path === '/api/admin' && data.action === 'purge-legacy-phones';
  const contactStorage = adminPhoneStorage(env.ACTIVITY_SECRET, env.ACTIVITY_ENVIRONMENT);
  if (resolvingRecentNames) {
    if (!Array.isArray(data.sealedNames) || data.sealedNames.length > recentLimit ||
      data.sealedNames.some(name => typeof name !== 'string' || name.length > 512)) return reply(400, { error: '無效的請求' });
    return reply(200, { names: data.sealedNames.map(name => contactStorage.open(name, recentNameScope)) });
  }
  const mac = (purpose, value) => createHmac('sha256', env.ACTIVITY_SECRET).update(purpose + ':' + value).digest();
  const cookie = (request.headers.get('Cookie') || '').split(';').map(s => s.trim()).find(s => s.startsWith(cookieName + '='));
  const match = cookie?.slice(cookieName.length + 1).match(/^([0-9a-f]{32})\.([0-9a-f]{64})$/);
  let device = match && timingSafeEqual(mac('cookie', match[1]), Buffer.from(match[2], 'hex')) ? match[1] : null;
  if (!device && path === '/api/status' && method === 'GET') {
    device = randomBytes(16).toString('hex');
    headers.set('Set-Cookie', cookieName + '=' + device + '.' + mac('cookie', device).toString('hex') +
      '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000');
  }
  const expected = request.headers.get('X-Activity-Session') ?? data.session;
  const isPlayerData = !adminPath && path !== '/api/status' && path !== '/api/unlock';
  const playerAuthorized = state => device && state.binding?.device === device &&
    ((state.session && state.session === expected) ||
      (['/api/settle', '/api/settle-device'].includes(path) && method === 'POST' && state.recoverySession && state.recoverySession === expected));
  const scope = JSON.stringify([env.FIREBASE_PROJECT_ID, env.ACTIVITY_ENVIRONMENT]);
  for (let attempt = 0; attempt < 5; attempt++) {
    const fullRead = ownerStatus || purgingPhoneData || editingPlayer || readingDatabase || (adminPath && data.session != null) ||
      Boolean(isPlayerData && device && lastBoundDevice.get(scope) === device);
    let { state, version, game } = await store.read(fullRead);
    if (isPlayerData && !playerAuthorized(state)) {
      if (lastBoundDevice.get(scope) === device) lastBoundDevice.delete(scope);
      return reply(403, { error: '請使用現場的遊戲電腦。' });
    }
    const includeGame = ownerStatus || purgingPhoneData || editingPlayer || !readingDatabase &&
      Boolean((state.session || state.recoverySession) && (isPlayerData || adminPath || state.closing));
    if (includeGame && !fullRead) ({ state, version, game } = await store.read(true));
    if (device && state.binding?.device === device) lastBoundDevice.set(scope, device);
    const activity = createActivity(Date.now, state, value => mac('password', value), {
      game, environment: env.ACTIVITY_ENVIRONMENT, contactStorage, enforcePlayLimits: env.PLAY_LIMITS === 'enabled',
    });
    if (readingDatabase || path === '/api/check-player') return reply(...activity.handle(path, method, data, expected, device));
    const before = JSON.stringify(activity.snapshotControl());
    let throttle = state.throttle ?? null;
    const now = Date.now();
    const checkingCode = path === '/api/unlock' && method === 'POST' && device && state.session &&
      expected === state.session && !state.binding;
    if (checkingCode && throttle?.until > now && throttle.errors >= 5) return reply(429, { error: '請稍等一下再試。' });
    const [code, result] = activity.handle(path, method, data, expected, device);
    if (checkingCode && code === 403) {
      if (!throttle || throttle.until <= now) throttle = { errors: 0, until: now + 60000 };
      throttle = { ...throttle, errors: throttle.errors + 1 };
    }
    if (code === 200 && (checkingCode || (path === '/api/admin' && data.action === 'password'))) throttle = null;
    const next = activity.snapshotControl();
    const gameChanged = includeGame && activity.hasGameChanges();
    if (!gameChanged && before === JSON.stringify(next) && throttle === (state.throttle ?? null)) return reply(code, result);
    if (await store.save({ ...next, throttle }, version, gameChanged ? activity.snapshotGame() : undefined,
      activity.changedRecent())) return reply(code, result);
  }
  return reply(503, { error: '活動狀態剛更新，請再試一次。' });
}

export default {
  async fetch(request, env) {
    try { return await activityResponse(request, env); }
    catch { return Response.json({ error: '連不上遊戲，請稍後再試。' }, { status: 503, headers: { 'Cache-Control': 'no-store' } }); }
  },
};
