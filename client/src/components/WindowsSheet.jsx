import { useCallback, useEffect, useState } from 'react';
import { MoreHorizontal, RefreshCw } from 'lucide-react';
import Sheet from './Sheet.jsx';
import { AppIcon } from './Tile.jsx';
import { useDockContext } from '../DockContext.js';
import { useTask } from '../hooks.js';
import { errorText } from '../protocol.js';
import { tap, tick, reject } from '../haptics.js';

export default function WindowsSheet({ onClose, onView }) {
  const { state, live, request } = useDockContext();
  const items = live.windows;
  const task = useTask();
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [note, setNote] = useState(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    await request('WINDOWS_GET');
    setLoading(false);
  }, [request]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function act(win, op) {
    tap();
    setNote(null);
    setConfirm(null);
    if (op !== 'focus') setOpen(null);
    const result = await task.run(() => request('WINDOW_ACT', { hwnd: win.hwnd, op }));
    if (result.ok) {
      if (op === 'close') setNote({ text: `Asked ${win.app || 'the app'} to close.`, bad: false });
    } else if (result.error === 'NOT_FOUND') {
      setNote({ text: 'That window is already closed.', bad: false });
    } else {
      reject();
      setNote({ text: errorText(result.error), bad: true });
    }
    refresh();
  }

  return (
    <Sheet title="Open windows" onClose={onClose} tall>
      {items && items.length > 0 && (
        <ul className="list">
          {items.map((win) => {
            const expanded = open === win.hwnd;
            const status = win.active ? 'Active' : win.minimized ? 'Minimized' : '';
            const classes = ['row', 'win-row', win.active ? 'on' : '', win.minimized ? 'min' : ''].filter(Boolean).join(' ');
            return (
              <li key={win.hwnd}>
                <div className={classes}>
                  <div className="win-head">
                    <button
                      className="win-main"
                      onClick={() => act(win, 'focus')}
                      disabled={task.busy}
                      aria-label={status ? `${win.title}, ${status.toLowerCase()}` : win.title}
                    >
                      <span className="row-icon">
                        <AppIcon appId={win.icon} />
                      </span>
                      <span className="win-text">
                        <span className="win-title">{win.title}</span>
                        <span className="win-sub">{status ? `${win.app} · ${status}` : win.app}</span>
                      </span>
                    </button>
                    <button
                      className="icon-btn win-more"
                      onClick={() => {
                        tick();
                        setConfirm(null);
                        setOpen(expanded ? null : win.hwnd);
                      }}
                      aria-label={`Actions for ${win.title}`}
                      aria-expanded={expanded}
                    >
                      <MoreHorizontal size={20} strokeWidth={2.25} />
                    </button>
                  </div>
                  {expanded && (
                    <div className="win-acts">
                      {win.minimized ? (
                        <button className="bar-btn" onClick={() => act(win, 'restore')} disabled={task.busy}>
                          Restore
                        </button>
                      ) : (
                        <>
                          <button className="bar-btn" onClick={() => act(win, 'minimize')} disabled={task.busy}>
                            Minimize
                          </button>
                          <button className="bar-btn" onClick={() => act(win, 'maximize')} disabled={task.busy}>
                            Maximize
                          </button>
                        </>
                      )}
                      {state.caps.windowView && (
                        <button
                          className="bar-btn"
                          onClick={() => {
                            tick();
                            onView(win);
                          }}
                        >
                          View
                        </button>
                      )}
                      <button
                        className="bar-btn danger"
                        onClick={() => {
                          tick();
                          setConfirm(win.hwnd);
                        }}
                        disabled={task.busy}
                      >
                        Close
                      </button>
                    </div>
                  )}
                  {expanded && confirm === win.hwnd && (
                    <div className="confirm" role="alertdialog" aria-label={`Close ${win.title}`}>
                      <p>
                        Close "{win.title}"? The app may ask to save first.
                      </p>
                      <div className="confirm-actions">
                        <button onClick={() => setConfirm(null)}>Cancel</button>
                        <button className="red" onClick={() => act(win, 'close')} disabled={task.busy}>
                          Close
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {!items && <p className="empty">Loading windows from the PC</p>}
      {items && items.length === 0 && <p className="empty">No open windows on the PC.</p>}
      <div className="win-foot">
        <button className="bar-btn" onClick={refresh} disabled={loading}>
          <RefreshCw size={16} strokeWidth={2.25} className={loading ? 'spin' : ''} />
          Refresh
        </button>
      </div>
      {note && (
        <p className={note.bad ? 'result bad' : 'result'} role="status">
          {note.text}
        </p>
      )}
    </Sheet>
  );
}
