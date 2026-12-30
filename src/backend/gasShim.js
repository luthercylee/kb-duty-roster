// Minimal Google Apps Script runtime shim — runs apps-script/Code.gs in the browser (demo mode) or Node (tests).
// Stores sheets as 2D arrays of strings in `store` ({ [sheetName]: string[][] }).

function hkFormat(date, pattern) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Hong_Kong', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
    }).formatToParts(date).map((p) => [p.type, p.value]),
  );
  if (parts.hour === '24') parts.hour = '00';
  return pattern
    .replace(/'T'/g, 'T')
    .replace('yyyy', parts.year)
    .replace('yy', parts.year.slice(2))
    .replace('MM', parts.month)
    .replace('dd', parts.day)
    .replace('HH', parts.hour)
    .replace('mm', parts.minute)
    .replace('ss', parts.second);
}

export function createGasEnv(store) {
  const cacheData = new Map();
  const makeSheet = (name) => {
    const data = store[name];
    const sheet = {
      getDataRange: () => ({ getValues: () => data.map((r) => r.slice()) }),
      getLastRow: () => data.length,
      getLastColumn: () => data.reduce((m, r) => Math.max(m, r.length), 0),
      setFrozenRows: () => {},
      deleteRow: (r) => { data.splice(r - 1, 1); },
      getRange: (row, col, nRows, nCols) => ({
        setNumberFormat() { return this; },
        getValues() {
          const out = [];
          for (let i = 0; i < (nRows || 1); i++) {
            const src = data[row - 1 + i] || [];
            const line = [];
            for (let j = 0; j < (nCols || 1); j++) line.push(src[col - 1 + j] === undefined ? '' : src[col - 1 + j]);
            out.push(line);
          }
          return out;
        },
        setValues(vals) {
          for (let i = 0; i < vals.length; i++) {
            const r = row - 1 + i;
            while (data.length <= r) data.push([]);
            for (let j = 0; j < vals[i].length; j++) data[r][col - 1 + j] = String(vals[i][j]);
          }
          return this;
        },
        nRows, nCols,
      }),
    };
    return sheet;
  };
  const ss = {
    getSheetByName: (n) => (store[n] ? makeSheet(n) : null),
    insertSheet: (n) => { store[n] = []; return makeSheet(n); },
  };
  return {
    SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => {
          const v = cacheData.get(k);
          if (!v) return null;
          if (Date.now() > v.exp) { cacheData.delete(k); return null; }
          return v.val;
        },
        put: (k, val, secs) => cacheData.set(k, { val: String(val), exp: Date.now() + (secs || 600) * 1000 }),
        remove: (k) => cacheData.delete(k),
      }),
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (s) => ({ setMimeType() { return this; }, getContent: () => s }),
    },
    Utilities: {
      formatDate: (d, _tz, p) => hkFormat(d, p),
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      computeDigest: (_alg, str) => sha256Bytes(String(str)),
      getUuid: () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx'.replace(/x/g, () => ((Math.random() * 16) | 0).toString(16))),
    },
  };
}


// 同步 SHA-256（模擬 Utilities.computeDigest，回傳有號 byte 陣列）
function sha256Bytes(str) {
  const msg = new TextEncoder().encode(str);
  const K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  const H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const l = msg.length, n = ((l + 9 + 63) >> 6) << 6, b = new Uint8Array(n);
  b.set(msg); b[l] = 0x80;
  const dv = new DataView(b.buffer); dv.setUint32(n - 4, l * 8); dv.setUint32(n - 8, Math.floor(l / 0x20000000));
  const w = new Uint32Array(64), r = (x, k) => (x >>> k) | (x << (32 - k));
  for (let o = 0; o < n; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) { const s0 = r(w[i-15],7) ^ r(w[i-15],18) ^ (w[i-15] >>> 3), s1 = r(w[i-2],17) ^ r(w[i-2],19) ^ (w[i-2] >>> 10); w[i] = (w[i-16] + s0 + w[i-7] + s1) >>> 0; }
    let [a, bb, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (r(e,6) ^ r(e,11) ^ r(e,25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
      const t2 = ((r(a,2) ^ r(a,13) ^ r(a,22)) + ((a & bb) ^ (a & c) ^ (bb & c))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = bb; bb = a; a = (t1 + t2) >>> 0;
    }
    [a, bb, c, d, e, f, g, h].forEach((v, i) => { H[i] = (H[i] + v) >>> 0; });
  }
  const out = [];
  H.forEach((v) => { for (let k = 24; k >= 0; k -= 8) { const x = (v >>> k) & 0xff; out.push(x > 127 ? x - 256 : x); } });
  return out;
}

export function loadGas(code, store) {
  const env = createGasEnv(store);
  const names = Object.keys(env);
  const fn = new Function(...names, `${code}\n;return { doPost, setup };`);
  const api = fn(...names.map((n) => env[n]));
  return {
    setup: api.setup,
    call: (payload) => {
      const out = api.doPost({ postData: { contents: JSON.stringify(payload) } });
      return JSON.parse(out.getContent());
    },
  };
}
