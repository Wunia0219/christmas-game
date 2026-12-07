export function fieldCheck({ read, check, show, delay = 500 }) {
  let timer, request, previous, pending;
  function reset() {
    clearTimeout(timer);
    timer = undefined;
    request?.abort();
    request = previous = pending = undefined;
    show('', false);
  }
  function schedule(immediate = false) {
    const state = read(immediate);
    if (!state?.key) {
      reset();
      if (state?.message) show(state.message, Boolean(state.error));
      return;
    }
    if (state.key === previous && !timer) return pending;
    if (state.key !== previous) reset();
    clearTimeout(timer);
    previous = state.key;
    const run = async () => {
      timer = undefined;
      const controller = new AbortController();
      request = controller;
      const isCurrent = () => !controller.signal.aborted && read(true)?.key === state.key;
      try {
        const result = await check(state,controller.signal);
        if (isCurrent()) {
          show(result.message || '', Boolean(result.error));
          return result;
        }
      } catch {
        if (isCurrent()) {
          previous = undefined;
          show('目前無法確認，請稍後再試。',false);
        }
      }
    };
    if (immediate) return pending = run();
    timer = setTimeout(() => { pending = run(); },delay);
  }
  return {schedule,reset};
}

export function showField(input, hint, message, error = false) {
  hint.textContent = message;
  hint.hidden = !message;
  hint.toggleAttribute('data-error', Boolean(message && error));
  if (message && error) input.setAttribute('aria-invalid','true');
  else input.removeAttribute('aria-invalid');
}
