import { activityDocument } from '../scripts/activity-environment.mjs';

// Firestore rules restrict the service identity to the activity documents.
let cachedLogin;
async function login(env) {
  if (cachedLogin && Date.now() < cachedLogin.until) return cachedLogin.token;
  const url = 'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + env.FIREBASE_API_KEY;
  const response = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: env.STORE_EMAIL, password: env.STORE_PASSWORD, returnSecureToken: true }),
  });
  if (!response.ok) throw Error('Store identity unavailable');
  const data = await response.json();
  cachedLogin = { token: data.idToken, until: Date.now() + (Number(data.expiresIn) - 120) * 1000 };
  return cachedLogin.token;
}

export function firestore(env) {
  const database = 'projects/' + env.FIREBASE_PROJECT_ID + '/databases/(default)';
  const baseUrl = 'https://firestore.googleapis.com/v1/' + database + '/documents';
  const id = activityDocument(env.ACTIVITY_ENVIRONMENT);
  const url = baseUrl + '/activity/' + id;
  async function headers() { return { Authorization: 'Bearer ' + await login(env), 'Content-Type': 'application/json' }; }
  return {
    async read(includeGame = false) {
      const query = includeGame ? '' : '?mask.fieldPaths=control';
      const response = await fetch(url + query, { headers: await headers(), cache: 'no-store' });
      if (response.status === 404) return { state: {}, version: null };
      if (!response.ok) throw Error('Cannot read activity');
      const doc = await response.json();
      const state = JSON.parse(doc.fields.control.stringValue);
      const game = includeGame && doc.fields.game ? JSON.parse(doc.fields.game.stringValue) : undefined;
      return { state, game, version: doc.updateTime };
    },
    async save(state, version, game, recent) {
      const currentDocument = version ? { updateTime: version } : { exists: false };
      const fields = { control: { stringValue: JSON.stringify(state) } };
      if (game) fields.game = { stringValue: JSON.stringify(game) };
      const updateMask = { fieldPaths: Object.keys(fields) };
      let response;
      if (recent) {
        // Publish the same version of the completion to both documents, or neither.
        response = await fetch(baseUrl + ':commit', {
          method: 'POST', headers: await headers(),
          body: JSON.stringify({ writes: [
            { update: { name: database + '/documents/activity/' + id, fields }, updateMask, currentDocument },
            { update: { name: database + '/documents/recentPlay/' + id,
              fields: { rows: { stringValue: JSON.stringify(recent) } } } },
          ] }),
        });
      } else {
        const condition = new URLSearchParams(version
          ? { 'currentDocument.updateTime': version } : { 'currentDocument.exists': 'false' });
        for (const field of updateMask.fieldPaths) condition.append('updateMask.fieldPaths', field);
        response = await fetch(url + '?' + condition, {
          method: 'PATCH', headers: await headers(), body: JSON.stringify({ fields }),
        });
      }
      if (response.ok) return true;
      const error = await response.json();
      if (['ALREADY_EXISTS','FAILED_PRECONDITION','ABORTED','NOT_FOUND'].includes(error.error?.status)) return false;
      throw Error('Cannot save activity');
    },
  };
}
