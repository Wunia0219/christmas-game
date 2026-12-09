const graphemes = new Intl.Segmenter('zh-Hant', { granularity: 'grapheme' });
const searchKey = character => character.normalize('NFKC').toLowerCase();

export function createNameSearch(query) {
  const required = new Map();
  for (const { segment } of graphemes.segment(query)) {
    const key = searchKey(segment);
    if (!key.trim()) continue;
    required.set(key, (required.get(key) ?? 0) + 1);
  }
  if (!required.size) return;

  return name => {
    const remaining = new Map(required);
    const parts = Array.from(graphemes.segment(name), ({ segment }) => {
      const key = searchKey(segment);
      const count = remaining.get(key);
      if (count === 1) remaining.delete(key);
      else if (count > 1) remaining.set(key, count - 1);
      return { segment, matched: required.has(key) };
    });
    if (!remaining.size) return parts;
  };
}
