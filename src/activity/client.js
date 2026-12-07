export let session;
export function joinSession(id) { session = id; }

export async function activityRequest(path, data, {
  signal = AbortSignal.timeout(5000), activitySession = session, redirectOnInvalidSession = true,
} = {}) {
  const headers = { 'X-Activity-Session': activitySession };
  const request = { headers, cache: 'no-store', signal };
  if (data) {
    request.method = 'POST';
    headers['Content-Type'] = 'application/json';
    request.body = JSON.stringify(data);
  }
  let response;
  let result;
  try {
    response = await fetch('/api/' + path, request);
    if (redirectOnInvalidSession && (response.status === 403 || response.status === 410)) location.replace('/');
    result = await response.json();
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw Error(error.name === 'TimeoutError' ? '連線逾時，請再試一次。' : '連不上遊戲，請稍後再試。');
  }
  if (!response.ok) throw Object.assign(Error(result?.error || '目前無法完成操作，請稍後再試。'), { status: response.status });
  if (['rankings', 'register', 'start', 'settle'].includes(path) && ['127.0.0.1', 'localhost'].includes(location.hostname) &&
    !response.headers.has('X-Activity-Data')) {
    const { actualLocalActivityData } = await import('./legacy-local-data.js');
    return actualLocalActivityData(path, result);
  }
  return result;
}
