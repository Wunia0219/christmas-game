import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js';
import { activityDocument } from './src/activity/environment.js';

const auth = getAuth(initializeApp({
  projectId: 'ds-xmas', authDomain: 'ds-xmas.firebaseapp.com',
  apiKey: 'AIzaSyDJbHfSeeiA3PKuMtO9R4kmO_J0HGAfTIQ',
  appId: '1:818033525589:web:cc6ca8150c0c506bff25dc',
}));
await auth.authStateReady();
// A second tab can sign out or switch accounts while private data is visible.
const initialUid = auth.currentUser?.uid;
onAuthStateChanged(auth, user => {
  if (user?.uid !== initialUid) location.reload();
});
const login = document.createElement('button');
const status = document.createElement('p');
status.setAttribute('role', 'status');
status.hidden = true;
const controls = document.querySelector('#admin-auth');
controls.append(status, login);
controls.hidden = false;
let canManage = false;
export function showAccess(authorized, role) {
  canManage = authorized;
  status.hidden = !authorized;
  status.textContent = authorized ? (role === 'staff' ? '工作人員已登入' : '管理員已登入') : '';
  login.textContent = authorized ? '登出 Google 帳號'
    : auth.currentUser ? '切換 Google 帳號' : '使用 Google 帳號登入';
}
showAccess(false);
login.onclick = async () => {
  login.disabled = true;
  const error = document.querySelector('#auth-error');
  error.textContent = '';
  try {
    if (canManage) await signOut(auth);
    else {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
    }
    location.reload();
  } catch (err) {
    if (err.code === 'auth/popup-blocked') error.textContent = '請允許瀏覽器開啟 Google 登入視窗，再試一次。';
    else if (err.code === 'auth/network-request-failed') error.textContent = '無法連線到 Google，請稍後再試。';
    else error.textContent = canManage ? '登出未完成，請再試一次。' : '登入未完成，請再試一次。';
  } finally {
    login.disabled = false;
  }
};
export const signedIn = () => Boolean(auth.currentUser);
export async function token() {
  if (!auth.currentUser) throw Error('請先登入');
  return auth.currentUser.getIdToken();
}

export async function watchRecent(environment, update, fail, signal) {
  const { getFirestore, doc, onSnapshot } = await import('https://www.gstatic.com/firebasejs/12.7.0/firebase-firestore.js');
  if (signal.aborted) return;
  const summary = doc(getFirestore(auth.app), 'recentPlay', activityDocument(environment));
  const realNames = new Map();
  async function resolveNames(rows) {
    const sealedNames = [...new Set(rows.map(row => row.sealedName).filter(name => name && !realNames.has(name)))];
    if (sealedNames.length) {
      const response = await fetch('/api/admin/recent-names', { method: 'POST',
        headers: { Authorization: 'Bearer ' + await token(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ sealedNames }), signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]) });
      if (!response.ok) throw Error('無法讀取真實姓名');
      const { names } = await response.json();
      sealedNames.forEach((name, index) => realNames.set(name, names[index]));
    }
    return rows.map(({ sealedName, ...row }) => ({ ...row, realName: realNames.get(sealedName) }));
  }
  let previous, namesReady, sequence = 0;
  const unsubscribe = onSnapshot(summary, { includeMetadataChanges: true }, snapshot => {
    const payload = snapshot.get('rows') ?? '[]';
    if (payload !== previous) {
      previous = payload;
      namesReady = resolveNames(JSON.parse(payload));
    }
    const version = ++sequence;
    void namesReady.then(rows => {
      if (version === sequence && !signal.aborted) update(rows, snapshot.metadata.fromCache);
    }, error => {
      if (version === sequence && !signal.aborted) fail(error);
    });
  }, fail);
  signal.addEventListener('abort', unsubscribe, { once: true });
}
