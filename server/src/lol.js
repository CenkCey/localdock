const PHASE_PATH = '/lol-gameflow/v1/gameflow-phase';
const RC_PATH = '/lol-matchmaking/v1/ready-check';
// shortcut: `timer` is elapsed seconds (verified live); the 12 s window is still assumed, a real check ended at timer=10
const READY_SECONDS = 12;
const RESPONSES = new Set(['None', 'Accepted', 'Declined']);
const NOT_FOUND = { ok: false, error: 'NOT_FOUND' };

// Only these fields trigger a push; secondsLeft is a snapshot the client counts down.
function lolKey(lol) {
  if (!lol) return '';
  const rc = lol.readyCheck;
  return `${lol.phase}|${rc ? `${rc.id}|${rc.response}` : ''}`;
}

function createLol({ platform, caps, active, onTick, now = Date.now }) {
  let conn = null;
  let current = null;
  let check = null;
  let lastKey = '';
  let on = false;
  let timer = null;
  let chain = Promise.resolve();

  async function read() {
    if (!conn) conn = await platform.lolFind().catch(() => null);
    if (!conn) return null;
    const res = await platform.lcu(conn, 'GET', PHASE_PATH);
    const phase = res.status === 200 && typeof res.body === 'string' ? res.body : 'None';
    if (phase !== 'ReadyCheck') {
      check = null;
      return { phase, readyCheck: null };
    }
    const rc = await platform.lcu(conn, 'GET', RC_PATH);
    if (rc.status !== 200 || !rc.body || typeof rc.body.timer !== 'number') return { phase, readyCheck: null };
    const t = rc.body.timer;
    if (!check || t < check.timer) check = { id: `rc_${now()}`, timer: t };
    else check.timer = t;
    return {
      phase,
      readyCheck: {
        id: check.id,
        secondsLeft: Math.max(0, Math.round(READY_SECONDS - t)),
        response: RESPONSES.has(rc.body.playerResponse) ? rc.body.playerResponse : 'None'
      }
    };
  }

  function tick() {
    const job = chain.then(async () => {
      let next;
      try {
        next = await read();
      } catch (e) {
        conn = null;
        check = null;
        next = null;
      }
      current = next;
      const key = lolKey(next);
      const changed = key !== lastKey;
      lastKey = key;
      if (onTick) onTick(current, changed);
      return current;
    });
    chain = job.catch(() => {});
    return job;
  }

  function delay() {
    if (!conn) return 5000;
    return current && current.phase === 'ReadyCheck' ? 1000 : 2000;
  }

  function schedule(ms) {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      await tick().catch(() => {});
      if (on) schedule(delay());
    }, ms);
  }

  return {
    lolKey,
    get: () => current,
    tick,
    sync() {
      const want = Boolean(caps.lol) && active();
      if (want && !on) {
        on = true;
        schedule(0);
      } else if (!want && on) {
        on = false;
        clearTimeout(timer);
        current = null;
        check = null;
        lastKey = '';
      }
    },
    stop() {
      on = false;
      clearTimeout(timer);
    },
    async respond(checkId, accept) {
      await tick();
      if (!conn || !check || check.id !== checkId) return NOT_FOUND;
      let res;
      try {
        res = await platform.lcu(conn, 'POST', `${RC_PATH}/${accept ? 'accept' : 'decline'}`);
      } catch (e) {
        return { ok: false, error: 'EXEC_FAILED' };
      }
      await tick();
      if (res.status >= 400) return check && check.id === checkId ? { ok: false, error: 'EXEC_FAILED' } : NOT_FOUND;
      return { ok: true };
    }
  };
}

module.exports = { createLol, lolKey, PHASE_PATH, RC_PATH };
