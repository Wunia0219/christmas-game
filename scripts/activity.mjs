import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { addPlayerScore, playerStanding, rankPlayers, unrankedSettlement } from '../src/ranking/leaderboard.js';
import { isProfileId, playerDirectory } from './player-directory.mjs';
import { playerNameKey } from '../src/shared/player-name.js';
import { cleanAwardName } from '../src/shared/award-name.js';
import { playLimitReminder } from '../src/shared/play-limit.js';
const activeMs = 90_000;
const recoveryMs = 30 * 60_000;
const runId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const usedPlays = player => player.usedPlays ?? player.playCount ?? 0;
const playLimit = player => player.playLimit ?? usedPlays(player);
const quotaView = player => ({ usedPlays: usedPlays(player), playLimit: playLimit(player) });
export const recentLimit = 5;
export const recentNameScope = 'recent-play:name:v1';

// 本機服務持有活動狀態，Worker 則從 Firestore 快照重建。
export function createActivity(now = Date.now, control = {}, hashPassword = (value) => createHash('sha256').update(value).digest(),
  { game = {}, environment = 'test', contactStorage, onRecent, enforcePlayLimits = false } = {}) {
  const players = new Map(game.players);
  const runs = new Map(game.runs);
  let session = control.session ?? null;
  let recoverySession = control.recoverySession ?? null;
  let closing = control.closing ?? false;
  let plays = game.plays ?? 0;
  let recent = game.recent;
  let recentChanged = false;
  // 舊版只有總次數，須在回執過期前還原可核對的個人次數。
  if (game.playCountsVersion !== 1 && plays > 0) {
    const counted = [...runs.values()].filter(r => players.has(r.phone) && (r.launched || r.result?.score > 0));
    if (counted.length <= plays) {
      const counts = new Map();
      for (const r of counted) counts.set(r.phone, (counts.get(r.phone) || 0) + 1);
      for (const [id, playCount] of counts) players.set(id, { ...players.get(id), playCount });
    }
  }
  let gameChanged = false;
  function clearRuns() {
    if (runs.size) { runs.clear(); gameChanged = true; }
  }
  let passwordHash = control.passwordHash ? Buffer.from(control.passwordHash, 'hex') : null;
  let passwordVersion = control.passwordVersion ?? 0;
  let binding = control.binding ?? null;

  function recentView() {
    return (recent?.rows ?? []).map(({ sealedName, ...row }) => ({ ...row,
      realName: sealedName && (contactStorage ? contactStorage.open(sealedName, recentNameScope) : sealedName) || '' }));
  }

  function recordCompletion(player, data, activitySession) {
    const { name } = player;
    const rows = recent?.rows ?? [];
    const previous = rows[0];
    const sameTurn = previous && recent.session === activitySession && recent.bindingId === binding.id &&
      playerNameKey(previous.name) === playerNameKey(name);
    const realName = player.pending ? cleanAwardName(data.realName) : directory.realName(player);
    const storedName = sameTurn ? previous.sealedName : null;
    const lastName = storedName && (contactStorage ? contactStorage.open(storedName, recentNameScope) : storedName);
    const sealedName = realName && realName !== lastName
      ? contactStorage ? contactStorage.seal(realName, recentNameScope) : realName
      : storedName;
    const confirmedAt = now();
    const at = Number.isSafeInteger(data.ended) && data.ended > 0 && data.ended <= confirmedAt ? data.ended : confirmedAt;
    const row = { name, completed: sameTurn ? previous.completed + 1 : 1, at, ...(sealedName && { sealedName }) };
    recent = { session: activitySession, bindingId: binding.id,
      rows: [row, ...(sameTurn ? rows.slice(1) : rows)].slice(0, recentLimit) };
    recentChanged = true;
    onRecent?.(recentView());
  }

  function close(allowRecovery = false) {
    recoverySession = allowRecovery ? session : null;
    session = null;
    closing = false;
    if (!allowRecovery) clearRuns();
  }

  function activeCount() {
    let count = 0;
    const time = now();
    for (const [id, run] of runs) {
      const reservationExpired = run.quota === 'reserved' && run.expires <= time;
      if (reservationExpired || (!run.deviceQueue && (run.recoverUntil ?? run.expires) <= time)) {
        runs.delete(id); gameChanged = true;
      } else if (run.expires > time && !run.result) count++;
    }
    if (closing && !count) close(true);
    return count;
  }

  function ranked() {
    return rankPlayers([...players.values()].filter(player => !player.pendingFirstScore));
  }

  function rankings(phone) {
    return ranked().map((row) => ({
      label: row.label, score: row.score, rank: row.rank, current: Boolean(phone && phone === row.phone),
    }));
  }

  const directory = playerDirectory(players, contactStorage, () => { gameChanged = true; });

  function reservedCounts() {
    const counts = new Map();
    const time = now();
    for (const run of runs.values()) {
      if (run.quota === 'reserved' && run.expires > time)
        counts.set(run.phone, (counts.get(run.phone) ?? 0) + 1);
    }
    return counts;
  }

  function adminQuota(player, reserved) {
    return { ...quotaView(player), reservedPlays: reserved.get(player.phone) ?? 0, playRevision: player.playRevision ?? 0 };
  }

  function databaseView() {
    const reserved = reservedCounts();
    const assigned = [...players.values()].reduce((sum, p) => sum + (p.playCount || 0), 0);
    const rows = ranked().concat([...players.values()].filter(player => player.pendingFirstScore)
      .map(({ phone, name, score }) => ({ phone, label: name, score, rank: null })));
    return {
      environment,
      totalPlays: plays,
      ...(plays > assigned ? { unattributedPlays: plays - assigned } : {}),
      players: rows.map(({ label, rank, score, phone: id }) => {
        const player = players.get(id);
        return { playerId: id, name: label, rank, score, playCount: player.playCount || 0, ...directory.details(player),
          ...(enforcePlayLimits && adminQuota(player, reserved)) };
      }),
    };
  }

  function adjustPlays({ playerId, action, expectedLimit, expectedUsed, expectedReserved, expectedRevision, amount, confirmed }) {
    const player = players.get(playerId);
    if (!player) return [404, { error: '找不到這位玩家。' }];
    const deduct = action === 'deduct-plays';
    if (!Number.isSafeInteger(amount) || amount < 1) return [400, { error: '請輸入至少 1 局，局數不能有小數。' }];
    if (deduct && confirmed !== true) return [400, { error: '請先確認要扣回的局數。' }];
    const reserved = reservedCounts();
    const quota = adminQuota(player, reserved);
    const { usedPlays: used, playLimit: limit, playRevision, reservedPlays } = quota;
    if (expectedLimit !== limit || (deduct && expectedUsed !== used) ||
        ((deduct || expectedRevision !== undefined) && expectedRevision !== playRevision))
      return [409, { error: '遊玩次數已變動。請重新查閱玩家資料，再核對一次。' }];
    const next = deduct ? limit - amount : limit + amount;
    if (!Number.isSafeInteger(next)) return [400, { error: '局數太多了，請確認輸入的數字。' }];
    if (deduct && expectedReserved !== reservedPlays)
      return [409, { error: '玩家的開局狀態已改變，請重新查閱可扣回的局數。' }];
    if (deduct && next < used + reservedPlays)
      return [409, { error: '已用或正在開局的次數不能扣回。' }];
    player.playLimit = next;
    player.playRevision = playRevision + 1;
    gameChanged = true;
    return [200, adminQuota(player, reserved)];
  }

  function reservePlay(player, id) {
    const existing = runs.get(id);
    if (existing) {
      if (existing.phone !== player.phone || existing.quota !== 'reserved')
        return [409, { error: '這一局已使用，請重新開始。' }];
    } else {
      const reserved = reservedCounts().get(player.phone) ?? 0;
      if (usedPlays(player) + reserved >= playLimit(player)) return [409, { error: playLimitReminder }];
      runs.set(id, { phone: player.phone, deviceQueue: true, quota: 'reserved', expires: now() + activeMs });
      gameChanged = true;
    }
    return [201, { id, totalPlays: plays, requiresLaunch: true }];
  }

  function settlementResponse(run, rows) {
    const result = run.phone ? run.result : unrankedSettlement(rows);
    return [200, { ...result, rankings: rows, ...(run.deviceQueue && { totalPlays: plays }), activityClosed: !session }];
  }

  function handle(path, method, data = {}, expectedSession, device = null) {
    if (path === '/api/admin/data') {
      return method === 'GET' ? [200, databaseView()] : [405, { error: '此功能僅供查閱。' }];
    }
    if (path === '/api/admin/check-phone') return [404, { error: '找不到此功能' }];
    if (path === '/api/admin/player') {
      if (method !== 'POST') return [405, { error:'不支援的操作' }];
      return enforcePlayLimits && ['add-plays', 'deduct-plays'].includes(data.action) ? adjustPlays(data) : directory.edit(data);
    }
    const active = activeCount();
    const status = () => ({ session, closing });
    const authorized = Boolean(binding && binding.device === device);
    const admin = () => ({ ...status(), role: 'owner', environment, active: activeCount(), passwordVersion,
      bindingId: binding?.id ?? null, legacyPhoneData: directory.hasLegacyPhones(runs) });
    if (path === '/api/status' && method === 'GET') {
      return [200, { ...status(), ...(recoverySession && authorized ? { recoverySession } : {}),
        ...(authorized && (session || recoverySession) ? { bindingId: binding.id } : {}),
        ...(enforcePlayLimits && { playLimits: true }),
        bound: Boolean(session && binding), authorized: Boolean(session && authorized) }];
    }
    if (path === '/api/admin' && method === 'GET') return [200, admin()];
    if (path === '/api/admin' && method === 'POST') {
      if (data.session !== session) return [409, { error: '活動狀態已變更，請再確認。', ...admin() }];
      if (data.action === 'password') {
        let password, nextHash;
        do {
          password = randomInt(1_000_000).toString().padStart(6, '0');
          nextHash = hashPassword(password);
        } while (passwordHash && timingSafeEqual(nextHash, passwordHash));
        passwordHash = nextHash;
        passwordVersion++;
        return [200, { ...admin(), password }];
      } else if (data.action === 'purge-legacy-phones') {
        const removedLegacyPhones = directory.purgeLegacyPhones(runs);
        return [200, { ...admin(), removedLegacyPhones }];
      } else if (data.action === 'release') {
        if (!binding || data.bindingId !== binding.id) return [409, { error: '綁定裝置已變更，請重新確認。' }];
        binding = null;
        recoverySession = null;
        clearRuns();
        activeCount();
      } else if (data.action === 'open') {
        if (!passwordHash) return [409, { error: '請先產生活動密碼。' }];
        if (!session) { clearRuns(); recoverySession = null; session = randomUUID(); }
        closing = false;
      } else if (data.action === 'close' || data.action === 'finish' || data.action === 'force') {
        if (active && data.action === 'close') return [409, { confirm: true, ...admin() }];
        if (active && data.action === 'finish') closing = true;
        else close(data.action === 'finish');
      } else return [400, { error: '未知的活動操作' }];
      return [200, admin()];
    }
    const recovering = !session && recoverySession && recoverySession === expectedSession &&
      ['/api/settle', '/api/settle-device'].includes(path) && method === 'POST' && authorized;
    if (!recovering && (!session || expectedSession !== session)) return [403, { error: '活動狀態已更新，請重新整理。' }];
    if (path === '/api/unlock' && method === 'POST') {
      if (authorized) return [200, {}];
      if (!device) return [403, { error: '請允許這個網站使用 Cookie，再重新整理。' }];
      if (binding) return [409, { error: '請使用現場的遊戲電腦。' }];
      if (closing) return [409, { error: '活動即將結束，暫時無法啟用遊戲。' }];
      const entered = typeof data.password === 'string' ? data.password.trim() : '';
      if (!passwordHash || !timingSafeEqual(hashPassword(entered), passwordHash)) {
        return [403, { error: '密碼不對，請再試一次。' }];
      }
      binding = { id: randomUUID(), device };
      return [200, {}];
    }
    if (!authorized) return [403, { error: '請使用現場的遊戲電腦。' }];
    if (path === '/api/board' && method === 'GET') return [200, { rankings: rankings(), totalPlays: plays }];
    if (path === '/api/rankings' && method === 'GET') return [200, rankings()];
    if (method !== 'POST') return [405, { error: '不支援的操作' }];
    if (path === '/api/check-player') return ['nickname', 'realName'].includes(data.field)
      ? directory.check(data) : [400, { error:'請確認輸入的內容。' }];
    if (path === '/api/register' || path === '/api/start') {
      if (closing) return [409, { error: '活動快結束了，現在不能開新的一局。' }];
      if (Object.hasOwn(data, 'phone')) return [400, { error: '請重新整理，再使用暱稱登入。' }];
      const start = path === '/api/start';
      const deviceQueue = data.bindingId === binding.id;
      const { startId } = data;
      if (enforcePlayLimits && start && (!deviceQueue || typeof startId !== 'string' || !runId.test(startId)))
        return [409, { error: '請重新整理遊戲，再開新的一局。' }];
      let identity;
      if (!enforcePlayLimits && start && deviceQueue && isProfileId(data.profileId)) {
        // 舊版延後建檔的場次在結算時才傳入玩家資料。
        identity = { profileId: data.profileId };
      } else {
        const [code, player] = directory.register(data, { start, preview: !enforcePlayLimits && data.defer === true,
          pendingFirstScore: enforcePlayLimits });
        if (code !== 200 || !player.phone) return [code, player.needsRealName && enforcePlayLimits
          ? { ...player, playLimit: 0 } : player];
        if (!start) return [200, { name: player.name, rankings: rankings(player.phone),
          ...(enforcePlayLimits && quotaView(player)) }];
        if (enforcePlayLimits) return reservePlay(player, startId);
        identity = { phone: player.phone };
      }
      const id = randomUUID();
      gameChanged = true;
      runs.set(id, { ...identity, ...(deviceQueue ? { deviceQueue: true } : {}), expires: now() + activeMs, recoverUntil: now() + recoveryMs });
      return [201, { id, totalPlays: plays }];
    }
    if (path === '/api/settle-device') {
      if (data.bindingId !== binding.id) return [403, { error: '這台裝置已無法送出成績，請找工作人員。' }];
      if (!Number.isSafeInteger(data.score) || data.score < 0) return [400, { error: '這一局的分數有誤，請找工作人員。' }];
      if (typeof data.id !== 'string') return [400, { error: '找不到這一局的紀錄。' }];
      let queued = runs.get(data.id);
      if (queued?.profileId && !queued.result) {
        if (data.profileId !== queued.profileId) return [400, { error: '找不到這一局的玩家資料。' }];
        if (data.score === 0) {
          gameChanged = true;
          queued.result = { score: 0 };
          delete queued.profileId;
          const [code, player] = directory.register(data, { offline: true, preview: true });
          if (code === 200 && player.name) recordCompletion(player, data, expectedSession);
          activeCount();
        } else {
          const [code, player] = directory.register(data, { offline: true, score: data.score });
          if (code !== 200 || !player.phone) return [400, { error: player.error || '找不到這位玩家。' }];
          queued.phone = player.phone;
          delete queued.profileId;
          gameChanged = true;
        }
      }
      if (!queued) {
        if (enforcePlayLimits || !data.id.startsWith('offline-') || !runId.test(data.id.slice(8)))
          return [410, { error: '這一局不計分。' }];
        const [code, player] = directory.register(data, { offline: true, score: data.score, preview: data.score === 0 });
        if (code !== 200 || (!player.pending && !player.phone)) return [400, {error:player.error || '找不到這位玩家。'}];
        queued = { deviceQueue: true, expires: 0, ...(player.pending ? { result: { score: 0 } } : { phone: player.phone }) };
        runs.set(data.id, queued);
        gameChanged = true;
        if (player.pending) recordCompletion(player, data, expectedSession);
      }
      path = '/api/settle';
    }
    const run = runs.get(data.id);
    if (!run) return [410, { error: '這一局已結束，請回到大廳。' }];
    if (path === '/api/settle' && run.result) return settlementResponse(run, rankings(run.phone));
    if (run.result && (path === '/api/heartbeat' || path === '/api/launch')) return [200, {}];
    if (run.result) return [410, { error: '這一局已經結算了。' }];
    if (path === '/api/heartbeat') {
      gameChanged = true;
      run.expires = now() + activeMs;
      run.recoverUntil = now() + recoveryMs;
    } else if (path === '/api/launch') {
      if (run.quota === 'reserved') {
        const player = players.get(run.phone);
        if (!player || usedPlays(player) >= playLimit(player)) return [409, { error: playLimitReminder }];
        player.usedPlays = usedPlays(player) + 1;
        run.quota = 'used';
        run.expires = now() + activeMs;
        gameChanged = true;
      }
      return [200, {}];
    } else if (path === '/api/leave') {
      gameChanged = true;
      runs.delete(data.id);
      activeCount();
    } else if (path === '/api/settle') {
      if (run.quota === 'reserved') return [409, { error: '這一局尚未發球，無法送出成績。' }];
      if (!Number.isSafeInteger(data.score) || data.score < 0) return [400, { error: '這一局的分數有誤，請找工作人員。' }];
      if (!run.phone) return [400, { error: '找不到這一局的玩家資料。' }];
      const player = players.get(run.phone);
      if (!Number.isSafeInteger(player.score + data.score)) return [400, { error: '累計分數超出上限，請找工作人員。' }];
      const previous = playerStanding(rankings(run.phone), player.name);
      gameChanged = true;
      addPlayerScore(player, data.score, players.values());
      // 舊版本發過球的場次已經計入歷史總數。
      if (data.score > 0 && !run.launched) {
        if (enforcePlayLimits && !run.quota && player.playLimit !== undefined) {
          player.playLimit++;
          player.usedPlays = usedPlays(player) + 1;
        }
        player.playCount = (player.playCount || 0) + 1;
        plays++;
      }
      if (data.score > 0) delete player.pendingFirstScore;
      const rows = rankings(run.phone);
      const current = playerStanding(rows, player.name);
      run.result = { previous, current, score: data.score };
      run.recoverUntil = now() + recoveryMs;
      recordCompletion(player, data, expectedSession);
      activeCount();
      return settlementResponse(run, rows);
    } else return [404, { error: '找不到此功能' }];
    return [200, {}];
  }
  function snapshotControl() {
    return { session, recoverySession, closing, passwordHash: passwordHash?.toString('hex') ?? null, passwordVersion, binding };
  }
  function snapshotGame() {
    return { playCountsVersion: 1, plays, players: [...players], runs: [...runs], ...(recent && { recent }) };
  }
  return { handle, snapshotControl, snapshotGame, hasGameChanges: () => gameChanged, recentView,
    changedRecent: () => recentChanged ? recent.rows : undefined };
}

// 簽章讓伺服器能辨識自己核發的瀏覽器憑證，不必保存每個訪客的狀態。
let cookieKey;
function browserDevice(request, response, issue) {
  cookieKey ??= randomBytes(32);
  const name = 'ds_xmas_device_' + request.socket.localPort;
  const cookie = (request.headers.cookie || '').split(';').map((part) => part.trim())
    .find((part) => part.startsWith(name + '='))?.slice(name.length + 1);
  const sign = (id) => createHmac('sha256', cookieKey).update(id).digest('base64url');
  if (cookie && /^[a-f0-9]{32}\.[\w-]{43}$/.test(cookie)) {
    const [id, mac] = cookie.split('.');
    if (timingSafeEqual(Buffer.from(mac), Buffer.from(sign(id)))) return id;
  }
  if (!issue) return null;
  const id = randomBytes(16).toString('hex');
  response.setHeader('Set-Cookie', `${name}=${id}.${sign(id)}; HttpOnly; SameSite=Strict; Path=/api/; Max-Age=2592000`);
  return id;
}

export function isAdminPath(path) {
  return path === '/api/admin' || path === '/api/admin/data' || path === '/api/admin/player' ||
    path === '/api/admin/check-phone' || path === '/api/admin/recent-names';
}

export async function serveApi(request, response, activity, path) {
  let status = 400, result = { error: '無效的請求' };
  try {
    if (request.method === 'POST' && request.headers.origin !== 'http://' + request.headers.host) {
      status = 403;
    } else {
      let body = '';
      for await (const chunk of request) {
        body += chunk;
        if (body.length > 2048) throw Error('body too large');
      }
      const data = body ? JSON.parse(body) : {};
      if (data && typeof data === 'object') {
        const device = isAdminPath(path) ? null : browserDevice(request, response, path === '/api/status' && request.method === 'GET');
        [status, result] = activity.handle(path, request.method, data, request.headers['x-activity-session'] ?? data.session, device);
      }
    }
  } catch { /* 回傳 400，不寫入資料。 */ }
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Activity-Data': 'registered-only' });
  response.end(JSON.stringify(result));
}
