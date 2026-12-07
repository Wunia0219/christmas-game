export const isPlayerPhone = value => typeof value === 'string' && /^09\d{8}$/.test(value);
export const phoneDigits = value => value.normalize('NFKC').replace(/\D/g, '');
const group = digits => [digits.slice(0, 2), digits.slice(2, 5), digits.slice(5)].filter(Boolean).join('-');

export function phoneSuffix(text) {
  const digits = phoneDigits(text);
  return group(isPlayerPhone(digits) ? digits.slice(2) : digits);
}

export function formatAdminPhone(number) {
  return isPlayerPhone(number) ? '09' + group(number.slice(2)) : '';
}

export function formatPhoneEdit(value, caret, limitTypedDigits = false) {
  const raw = phoneDigits(value);
  const prefix = isPlayerPhone(raw) ? 2 : 0;
  // 後八碼也可能以 09 開頭，滿十碼才移除前綴。
  const end = limitTypedDigits ? (raw.startsWith('09') ? 10 : 8) : raw.length;
  const suffix = raw.slice(prefix, end);
  const count = Math.max(0, Math.min(phoneDigits(value.slice(0, caret)).length - prefix, suffix.length));
  return { value: group(suffix), caret: count + Number(count > 2) + Number(count > 5) };
}

export function skipPhoneSeparator(input, event) {
  const { selectionStart: pos, selectionEnd, value } = input;
  if (!event.cancelable || event.isComposing || pos !== selectionEnd) return;
  if (event.inputType === 'deleteContentBackward' && value[pos - 1] === '-') input.setSelectionRange(pos - 2, pos);
  if (event.inputType === 'deleteContentForward' && value[pos] === '-') input.setSelectionRange(pos, pos + 2);
}

export const incompletePhone = '請輸入手機號碼的後 8 碼。';

export const phoneConflict = '這支號碼已經有人用了，請先確認是哪位玩家的電話。';
