import { useCallback, useEffect, useRef, useState } from 'react';
import { splitText } from './touchpad.js';
import { tap } from './haptics.js';

export function useSwipe({ onUp, onDown, threshold = 36 }) {
  const start = useRef(null);
  const didSwipe = useRef(false);

  const onPointerDown = useCallback((event) => {
    didSwipe.current = false;
    start.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
  }, []);

  const onPointerMove = useCallback(
    (event) => {
      const s = start.current;
      if (!s || s.id !== event.pointerId) return;
      const dy = event.clientY - s.y;
      const dx = event.clientX - s.x;
      if (Math.abs(dy) < threshold || Math.abs(dy) < Math.abs(dx)) return;
      start.current = null;
      didSwipe.current = true;
      if (dy < 0 && onUp) onUp();
      if (dy > 0 && onDown) onDown();
    },
    [onUp, onDown, threshold]
  );

  const onPointerEnd = useCallback(() => {
    start.current = null;
  }, []);

  const swiped = useCallback(() => didSwipe.current, []);

  return {
    handlers: { onPointerDown, onPointerMove, onPointerUp: onPointerEnd, onPointerCancel: onPointerEnd },
    swiped
  };
}

export function useLongPress(onLong, ms = 500, tolerance = 10) {
  const timer = useRef(null);
  const origin = useRef(null);
  const fired = useRef(false);

  const cancel = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = null;
    origin.current = null;
  }, []);

  useEffect(() => cancel, [cancel]);

  const onPointerDown = useCallback(
    (event) => {
      fired.current = false;
      origin.current = { x: event.clientX, y: event.clientY };
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        fired.current = true;
        timer.current = null;
        onLong();
      }, ms);
    },
    [onLong, ms]
  );

  const onPointerMove = useCallback(
    (event) => {
      const o = origin.current;
      if (!o || !timer.current) return;
      if (Math.hypot(event.clientX - o.x, event.clientY - o.y) > tolerance) cancel();
    },
    [cancel, tolerance]
  );

  const consumed = useCallback(() => {
    const was = fired.current;
    fired.current = false;
    return was;
  }, []);

  return {
    handlers: { onPointerDown, onPointerMove, onPointerUp: cancel, onPointerCancel: cancel, onPointerLeave: cancel },
    consumed
  };
}

export function useTask() {
  const [state, setState] = useState({ busy: false, result: null });
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const run = useCallback(async (fn) => {
    setState({ busy: true, result: null });
    const result = await fn();
    if (alive.current) setState({ busy: false, result });
    return result;
  }, []);

  const clear = useCallback(() => setState({ busy: false, result: null }), []);

  return { ...state, run, clear };
}

const SENTINEL = '\u200b';

function resetInput(el) {
  el.value = SENTINEL;
  try {
    el.setSelectionRange(1, 1);
  } catch {
    return;
  }
}

// Hidden-input keyboard: iOS keyboard text goes to the PC as INPUT text/key. Spread inputProps on an <input ref={ref}>.
export function useKeyboardInput(send) {
  const ref = useRef(null);
  const sendRef = useRef(send);
  const [active, setActive] = useState(false);
  sendRef.current = send;

  const toggle = useCallback(() => {
    tap();
    const el = ref.current;
    if (!el) return;
    if (document.activeElement === el) el.blur();
    else el.focus();
  }, []);

  const inputProps = {
    className: 'hidden-input',
    type: 'text',
    defaultValue: SENTINEL,
    autoCapitalize: 'off',
    autoCorrect: 'off',
    autoComplete: 'off',
    spellCheck: 'false',
    enterKeyHint: 'enter',
    'aria-label': 'Keyboard input for the PC',
    onInput(event) {
      const el = event.currentTarget;
      const native = event.nativeEvent;
      if (native.isComposing) return;
      const type = native.inputType || '';
      if (type.startsWith('delete') || el.value === '') {
        sendRef.current({ type: 'key', key: 'backspace' });
      } else if (type === 'insertLineBreak' || type === 'insertParagraph') {
        sendRef.current({ type: 'key', key: 'enter' });
      } else {
        const text = el.value.split(SENTINEL).join('');
        splitText(text).forEach((part) => sendRef.current({ type: 'text', text: part }));
      }
      resetInput(el);
    },
    onCompositionEnd(event) {
      const el = event.currentTarget;
      const text = el.value.split(SENTINEL).join('');
      if (text) splitText(text).forEach((part) => sendRef.current({ type: 'text', text: part }));
      resetInput(el);
    },
    onKeyDown(event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        sendRef.current({ type: 'key', key: 'enter' });
      }
    },
    onFocus(event) {
      setActive(true);
      resetInput(event.currentTarget);
    },
    onBlur() {
      setActive(false);
    }
  };

  return { ref, active, toggle, inputProps };
}
