const { lolKey } = require('./lol');

const POLL_MS = 2000;

// secondsLeft alone must not cause a push, so compare lol by its key only.
const signature = (s) => JSON.stringify(s && { ...s, lol: lolKey(s.lol) });

function createState({ platform, hub, caps, lol }) {
  let current = null;
  let timer = null;
  let chain = Promise.resolve();

  async function read() {
    const [volume, brightness, media] = await Promise.all([
      caps.volume ? platform.getVolume().catch(() => null) : null,
      caps.brightness ? platform.getBrightness().catch(() => null) : null,
      caps.media ? platform.getMedia().catch(() => null) : null
    ]);
    return {
      volume: volume ? volume.volume : null,
      muted: volume ? Boolean(volume.muted) : false,
      brightness: typeof brightness === 'number' ? brightness : null,
      media: media || null,
      lol: lol.get()
    };
  }

  function refresh(exceptId) {
    const job = chain.then(async () => {
      const next = await read();
      const changed = signature(next) !== signature(current);
      current = next;
      if (changed) hub.broadcast('STATE', next, exceptId);
      return next;
    });
    chain = job.catch(() => {});
    return job;
  }

  return {
    refresh,
    patch() {
      if (!current) return;
      current = { ...current, lol: lol.get() };
      hub.broadcast('STATE', current);
    },
    async pushTo(socket) {
      const next = await refresh(socket.id);
      socket.emit('STATE', next);
    },
    sync(clients) {
      if (clients > 0 && !timer) {
        timer = setInterval(() => refresh().catch(() => {}), POLL_MS);
      } else if (clients === 0 && timer) {
        clearInterval(timer);
        timer = null;
      }
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    }
  };
}

module.exports = { createState };
