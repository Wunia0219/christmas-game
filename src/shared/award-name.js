export function cleanAwardName(value) {
  if (typeof value !== 'string') return '';
  const name=value.trim().normalize('NFC');
  return name && name.length<=64 && !/[\p{Cc}\p{Bidi_Control}]/u.test(name) ? name : '';
}

export const awardRequired = '請填寫真實姓名，領獎時會用到。';
