import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup } from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js';

const auth = getAuth(initializeApp({
  projectId: 'ds-xmas', authDomain: 'ds-xmas.firebaseapp.com',
  apiKey: 'AIzaSyDJbHfSeeiA3PKuMtO9R4kmO_J0HGAfTIQ',
  appId: '1:818033525589:web:cc6ca8150c0c506bff25dc',
}));
await auth.authStateReady();
const login = document.createElement('button');
login.textContent = '使用 Google 帳號登入';
document.querySelector('#state').after(login);
login.onclick = async () => {
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    await signInWithPopup(auth, provider);
    location.reload();
  } catch {
    document.querySelector('#error').textContent = '登入未完成，請再試一次。';
  }
};
export const signedIn = () => Boolean(auth.currentUser);
export async function token() {
  if (!auth.currentUser) throw Error('請先登入');
  return auth.currentUser.getIdToken();
}
