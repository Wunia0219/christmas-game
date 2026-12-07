import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { addPlayerScore, isPlayerPhone, rankPlayers } from '../src/ranking/leaderboard.js';
import { checkPlayerName, playerNameKey } from '../src/shared/player-name.js';
const activeMs = 90_000;
const recoveryMs = 30 * 60_000;

// 開發用資料只存在本機伺服器記憶體。每次開放的場次都有獨立識別碼。
export function createActivity(now = Date.now, control = {}, hashPassword = (value) => createHash('sha256').update(value).digest(),
  { game = {}, playerKey = value => value, environment = 'test', contactStorage } = {}) {
  const players = new Map(game.players);
  const runs = new Map(game.runs);
  let session = control.session ?? null;
  let recoverySession = control.recoverySession ?? null;
  let closing = control.closing ?? false;
  let plays = game.plays ?? 0;
  // A Worker reconstructs one activity per compare-and-set attempt.
  let gameChanged = false;
  function clearRuns() {
    if (runs.size) { runs.clear(); gameChanged = true; }
  }
  let passwordHash = control.passwordHash ? Buffer.from(control.passwordHash, 'hex') : null;
  let passwordVersion = control.passwordVersion ?? 0;
  let binding = control.binding ?? null;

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
      if (!run.deviceQueue && (run.recoverUntil ?? run.expires) <= time) {
        runs.delete(id); gameChanged = true;
      } else if (run.expires > time && !run.result) count++;
    }
    if (closing && !count) close(true);
    return count;
  }

  function rankings(phone) {
    return rankPlayers([...players.values()]).map((row) => ({
      label: row.label, score: row.score, rank: row.rank, current: Boolean(phone && phone === row.phone),
    }));
  }

  function rememberContact(player, number) {
    if (contactStorage && !player.adminPhone) {
      player.adminPhone = contactStorage.seal(number, player.phone);
      gameChanged = true;
    }
  }

  function databaseView() {
    return {
      environment,
      totalPlays: plays,
      players: rankPlayers([...players.values()]).map(({ label, rank, score, phone: id }) => {
        const phone = contactStorage ? contactStorage.open(players.get(id).adminPhone, id) : id;
        return { name: label, rank, score, phone: isPlayerPhone(phone) ? phone : null };
      }),
    };
  }

  function handle(path, method, data = {}, expectedSession, device = null) {
    if (path === '/api/admin/data') {
      return method === 'GET' ? [200, databaseView()] : [405, { error: '此功能僅供查閱。' }];
    }
    const active = activeCount();
    const status = () => ({ session, closing });
    const authorized = Boolean(binding && binding.device === device);
    const admin = () => ({ ...status(), environment, active: activeCount(), passwordVersion, bindingId: binding?.id ?? null });
    if (path === '/api/status' && method === 'GET') {
      return [200, { ...status(), ...(recoverySession && authorized ? { recoverySession } : {}),
        ...(authorized && (session || recoverySession) ? { bindingId: binding.id } : {}),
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
    if (path === '/api/register' || path === '/api/start') {
      if (closing) return [409, { error: '活動快結束了，現在不能開新的一局。' }];
      if (!isPlayerPhone(data.phone)) return [400, { error: '請輸入 09 開頭的 10 碼手機號碼。' }];
      const phone = playerKey(data.phone);
      let player = players.get(phone);
      if (!player?.name) {
        if (path === '/api/start') return [409, { error: '請先取個暱稱。' }];
        if (data.name === undefined) return [200, { needsName: true }];
        const { name, error } = checkPlayerName(data.name);
        if (error) return [400, { error }];
        const nameKey = playerNameKey(name);
        for (const { name: registeredName } of players.values()) {
          if (registeredName && playerNameKey(registeredName) === nameKey) {
            return [409, { error: '這個暱稱有人用了，換一個試試。' }];
          }
        }
        player = { ...player, phone, name, score: player?.score ?? 0 };
        players.set(phone, player);
        gameChanged = true;
      }
      rememberContact(player, data.phone);
      if (path === '/api/register') return [200, { name: player.name, rankings: rankings(phone) }];
      const id = randomUUID();
      gameChanged = true;
      runs.set(id, { phone, ...(data.bindingId === binding.id ? { deviceQueue: true } : {}), expires: now() + activeMs, recoverUntil: now() + recoveryMs });
      return [201, { id, totalPlays: plays }];
    }
    if (path === '/api/settle-device') {
      if (data.bindingId !== binding.id) return [403, { error: '這台裝置已無法送出成績，請找工作人員。' }];
      if (!Number.isSafeInteger(data.score) || data.score < 0) return [400, { error: '這一局的分數有誤，請找工作人員。' }];
      if (typeof data.id !== 'string') return [400, { error: '找不到這一局的紀錄。' }];
      let queued = runs.get(data.id);
      if (!queued) {
        if (!/^offline-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(data.id))
          return [410, { error: '這一局不計分。' }];
        if (!isPlayerPhone(data.phone)) return [400, { error: '請確認手機號碼。' }];
        const phone = playerKey(data.phone);
        let player = players.get(phone);
        if (!player?.name) {
          const checked = checkPlayerName(data.name);
          if (checked.error) return [400, { error: checked.error }];
          let name = checked.name;
          const taken = new Set([...players.values()].filter(p => p.name).map(p => playerNameKey(p.name)));
          // 多個分頁離線時可能選到同名，保留兩位玩家及各自的成績。
          const chars = [...new Intl.Segmenter('zh-Hant', { granularity: 'grapheme' }).segment(name)].map(c => c.segment);
          for (let n = 2; taken.has(playerNameKey(name)); n++) {
            name = chars.slice(0, 8 - String(n).length).join('') + n;
          }
          players.set(phone, { phone, name, score: player?.score ?? 0 });
        }
        rememberContact(players.get(phone), data.phone);
        queued = { phone, deviceQueue: true, expires: 0 };
        runs.set(data.id, queued);
        gameChanged = true;
      }
      path = '/api/settle';
    }
    const run = runs.get(data.id);
    if (!run) return [410, { error: '這一局已結束，請回到大廳。' }];
    if (path === '/api/settle' && run.result) {
      return [200, { ...run.result, rankings: rankings(run.phone), ...(run.deviceQueue ? { totalPlays: plays } : {}), activityClosed: !session }];
    }
    if (run.result && (path === '/api/heartbeat' || path === '/api/launch')) return [200, {}];
    if (run.result) return [410, { error: '這一局已經結算了。' }];
    if (path === '/api/heartbeat') {
      gameChanged = true;
      run.expires = now() + activeMs;
      run.recoverUntil = now() + recoveryMs;
    } else if (path === '/api/launch') {
      // 相容仍在使用的舊玩家頁；發球不代表成績已入帳。
      return [200, {}];
    } else if (path === '/api/leave') {
      gameChanged = true;
      runs.delete(data.id);
      activeCount();
    } else if (path === '/api/settle') {
      if (!Number.isSafeInteger(data.score) || data.score < 0) return [400, { error: '這一局的分數有誤，請找工作人員。' }];
      const player = players.get(run.phone);
      if (!Number.isSafeInteger(player.score + data.score)) return [400, { error: '累計分數超出上限，請找工作人員。' }];
      const before = rankings(run.phone);
      const previousIndex = before.findIndex((row) => row.current);
      const previous = { ...before[previousIndex], position: previousIndex + 1 };
      gameChanged = true;
      addPlayerScore(player, data.score, players.values());
      // 舊版本發過球的場次已經計入歷史總數。
      if (data.score > 0 && !run.launched) plays++;
      const rows = rankings(run.phone);
      const currentIndex = rows.findIndex((row) => row.current);
      const current = { ...rows[currentIndex], position: currentIndex + 1 };
      run.result = { previous, current, score: data.score };
      run.recoverUntil = now() + recoveryMs;
      activeCount();
      return [200, { ...run.result, rankings: rows, ...(run.deviceQueue ? { totalPlays: plays } : {}), activityClosed: !session }];
    } else return [404, { error: '找不到此功能' }];
    return [200, {}];
  }
  function snapshotControl() {
    return { session, recoverySession, closing, passwordHash: passwordHash?.toString('hex') ?? null, passwordVersion, binding };
  }
  function snapshotGame() {
    return { plays, players: [...players], runs: [...runs] };
  }
  return { handle, snapshotControl, snapshotGame, hasGameChanges: () => gameChanged };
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
  return path === '/api/admin' || path === '/api/admin/data';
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
