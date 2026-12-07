const prefix = 'ds-xmas:finished:';
const tabKey = 'ds-xmas:last-finished';
const phases = ['won', 'lost', 'time-up'];

// 只有終局才寫入；不存手機號碼、名稱、遊戲中的分數或裝置憑證。
export function saveFinished(record) {
  try { sessionStorage.setItem(tabKey, record.id); } catch { /* 可從同裝置的暫存找回。 */ }
  try {
    localStorage.setItem(prefix + record.id, JSON.stringify(record));
    return true;
  } catch { return false; }
}

export function forgetFinished(id) {
  try { localStorage.removeItem(prefix + id); } catch { /* 伺服器仍會避免重複計分。 */ }
  try { if (sessionStorage.getItem(tabKey) === id) sessionStorage.removeItem(tabKey); } catch {}
}

export function findFinished(session) {
  let preferred;
  try { preferred = sessionStorage.getItem(tabKey); } catch {}
  let first;
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue;
      let item;
      try { item = JSON.parse(localStorage.getItem(key)); } catch {}
      if (!item || key !== prefix + item.id || item.session !== session || !phases.includes(item.phase) ||
        !Number.isSafeInteger(item.score) || item.score < 0) {
        localStorage.removeItem(key);
        continue;
      }
      if (item.id === preferred) first = item;
      else first ??= item;
    }
  } catch {}
  return first;
}

export function waitToReconnect(ms, signal) {
  return new Promise(resolve => {
    const wake = () => {
      clearTimeout(timer);
      window.removeEventListener('online', wake);
      signal.removeEventListener('abort', wake);
      resolve();
    };
    const timer = setTimeout(wake, ms);
    window.addEventListener('online', wake);
    signal.addEventListener('abort', wake);
    if (signal.aborted) wake();
  });
}
