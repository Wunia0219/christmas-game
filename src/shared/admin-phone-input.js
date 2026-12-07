import { incompletePhone, formatPhoneEdit, isPlayerPhone, phoneDigits, skipPhoneSeparator } from './phone.js';
export function bindAdminPhone(input, { changed = () => {}, invalid = () => {} } = {}) {
  input.oninput = () => {
    const edit = formatPhoneEdit(input.value, input.selectionStart ?? input.value.length);
    input.value = edit.value;
    input.setSelectionRange(edit.caret, edit.caret);
    input.setCustomValidity('');
    changed();
  };
  input.onbeforeinput = event => {
    const { selectionStart: pos, selectionEnd: end, value } = input;
    if (pos !== end || event.isComposing || !event.cancelable) return;
    skipPhoneSeparator(input, event);
    if (event.inputType === 'insertText' && phoneDigits(value).length >= 8) event.preventDefault();
  };
  input.onpaste = event => {
    if (!event.clipboardData) return;
    event.preventDefault();
    const pasted = event.clipboardData.getData('text/plain').trim().normalize('NFKC');
    if (!/^[\d -]+$/.test(pasted)) {
      invalid('請貼上手機號碼。'); return;
    }
    const raw = phoneDigits(pasted);
    if (isPlayerPhone(raw)) input.value = raw;
    else input.setRangeText(raw, input.selectionStart, input.selectionEnd, 'end');
    input.oninput();
  };
  input.oninvalid = event => {
    event.preventDefault();
    invalid(incompletePhone);
    input.focus();
  };
}
