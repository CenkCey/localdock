import { useEffect, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import { useDockContext } from '../DockContext.js';
import { useTask } from '../hooks.js';
import { errorText } from '../protocol.js';
import { tap, reject, alert, success } from '../haptics.js';

const HOLD_MS = 2500;
const RING = 2 * Math.PI * 52;

const FINAL = {
  declined: { kicker: 'DECLINED', note: 'You declined the match.', bad: true },
  expired: { kicker: 'MISSED', note: 'Time ran out. You are out of the queue.', bad: true },
  over: { kicker: 'MISSED', note: 'This ready check is already over.', bad: true },
  requeue: { kicker: 'BACK IN QUEUE', note: 'Another player declined. You are back in the queue.', bad: true },
  matched: { kicker: 'MATCH ACCEPTED', note: 'Champion select is starting.', bad: false }
};

// Decides how a card ends once the phase leaves ReadyCheck.
function outcome(response, phase) {
  if (response === 'Declined') return 'declined';
  if (response !== 'Accepted') return 'expired';
  return phase === 'ChampSelect' ? 'matched' : 'requeue';
}

export default function LolCard() {
  const dock = useDockContext();
  const lol = dock.live.state && dock.live.state.lol;
  const task = useTask();
  const [card, setCard] = useState(null);
  const cardRef = useRef(null);
  const [now, setNow] = useState(Date.now);
  const [note, setNote] = useState('');

  const rc = lol && lol.phase === 'ReadyCheck' ? lol.readyCheck : null;
  const phase = lol ? lol.phase : null;

  function put(next) {
    cardRef.current = next;
    setCard(next);
  }

  function finish(kind, haptic = true) {
    const cur = cardRef.current;
    if (!cur || cur.final) return;
    put({ ...cur, final: kind });
    if (!haptic || kind === 'declined') return;
    if (kind === 'matched') success();
    else reject();
  }

  // Runs on every STATE push; the server sends one whenever phase, check id or response changes.
  useEffect(() => {
    const prev = cardRef.current;
    if (rc) {
      const at = Date.now();
      const deadline = at + Math.max(0, Number(rc.secondsLeft) || 0) * 1000;
      if (!prev || prev.id !== rc.id) {
        alert();
        setNote('');
        put({ id: rc.id, total: Math.max(1, rc.secondsLeft || 0), deadline, response: rc.response, final: null });
      } else {
        // min(): a STATE pushed for another reason must never move the deadline back.
        put({
          ...prev,
          deadline: Math.min(prev.deadline, deadline),
          total: Math.max(prev.total, rc.secondsLeft || 0),
          response: rc.response,
          final: prev.final || (rc.response === 'Declined' ? 'declined' : null)
        });
      }
      setNow(at);
      return;
    }
    if (!lol) put(null);
    else if (prev && !prev.final) finish(outcome(prev.response, phase));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dock.live.state]);

  const live = Boolean(card && !card.final);
  useEffect(() => {
    if (!live) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [live]);

  const left = card ? Math.max(0, Math.ceil((card.deadline - now) / 1000)) : 0;

  useEffect(() => {
    if (live && left === 0 && card.response === 'None') finish('expired');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, left]);

  const final = card && card.final;
  useEffect(() => {
    if (!final) return undefined;
    const timer = setTimeout(() => put(null), HOLD_MS);
    return () => clearTimeout(timer);
  }, [final]);

  if (!card) return null;

  async function answer(accept) {
    tap();
    setNote('');
    const result = await task.run(() => dock.request('LOL_READY', { checkId: card.id, accept }));
    if (result.ok) return;
    if (result.error === 'NOT_FOUND') {
      finish('over', false);
      return;
    }
    reject();
    setNote(errorText(result.error));
  }

  const accepted = card.response === 'Accepted';
  const ending = final ? FINAL[final] : null;
  const kicker = ending ? ending.kicker : accepted ? 'ACCEPTED' : 'MATCH FOUND';
  const text = ending ? ending.note : task.busy ? 'Sending' : note || (accepted ? 'Waiting for the other players.' : '');
  const urgent = left <= 3;
  const spoken = Math.ceil(left / 3) * 3;

  return (
    <div className="fullscreen rc" role="alertdialog" aria-modal="true" aria-label="League of Legends ready check">
      <div className="rc-head">
        <p className={ending && ending.bad ? 'rc-kicker bad' : 'rc-kicker'}>{kicker}</p>
        <p className="sheet-sub">League of Legends</p>
      </div>

      {!ending && (
        <div className={urgent ? 'rc-ring urgent' : 'rc-ring'} role="timer" aria-label={`${spoken} seconds left`}>
          <svg viewBox="0 0 120 120" aria-hidden="true">
            <circle className="rc-track" cx="60" cy="60" r="52" />
            <circle
              className="rc-fill"
              cx="60"
              cy="60"
              r="52"
              strokeDasharray={RING}
              strokeDashoffset={RING * (1 - Math.min(1, left / card.total))}
            />
          </svg>
          <span className="rc-time lcd" aria-hidden="true">
            {left}
            <small>seconds</small>
          </span>
        </div>
      )}

      <div className="rc-actions">
        {!ending && !accepted && (
          <button className="primary-btn rc-accept" onClick={() => answer(true)} disabled={task.busy}>
            <Check size={24} strokeWidth={2.25} />
            Accept
          </button>
        )}
        {!ending && !accepted && (
          <button className="danger-btn rc-decline" onClick={() => answer(false)} disabled={task.busy}>
            <X size={22} strokeWidth={2.25} />
            Decline
          </button>
        )}
        {!ending && accepted && (
          <button className="bar-btn danger" onClick={() => answer(false)} disabled={task.busy}>
            Decline instead
          </button>
        )}
        <p className="rc-note" aria-live="polite">
          {text}
        </p>
      </div>
    </div>
  );
}
