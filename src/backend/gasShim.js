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
      setFrozenRows: () => {},
      deleteRow: (r) => { data.splice(r - 1, 1); },
      getRange: (row, col, nRows, nCols) => ({
        setNumberFormat() { return this; },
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
      getUuid: () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx'.replace(/x/g, () => ((Math.random() * 16) | 0).toString(16))),
    },
  };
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
