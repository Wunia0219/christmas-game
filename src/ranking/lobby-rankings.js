// 每個大廳自行向伺服器讀榜，其他分頁只通知資料已變更。
export function createLobbyRankings({ read, render, visible, channel }) {
  let revision = 0;
  let highlightedName;

  function show(rows) {
    revision++;
    highlightedName = rows?.find(row => row.current)?.label;
    if (rows) render(rows);
  }

  async function refresh(onError) {
    if (!visible()) return;
    const request = ++revision;
    try {
      const rows = await read();
      if (request !== revision || !visible()) return;
      render(rows.map(row => ({ ...row, current: row.label === highlightedName })));
    } catch (error) {
      if (request === revision && visible()) onError?.(error);
    }
  }

  channel?.addEventListener('message', () => { void refresh(); });
  return { show, refresh, notify: () => channel?.postMessage('changed') };
}
