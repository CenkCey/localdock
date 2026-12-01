const https = require('https');
const { codedError } = require('./lock');

// shortcut: trusts any cert on 127.0.0.1:<lcu port>, pin riotgames.pem if a local MITM ever matters
const agent = new https.Agent({ rejectUnauthorized: false, keepAlive: true });

function parseArgs(cmd) {
  if (typeof cmd !== 'string') return null;
  const port = /--app-port=["]?(\d+)/.exec(cmd);
  const token = /--remoting-auth-token=["]?([\w-]+)/.exec(cmd);
  return port && token ? { port: Number(port[1]), token: token[1] } : null;
}

function installDir(cmd) {
  // Riot quotes the whole argument ("--install-directory=C:/Riot Games/..."), so stop at a quote or the next flag.
  const m = /--install-directory=["]?([^"]+?)(?:"|\s--|$)/.exec(typeof cmd === 'string' ? cmd : '');
  return m ? m[1] : null;
}

// lockfile: LeagueClient:<pid>:<port>:<password>:https
function parseLockfile(text) {
  const p = String(text).trim().split(':');
  return p.length >= 5 && /^\d+$/.test(p[2]) && p[3] ? { port: Number(p[2]), token: p[3] } : null;
}

function request(conn, method, path) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      { host: '127.0.0.1', port: conn.port, path, method, agent, auth: `riot:${conn.token}`, timeout: 3000, headers: { Accept: 'application/json' } },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          let body = null;
          try {
            body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          } catch (e) {}
          resolve({ status: res.statusCode, body });
        });
      }
    );
    req.on('timeout', () => req.destroy(codedError('TIMEOUT')));
    req.on('error', (e) => reject(codedError(e.code || 'EXEC_FAILED')));
    req.end();
  });
}

module.exports = { parseArgs, installDir, parseLockfile, request };
