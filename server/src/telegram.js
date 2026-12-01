const https = require('https');
const { codedError } = require('./lock');

const T = {
  found: (n) => `Maç bulundu! Yanıtlamak için ${n} saniyen var.`,
  accept: 'Kabul et',
  decline: 'Reddet',
  accepted: 'Maç kabul edildi.',
  otherDeclined: 'Maç kabul edildi, ama başka bir oyuncu reddetti. Tekrar sıradasın.',
  champSelect: 'Maç kabul edildi. Şampiyon seçimi başlıyor.',
  declined: 'Maç reddedildi.',
  expired: 'Süre doldu. Maç yanıtlanmadı.',
  sent: 'Gönderildi.',
  stale: 'Bu maç artık geçerli değil.',
  paired: 'LocalDock bağlandı. Maç bulununca buradan haber vereceğim.',
  badPin: 'PIN yanlış. Bilgisayardaki LocalDock penceresinde yazan PIN ile /start <PIN> gönder.'
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Errors carry only a status or network code: the token is in the URL and must never reach a log.
function httpsCall(token, method, body, timeoutMs) {
  return new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify(body || {}));
    const req = https.request(
      {
        host: 'api.telegram.org',
        path: `/bot${token}/${method}`,
        method: 'POST',
        timeout: timeoutMs,
        headers: { 'Content-Type': 'application/json', 'Content-Length': data.length }
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          let json = null;
          try {
            json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          } catch (e) {}
          if (res.statusCode === 200 && json && json.ok) resolve(json.result);
          else reject(codedError(String(res.statusCode)));
        });
      }
    );
    req.on('timeout', () => req.destroy(codedError('TIMEOUT')));
    req.on('error', (e) => reject(codedError(/^[A-Z0-9_]+$/.test(String(e.code)) ? e.code : 'NET')));
    req.end(data);
  });
}

function createTelegram({ store, auth, hub, lol, onPaired = () => {}, call = httpsCall }) {
  const cfg = store.read('telegram.json', null);
  const token = cfg && typeof cfg.token === 'string' && cfg.token ? cfg.token : null;
  let chatId = cfg && Number.isInteger(cfg.chatId) ? cfg.chatId : null;
  let offset = 0;
  let stopped = false;
  let sent = null;

  const api = (method, body, ms = 10000) => call(token, method, body, ms);
  const warn = (method, e) => console.warn(`[telegram] ${method} failed: ${e && e.code ? e.code : 'error'}`);
  const say = (chat, text) => api('sendMessage', { chat_id: chat, text }).catch((e) => warn('sendMessage', e));

  function edit(s, text) {
    s.chain = s.chain.then(async (messageId) => {
      if (messageId) {
        await api('editMessageText', { chat_id: chatId, message_id: messageId, text, reply_markup: { inline_keyboard: [] } })
          .catch((e) => warn('editMessageText', e));
      }
      return messageId;
    });
  }

  async function onMessage(m) {
    const text = typeof m.text === 'string' ? m.text.trim() : '';
    if (!m.chat || m.chat.type !== 'private' || !/^\/start(@\w+)?(\s|$)/.test(text)) return;
    const id = m.chat.id;
    const key = `tg:${id}`;
    if (auth.lockout.blocked(key)) return say(id, T.badPin);
    const pin = (/^\/start(?:@\w+)?\s+(\d{6})$/.exec(text) || [])[1];
    if (pin && auth.checkPin(pin)) {
      auth.lockout.clear(key);
      chatId = id;
      store.write('telegram.json', { ...cfg, token, chatId });
      console.log('[telegram] paired');
      onPaired();
      return say(id, T.paired);
    }
    auth.lockout.fail(key);
    return say(id, T.badPin);
  }

  async function onCallback(q) {
    const answer = (text) =>
      api('answerCallbackQuery', { callback_query_id: q.id, text }).catch((e) => warn('answerCallbackQuery', e));
    const msg = q.message;
    if (!chatId || !msg || !msg.chat || msg.chat.id !== chatId) return answer(T.stale);
    const m = /^(acc|dec):(rc_\d{1,16})$/.exec(typeof q.data === 'string' ? q.data : '');
    const res = m ? await lol.respond(m[2], m[1] === 'acc') : { ok: false };
    await answer(res.ok ? T.sent : T.stale);
    if (!res.ok && !(sent && sent.checkId === (m && m[2]))) edit({ chain: Promise.resolve(msg.message_id) }, T.expired);
  }

  async function handleUpdate(u) {
    if (u.message) return onMessage(u.message);
    if (u.callback_query) return onCallback(u.callback_query);
  }

  // Called on every LoL poll tick, so a client that goes to background mid-check still triggers a send.
  function onLol(cur) {
    if (!token || !chatId) return;
    const rc = cur && cur.readyCheck;
    if (sent && rc && rc.id === sent.checkId) {
      if (rc.response !== sent.response) {
        sent.response = rc.response;
        if (rc.response === 'Accepted') edit(sent, T.accepted);
        if (rc.response === 'Declined') edit(sent, T.declined);
      }
    } else if (sent) {
      const done = sent;
      sent = null;
      if (done.response === 'None') edit(done, T.expired);
      else if (done.response === 'Accepted' && cur && cur.phase === 'ChampSelect') edit(done, T.champSelect);
      else if (done.response === 'Accepted' && cur && (cur.phase === 'Matchmaking' || rc)) edit(done, T.otherDeclined);
    }
    if (rc && !sent && rc.response === 'None' && !hub.anyVisible()) {
      const chain = api('sendMessage', {
        chat_id: chatId,
        text: T.found(rc.secondsLeft),
        reply_markup: {
          inline_keyboard: [[
            { text: T.accept, callback_data: `acc:${rc.id}` },
            { text: T.decline, callback_data: `dec:${rc.id}` }
          ]]
        }
      }).then(
        (m) => (m && m.message_id) || null,
        (e) => {
          warn('sendMessage', e);
          return null;
        }
      );
      sent = { checkId: rc.id, response: 'None', chain };
    }
  }

  async function loop() {
    while (!stopped) {
      let updates;
      try {
        updates = await api('getUpdates', { offset, timeout: 50, allowed_updates: ['message', 'callback_query'] }, 60000);
      } catch (e) {
        if (stopped) break;
        warn('getUpdates', e);
        if (e.code === '401' || e.code === '404') break;
        await sleep(e.code === '409' ? 30000 : 5000);
        continue;
      }
      for (const u of Array.isArray(updates) ? updates : []) {
        if (Number.isInteger(u.update_id)) offset = u.update_id + 1;
        await handleUpdate(u).catch((e) => warn('update', e));
      }
    }
  }

  return {
    paired: () => Boolean(token && chatId),
    status: () => (!token ? 'off' : chatId ? 'on (paired)' : 'on (not paired, send /start <PIN> to the bot)'),
    start() {
      if (token) return loop();
      return Promise.resolve();
    },
    stop() {
      stopped = true;
    },
    handleUpdate,
    onLol
  };
}

module.exports = { createTelegram, TEXTS: T };
