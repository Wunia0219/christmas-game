export function bindPaddlePointer(field, game, enabled) {
  let gesture;
  let target;
  let touch = false;

  function clear() {
    gesture = undefined;
    target = undefined;
    touch = false;
    game.stopPaddle();
  }

  function moveMouse(event) {
    touch = false;
    const bounds = field.getBoundingClientRect();
    if (bounds.width) target = (event.clientX - bounds.left) * game.width / bounds.width;
  }

  function move(event) {
    if (!touch) return moveMouse(event);
    // 碰牆後不累積位移，反向滑動就能立刻折返。
    target = game.clampPaddleX(target + (event.clientX - gesture.x) * gesture.scale);
    gesture.x = event.clientX;
  }

  field.addEventListener('pointerdown', (event) => {
    if (!enabled() || gesture || event.target.closest('button') || !event.isPrimary || event.button !== 0) return;
    const { width } = field.getBoundingClientRect();
    if (!width) return;
    field.focus({ preventScroll: true });
    touch = event.pointerType !== 'mouse';
    gesture = { id: event.pointerId, x: event.clientX, scale: game.width / width };
    if (touch) {
      game.stopPaddle();
      target = game.paddleX;
    } else moveMouse(event);
    field.setPointerCapture(event.pointerId);
  });
  field.addEventListener('pointermove', (event) => {
    if (!enabled() || event.target.closest('button')) return;
    if (gesture?.id === event.pointerId) move(event);
    // 待發球時只用點按或拖曳定位，移向發球鈕不會帶走球拍。
    else if (!gesture && game.phase !== 'serve' && event.pointerType === 'mouse') moveMouse(event);
  });
  field.addEventListener('pointerup', (event) => {
    if (gesture?.id !== event.pointerId) return;
    // 保留兩幀之間的短滑。
    move(event);
    gesture = undefined;
  });
  function cancel(event) {
    if (gesture?.id === event.pointerId) clear();
  }
  field.addEventListener('pointercancel', cancel);
  field.addEventListener('lostpointercapture', cancel);
  return {
    clear,
    finishFrame() {
      if (touch && !gesture) clear();
    },
    get target() { return target; },
    get touch() { return touch; },
  };
}
