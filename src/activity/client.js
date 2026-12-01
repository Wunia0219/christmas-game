export let session;
export function joinSession(id) { session = id; }

export async function activityRequest(path, data, options = {}) {
  const headers = { 'X-Activity-Session': session };
  const request = { headers, cache: 'no-store', signal: AbortSignal.timeout(5000), ...options };
  if (data) {
    request.method = 'POST';
    headers['Content-Type'] = 'application/json';
    request.body = JSON.stringify(data);
  }
  const response = await fetch('/api/' + path, request);
  if (response.status === 403 || response.status === 410) location.replace('/');
  const result = await response.json();
  if (!response.ok) throw Error(result.error || '活動連線失敗，請再試一次。');
  return result;
}
