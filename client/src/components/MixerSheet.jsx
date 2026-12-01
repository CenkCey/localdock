import { useCallback, useEffect, useState } from 'react';
import { Volume2, VolumeX, RefreshCw } from 'lucide-react';
import Sheet from './Sheet.jsx';
import Slider from './Slider.jsx';
import { AppIcon } from './Tile.jsx';
import { useDockContext } from '../DockContext.js';
import { errorText } from '../protocol.js';
import { tick, reject } from '../haptics.js';

export default function MixerSheet({ onClose }) {
  const { live, request } = useDockContext();
  const apps = live.audioApps;
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    await request('AUDIO_APPS_GET');
    setLoading(false);
  }, [request]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function set(app, patch) {
    const result = await request('AUDIO_APP_SET', { pid: app.pid, ...patch });
    if (result.ok) return;
    if (result.error === 'NOT_FOUND') {
      setNote({ text: `${app.name} stopped playing sound.`, bad: false });
      refresh();
      return;
    }
    reject();
    setNote({ text: errorText(result.error), bad: true });
  }

  return (
    <Sheet title="Volume mixer" onClose={onClose} tall>
      {apps && apps.length > 0 && (
        <ul className="list">
          {apps.map((app) => (
            <li key={app.pid}>
              <div className={app.muted ? 'row mix-row muted' : 'row mix-row'}>
                <span className="row-icon">
                  <AppIcon appId={app.icon} />
                </span>
                <span className="mix-name">{app.name}</span>
                <button
                  className={app.muted ? 'qmute on' : 'qmute'}
                  onClick={() => {
                    tick();
                    set(app, { muted: !app.muted });
                  }}
                  aria-label={app.muted ? `Unmute ${app.name}` : `Mute ${app.name}`}
                  aria-pressed={Boolean(app.muted)}
                >
                  {app.muted ? <VolumeX size={22} strokeWidth={2.25} /> : <Volume2 size={22} strokeWidth={2.25} />}
                </button>
                <div className="mix-slider">
                  <Slider label={`${app.name} volume`} value={app.volume} onSend={(volume) => set(app, { volume })} />
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {!apps && <p className="empty">Loading apps from the PC</p>}
      {apps && apps.length === 0 && <p className="empty">No app is playing sound on the PC right now.</p>}
      <div className="mix-foot">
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
