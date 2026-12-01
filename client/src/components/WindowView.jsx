import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, Keyboard, Minimize2 } from 'lucide-react';
import { useDockContext } from '../DockContext.js';
import { useKeyboardInput, useLongPress } from '../hooks.js';
import { errorText, windowUrl } from '../protocol.js';
import { tapPoint } from '../touchpad.js';
import { tap, tick, reject } from '../haptics.js';

// Frames are pulled one at a time, so this only caps the rate (about 16 fps); the helper needs 15-55 ms per frame.
const MIN_GAP = 60;
const RETRY = 2000;
const STEP = 36; // px of finger travel per wheel notch
const DRAG = 10; // px before a touch counts as a drag instead of a tap

export default function WindowView({ win, onClose }) {
  const dock = useDockContext();
  const { state, client, request } = dock;
  const canvasRef = useRef(null);
  const stageRef = useRef(null);
  const times = useRef([]);
  const fails = useRef(0);
  const downAt = useRef({ x: 0, y: 0 });
  const drag = useRef({ y: 0, acc: 0, moved: false, busy: false, p: null });
  const [width] = useState(() => Math.min(1600, Math.round(window.innerWidth * (window.devicePixelRatio || 1))));
  const [hidden, setHidden] = useState(document.hidden);
  const [mode, setMode] = useState('loading');
  const [fps, setFps] = useState(0);
  const [kick, setKick] = useState(0);
  const [ring, setRing] = useState(null);
  const [hint, setHint] = useState(true);
  const [height, setHeight] = useState(null);
  const kb = useKeyboardInput(dock.sendInput);
  const stopped = mode === 'closed';

  useEffect(() => {
    const onVis = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // Pull loop: next frame only after the last one finished, at most one start per MIN_GAP.
  useEffect(() => {
    if (hidden || stopped || !state.httpBase || !state.httpKey) return undefined;
    let alive = true;
    let timer = null;
    let img = null;
    let count = 0;

    function next(delay) {
      timer = setTimeout(load, delay);
    }

    async function failed() {
      fails.current += 1;
      await request('WINDOWS_GET');
      if (!alive) return;
      const list = (client.last('WINDOWS') || {}).items || [];
      const item = list.find((w) => w.hwnd === win.hwnd);
      if (!item) {
        setMode('closed');
        return;
      }
      if (item.minimized) setMode('minimized');
      else if (fails.current >= 3) setMode('lost');
      next(RETRY);
    }

    function load() {
      const started = Date.now();
      img = new Image();
      img.onload = () => {
        if (!alive) return;
        const canvas = canvasRef.current;
        if (canvas) {
          if (canvas.width !== img.naturalWidth) canvas.width = img.naturalWidth;
          if (canvas.height !== img.naturalHeight) canvas.height = img.naturalHeight;
          canvas.getContext('2d').drawImage(img, 0, 0);
        }
        fails.current = 0;
        const t = (times.current = [...times.current, Date.now()].slice(-5));
        if (t.length > 1) setFps(((t.length - 1) * 1000) / (t[t.length - 1] - t[0]));
        setMode('live');
        next(Math.max(0, MIN_GAP - (Date.now() - started)));
      };
      img.onerror = () => {
        if (alive) failed();
      };
      count += 1;
      img.src = windowUrl(state.httpBase, state.httpKey, win.hwnd, width, `${Date.now()}${count}`);
    }

    times.current = [];
    load();
    return () => {
      alive = false;
      clearTimeout(timer);
      if (img) img.onload = img.onerror = null;
    };
  }, [hidden, stopped, kick, state.httpBase, state.httpKey, win.hwnd, width, client, request]);

  // Keep the picture above the iOS keyboard.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!kb.active || !vv) {
      setHeight(null);
      return undefined;
    }
    const onResize = () => setHeight(vv.height);
    onResize();
    vv.addEventListener('resize', onResize);
    return () => vv.removeEventListener('resize', onResize);
  }, [kb.active]);

  useEffect(() => {
    if (!ring) return undefined;
    const timer = setTimeout(() => setRing(null), 300);
    return () => clearTimeout(timer);
  }, [ring]);

  async function click(button, clientX, clientY) {
    const canvas = canvasRef.current;
    if (!canvas || mode !== 'live') return;
    const p = tapPoint(canvas.getBoundingClientRect(), canvas.width, canvas.height, clientX, clientY);
    if (!p) return;
    if (button === 'left') tick();
    else tap();
    const stage = stageRef.current.getBoundingClientRect();
    setRing({ x: clientX - stage.left, y: clientY - stage.top, at: Date.now() });
    setHint(false);
    const result = await request('WINDOW_TAP', { hwnd: win.hwnd, x: p.x, y: p.y, button });
    if (!result.ok) {
      reject();
      dock.flash(errorText(result.error), true);
    }
  }

  // Dragging up or down scrolls the window under the first touch point, like on a phone: finger down scrolls up.
  function flushScroll() {
    const d = drag.current;
    const notches = Math.trunc(d.acc / STEP);
    if (d.busy || !notches || !d.p || mode !== 'live') return;
    d.acc -= notches * STEP;
    d.busy = true;
    request('WINDOW_SCROLL', { hwnd: win.hwnd, x: d.p.x, y: d.p.y, dy: Math.max(-20, Math.min(20, notches)) }).then((result) => {
      d.busy = false;
      if (!result.ok && result.error !== 'BAD_PARAMS') dock.flash(errorText(result.error), true);
      else flushScroll();
    });
  }

  function dragStart(event) {
    const canvas = canvasRef.current;
    drag.current = { ...drag.current, y: event.clientY, start: event.clientY, acc: 0, moved: false, p: canvas && tapPoint(canvas.getBoundingClientRect(), canvas.width, canvas.height, event.clientX, event.clientY) };
  }

  function dragMove(event) {
    const d = drag.current;
    if (!d.p || (event.pointerType === 'mouse' && !event.buttons)) return;
    d.acc += event.clientY - d.y;
    d.y = event.clientY;
    if (Math.abs(event.clientY - d.start) > DRAG) d.moved = true;
    if (d.moved) flushScroll();
  }

  const hold = useLongPress(() => click('right', downAt.current.x, downAt.current.y));

  async function restore() {
    tap();
    const result = await request('WINDOW_ACT', { hwnd: win.hwnd, op: 'restore' });
    if (result.ok) {
      setMode('loading');
      setKick((k) => k + 1);
    } else if (result.error === 'NOT_FOUND') setMode('closed');
    else {
      reject();
      dock.flash(errorText(result.error), true);
    }
  }

  let rate = `${Math.round(fps)} fps`;
  let slow = false;
  if (hidden) rate = 'Paused';
  else if (mode !== 'live' && fps === 0) rate = '';
  else if (fps < 1) {
    rate = 'Slow';
    slow = true;
  }

  return (
    <div
      className="fullscreen pad-full wv"
      role="dialog"
      aria-modal="true"
      aria-label={win.title}
      style={height ? { height } : undefined}
    >
      <div className="fs-bar wv-bar">
        <button className="pad-ic" onClick={onClose} aria-label="Back">
          <ChevronLeft size={22} strokeWidth={2.5} />
        </button>
        <span className="wv-title">{win.title}</span>
        {rate && (
          <span className={slow ? 'pad-pill wv-rate slow' : 'pad-pill wv-rate'} aria-hidden="true">
            {rate}
          </span>
        )}
        {state.caps.input && (
          <button className={kb.active ? 'pad-ic on' : 'pad-ic'} onClick={kb.toggle} aria-label="Keyboard" aria-pressed={kb.active}>
            <Keyboard size={20} strokeWidth={2.25} />
          </button>
        )}
      </div>

      <div className="wv-stage" ref={stageRef}>
        <canvas
          ref={canvasRef}
          className={mode === 'live' || mode === 'loading' ? 'wv-frame' : 'wv-frame dim'}
          role="img"
          aria-label={`Live picture of ${win.title}. Tap to click, hold to right click, drag to scroll.`}
          {...hold.handlers}
          onPointerDown={(event) => {
            downAt.current = { x: event.clientX, y: event.clientY };
            dragStart(event);
            hold.handlers.onPointerDown(event);
          }}
          onPointerMove={(event) => {
            dragMove(event);
            hold.handlers.onPointerMove(event);
          }}
          onClick={(event) => {
            if (drag.current.moved) {
              drag.current.moved = false;
              return;
            }
            if (hold.consumed()) return;
            click('left', event.clientX, event.clientY);
          }}
        />
        {ring && <span key={ring.at} className="wv-ring" style={{ left: ring.x, top: ring.y }} aria-hidden="true" />}

        {mode === 'loading' && <p className="empty wv-msg">Loading the window</p>}
        {mode === 'minimized' && (
          <div className="wv-msg">
            <Minimize2 size={32} strokeWidth={2.25} />
            <p className="empty">This window is minimized.</p>
            <button className="primary-btn" onClick={restore}>
              Restore
            </button>
          </div>
        )}
        {mode === 'closed' && (
          <div className="wv-msg">
            <p className="empty">This window was closed.</p>
            <button className="primary-btn" onClick={onClose}>
              Back to windows
            </button>
          </div>
        )}
        {mode === 'lost' && (
          <p className="result bad wv-lost" role="status">
            Lost the picture. Retrying.
          </p>
        )}
      </div>

      {hint && mode === 'live' && <span className="pad-status wv-hint">Tap to click · Hold to right click · Drag to scroll</span>}
      <input ref={kb.ref} {...kb.inputProps} />
    </div>
  );
}
