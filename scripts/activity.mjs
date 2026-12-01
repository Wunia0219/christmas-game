import { randomUUID } from 'node:crypto';
import { isPlayerPhone, rankPlayers } from '../src/ranking/leaderboard.js';

// 開發用資料只存在本機伺服器記憶體。每次開放的場次都有獨立識別碼。
export function createActivity(now = Date.now) {
  const players = new Map();
  const runs = new Map();
  let session = null;
  let closing = false;
  let plays = 327;

  function close() {
    session = null;
    closing = false;
    runs.clear();
  }

  function activeCount() {
    let count = 0;
    for (const [id, run] of runs) {
      if (run.expires <= now()) runs.delete(id);
      else if (!run.result) count++;
    }
    if (closing && !count) close();
    return count;
  }

  function rankings(phone) {
    return rankPlayers([...players.values()]).map((row) => ({
      label: row.label, score: row.score, rank: row.rank, current: Boolean(phone && phone === row.phone),
    }));
  }

  function handle(path, method, data = {}, expectedSession) {
    const active = activeCount();
    const status = () => ({ session, closing });
    const admin = () => ({ ...status(), active: activeCount() });
    if (path === '/api/status' && method === 'GET') return [200, status()];
    if (path === '/api/admin' && method === 'GET') return [200, admin()];
    if (path === '/api/admin' && method === 'POST') {
      if (data.session !== session) return [409, { error: '活動狀態已變更，請再確認。', ...admin() }];
      if (data.action === 'open') {
        session ??= randomUUID();
        closing = false;
      } else if (data.action === 'close' || data.action === 'finish' || data.action === 'force') {
        if (active && data.action === 'close') return [409, { confirm: true, ...admin() }];
        if (active && data.action === 'finish') closing = true;
        else close();
      } else return [400, { error: '未知的活動操作' }];
      return [200, admin()];
    }
    if (!session || expectedSession !== session) return [403, { error: '活動尚未開放或場次已變更' }];
    if (path === '/api/rankings' && method === 'GET') return [200, rankings()];
    if (method !== 'POST') return [405, { error: '不支援的操作' }];
    if (path === '/api/register' || path === '/api/start') {
      if (closing) return [409, { error: '活動即將關閉，已停止接受新局。' }];
      if (!isPlayerPhone(data.phone)) return [400, { error: '手機號碼格式錯誤' }];
      if (!players.has(data.phone)) players.set(data.phone, { phone: data.phone, score: 0 });
      if (path === '/api/register') return [200, rankings(data.phone)];
      const id = randomUUID();
      runs.set(id, { phone: data.phone, expires: now() + 90000, launched: false });
      return [201, { id, totalPlays: plays + 1 }];
    }
    const run = runs.get(data.id);
    if (!run) return [410, { error: '這一局已結束，請回到大廳。' }];
    if (path === '/api/settle' && run.result) return [200, run.result];
    if (run.result) return [410, { error: '這一局已結算' }];
    if (path === '/api/heartbeat') {
      run.expires = now() + 90000;
    } else if (path === '/api/launch') {
      if (!run.launched) plays++;
      run.launched = true;
    } else if (path === '/api/leave') {
      runs.delete(data.id);
      activeCount();
    } else if (path === '/api/settle') {
      if (!Number.isSafeInteger(data.score) || data.score < 0) return [400, { error: '分數無效' }];
      const player = players.get(run.phone);
      if (!Number.isSafeInteger(player.score + data.score)) return [400, { error: '分數超出範圍' }];
      const previous = rankings(run.phone).find((row) => row.current);
      player.score += data.score;
      const rows = rankings(run.phone);
      run.result = { previous, current: rows.find((row) => row.current), score: data.score, rankings: rows };
      activeCount();
      return [200, run.result];
    } else return [404, { error: '找不到此功能' }];
    return [200, {}];
  }
  return { handle };
}

export async function serveApi(request, response, activity, path, adminPort) {
  let status = 400, result = { error: '無效的請求' };
  try {
    if (adminPort !== (path === '/api/admin')) {
      status = 404;
    } else if (request.method === 'POST' && request.headers.origin !== 'http://' + request.headers.host) {
      status = 403;
    } else {
      let body = '';
      for await (const chunk of request) {
        body += chunk;
        if (body.length > 2048) throw Error('body too large');
      }
      const data = body ? JSON.parse(body) : {};
      if (data && typeof data === 'object') {
        [status, result] = activity.handle(path, request.method, data, request.headers['x-activity-session'] ?? data.session);
      }
    }
  } catch { /* 回傳 400，不寫入資料。 */ }
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(result));
}
