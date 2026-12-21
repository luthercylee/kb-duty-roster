/**
 * 民安隊九龍B中隊 行動報更系統 — 後台 API (Google Apps Script)
 * CAS Kowloon Region B Company — Operational Duty Roster Backend
 *
 * 部署：Extensions > Apps Script，貼上此檔，執行 setup()，
 * 再 Deploy > New deployment > Web app
 *   Execute as: Me ; Who has access: Anyone
 */

var TZ = 'Asia/Hong_Kong';
var QUOTA_PLATOONS = ['KB1', 'KB2', 'KB3', 'KB4'];
var SESSION_SECONDS = 6 * 60 * 60; // 6 小時
var MAX_FAILS = 5;
var LOCK_SECONDS = 15 * 60;

var SHEETS = {
  Members: ['cas_no', 'name', 'rank', 'title', 'platoon', 'gender', 'pin', 'role', 'admin_password', 'active', 'qualifications'],
  Operations: ['id', 'title', 'type', 'date', 'date_end', 'muster_time', 'dismiss_time', 'assembly_point', 'location', 'map_url',
    'dress_code', 'equipment', 'meals', 'rest_area', 'transport', 'parking', 'manpower', 'manpower_total', 'recruit_officers', 'shifts', 'qualifications',
    'oic', 'contact', 'deadline', 'approval', 'status', 'remarks', 'created_by', 'created_at',
    'parking_location', 'overnight_allowed', 'overnight_location', 'overnight_from', 'overnight_to',
    'q_kb0_main', 'q_kb1_main', 'q_kb1_reserve', 'q_kb2_main', 'q_kb2_reserve', 'q_kb3_main', 'q_kb3_reserve', 'q_kb4_main', 'q_kb4_reserve', 'reserve_order', 'finalized_at', 'finalized_by',
    'op_start', 'deputy', 'third_ic', 'uniform', 'dress_extras', 'meal_mode', 'transport_mode', 'pickup_point', 'pickup_time', 'vehicles', 'stand_down',
    'home_team', 'kb_is_main', 'allow_early_leave', 'allow_late_arrival', 'allow_self_arrive', 'parking_provided',
    'vehicle_driver', 'vehicle_phone', 'vehicle_kind', 'vehicle_plate'],
  Registrations: ['id', 'op_id', 'cas_no', 'name', 'rank', 'title', 'platoon', 'shift', 'meal', 'meal_pref', 'parking',
    'vehicle_no', 'transport', 'remarks', 'status', 'attendance', 'check_in', 'check_out', 'admin_remarks',
    'created_at', 'updated_at', 'park_from', 'park_to', 'overnight',
    'vehicle_type', 'contact_phone', 'park_status', 'overnight_status',
    'early_leave', 'late_arrival', 'self_arrive'],
  Log: ['ts', 'cas_no', 'action', 'detail']
};

/* ---------- 初始化 Setup ---------- */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SHEETS).forEach(function (name) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    var headers = SHEETS[name];
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    sh.getRange(1, 1, 1000, headers.length).setNumberFormat('@');
    sh.setFrozenRows(1);
  });
  installTrigger_();
  return 'OK';
}

// 每 15 分鐘檢查截止行動並自動正式輸出 Time-driven trigger for auto-finalize
function installTrigger_() {
  if (typeof ScriptApp === 'undefined') return;
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'autoFinalize') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('autoFinalize').timeBased().everyMinutes(15).create();
}

function autoFinalize() { return finalizeDue_(); }

/* ---------- HTTP 入口 ---------- */
function doGet() {
  return json_({ ok: true, service: 'KB Duty Roster API' });
}

function doPost(e) {
  var req;
  try {
    req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: '無效請求 Invalid request' });
  }
  try {
    var data = handle_(req);
    return json_({ ok: true, data: data });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- 路由 Router ---------- */
function handle_(req) {
  var a = req.action;
  if (a === 'ping') return { now: now_() };
  if (a === 'login') return login_(req.login_id, req.password, false);
  if (a === 'adminLogin') return login_(req.login_id, req.password, true);

  var s = session_(req.token);
  if (a === 'logout') { CacheService.getScriptCache().remove('s_' + req.token); return true; }
  if (a === 'me') return s;
  if (a === 'setPin') return withLock_(function () { return setPin_(s, req.token, req); });
  if (s.must_set_pin) throw new Error('請先設定個人 PIN Please set your PIN');

  // 隊員 Member
  finalizeDue_();
  if (a === 'listOperations') return listOperationsForMember_(s);
  if (a === 'register') return withLock_(function () { return register_(s, req); });
  if (a === 'withdraw') return withLock_(function () { return withdraw_(s, req.reg_id); });
  if (a === 'myRegistrations') return myRegistrations_(s);

  // 後台 Back-end
  if (a.indexOf('admin.') === 0) {
    if (!s.admin) throw new Error('沒有後台權限 No admin access');
    if (a === 'admin.listOperations') return adminListOperations_();
    if (a === 'admin.listRegistrations') return adminListRegistrations_(req.op_id);
    if (a === 'admin.updateRegistration') return withLock_(function () { return adminUpdateRegistration_(s, req.reg_id, req.patch || {}); });
    if (a === 'admin.addRegistration') return withLock_(function () { return adminAddRegistration_(s, req); });
    if (a === 'admin.reportData') return adminReportData_(req.from, req.to);
    if (a === 'admin.listMembers') return adminListMembers_();
    if (s.role !== 'admin') throw new Error('只限中隊管理員 Admin only');
    if (a === 'admin.saveOperation') return withLock_(function () { return adminSaveOperation_(s, req.op || {}); });
    if (a === 'admin.setOperationStatus') return withLock_(function () { return adminSetOperationStatus_(s, req.op_id, req.status); });
    if (a === 'admin.finalizeOperation') return withLock_(function () { return finalize_(findOp_(req.op_id), s.cas_no); });
    if (a === 'admin.deleteOperation') return withLock_(function () { return adminDeleteOperation_(s, req.op_id, req.confirm); });
    if (a === 'admin.deleteRegistration') return withLock_(function () { return adminDeleteRegistration_(s, req.reg_id, req.confirm); });
    if (a === 'admin.resetPin') return withLock_(function () { return adminResetPin_(s, req); });
    if (a === 'admin.importMembers') return withLock_(function () { return adminImportMembers_(s, req.members || []); });
  }
  throw new Error('未知操作 Unknown action: ' + a);
}

/* ---------- 工具 Helpers ---------- */
function now_() { return Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd'T'HH:mm"); }
function today_() { return now_().slice(0, 10); }
function uuid_() { return Utilities.getUuid(); }
function str_(v) {
  if (v === null || v === undefined) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, TZ, "yyyy-MM-dd'T'HH:mm");
  return String(v).trim();
}
function casNo_(v) { return str_(v).replace(/\.0+$/, '').replace(/\D/g, ''); }
function pin_(v) { var d = str_(v).replace(/\.0+$/, '').replace(/\D/g, ''); return d ? ('0' + d).slice(-2) : ''; }

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function sheet_(name) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sh) throw new Error('找不到工作表 Missing sheet: ' + name + '（請先執行 setup）');
  return sh;
}

function readTable_(name) {
  var values = sheet_(name).getDataRange().getValues();
  if (values.length < 2) return [];
  var headers = values[0].map(str_);
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    var empty = true;
    var o = { _row: i + 1 };
    for (var j = 0; j < headers.length; j++) {
      if (!headers[j]) continue;
      var v = str_(row[j]);
      if (v !== '') empty = false;
      o[headers[j]] = v;
    }
    if (!empty) rows.push(o);
  }
  return rows;
}

function rowValues_(name, obj) {
  return SHEETS[name].map(function (h) { return obj[h] === undefined || obj[h] === null ? '' : String(obj[h]); });
}

function append_(name, obj) {
  var sh = sheet_(name);
  var vals = rowValues_(name, obj);
  var r = sh.getLastRow() + 1;
  sh.getRange(r, 1, 1, vals.length).setNumberFormat('@');
  sh.getRange(r, 1, 1, vals.length).setValues([vals]);
}

function update_(name, row, obj) {
  var vals = rowValues_(name, obj);
  sheet_(name).getRange(row, 1, 1, vals.length).setValues([vals]);
}

function log_(cas, action, detail) {
  try { append_('Log', { ts: now_(), cas_no: cas, action: action, detail: detail || '' }); } catch (e) { }
}

function pick_(o, keys) {
  var r = {};
  keys.forEach(function (k) { r[k] = o[k] === undefined ? '' : o[k]; });
  return r;
}

var MEMBER_PUBLIC = ['cas_no', 'name', 'rank', 'title', 'platoon', 'gender', 'role', 'active', 'qualifications'];
var OP_FIELDS = SHEETS.Operations;
var REG_FIELDS = SHEETS.Registrations;

/* ---------- 登入 Auth ---------- */
function titleKey_(v) { return str_(v).toUpperCase().replace(/\s+/g, ''); }
/** 由職位推斷分隊：OC/DC → KB0；PC-1、SL-11、M01-21 → KB1/KB2… */
function platoonOf_(title) {
  var t = titleKey_(title);
  if (/^(OC|DC\d*)(\/|$)/.test(t)) return 'KB0';
  var m = /-(\d)/.exec(t);
  return m && +m[1] >= 1 && +m[1] <= 4 ? 'KB' + m[1] : '';
}

function canManage_(m) {
  var r = str_(m.role).toLowerCase();
  return r === 'admin' || r === 'pc' || r === 'ssl';
}
function isCommander_(m) {
  return str_(m.role).toLowerCase() === 'admin';
}

function login_(idRaw, secret, adminMode) {
  var raw = str_(idRaw);
  secret = str_(secret);
  // 隊員編號必須係純數字（避免 Title 如 DC1 被当成 CAS 1）
  if (!/^\d+(\.0+)?$/.test(raw)) throw new Error('請輸入隊員編號 Please enter CAS No.');
  var cas = casNo_(raw);
  if (!cas || !secret) throw new Error('請輸入隊員編號及密碼 Please enter CAS No. and password');
  var cache = CacheService.getScriptCache();
  var failKey = 'f_' + (adminMode ? 'a' : 'm') + cas;
  var fails = Number(cache.get(failKey) || 0);
  if (fails >= MAX_FAILS) throw new Error('登入失敗次數過多，請 15 分鐘後再試 Too many attempts');

  var found = readTable_('Members').filter(function (x) {
    return casNo_(x.cas_no) === cas && String(x.active).toUpperCase() !== 'N';
  });
  var m = found[0];
  var ok = false, mustSet = false;
  if (m) {
    if (adminMode && !canManage_(m)) {
      ok = false;
    } else if (pinSet_(m)) {
      ok = /^\d{6}$/.test(secret) && checkPin_(m, secret); // 已自設秘碼：只接受 6 位數字
    } else {
      // 首次登入／重設後：密碼為 Title（例如 SSL-1、PC-1）
      ok = titleKey_(secret) !== '' && titleKey_(secret) === titleKey_(m.title);
      mustSet = ok;
    }
  }
  if (!ok) {
    cache.put(failKey, String(fails + 1), LOCK_SECONDS);
    log_(cas, adminMode ? 'adminLoginFail' : 'loginFail', cas);
    throw new Error(adminMode
      ? '隊員編號或密碼錯誤，或沒有管理登入權限'
      : '隊員編號或密碼錯誤（首次登入用職位 Title，之後用 6 位秘碼）');
  }
  // 登入成功後清走任何明文後台密碼欄（LG-08）
  if (str_(m.admin_password)) {
    m.admin_password = '';
    update_('Members', m._row, m);
  }
  cache.remove(failKey);
  var token = uuid_();
  var user = pick_(m, MEMBER_PUBLIC);
  user.cas_no = cas;
  user.admin = !!adminMode;
  user.must_set_pin = mustSet;
  cache.put('s_' + token, JSON.stringify(user), SESSION_SECONDS);
  log_(cas, adminMode ? 'adminLogin' : 'login', '');
  return { token: token, user: user };
}

/* ---------- 自設秘碼 Personal PIN ---------- */
function pinSet_(m) { return /^h:/.test(str_(m.pin)); }
function hashPin_(cas, salt, pin) {
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + cas + ':' + pin, Utilities.Charset.UTF_8);
  return raw.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}
function checkPin_(m, pin) {
  var p = str_(m.pin).split(':');
  return p.length === 3 && hashPin_(casNo_(m.cas_no), p[1], str_(pin)) === p[2];
}
function makePin_(cas, pin) {
  var salt = uuid_().replace(/-/g, '').slice(0, 16);
  return 'h:' + salt + ':' + hashPin_(cas, salt, pin);
}
function weakPin_(pin, cas) {
  if (/^(\d)\1+$/.test(pin)) return '不可全部相同數字';
  if ('01234567890'.indexOf(pin) >= 0 || '09876543210'.indexOf(pin) >= 0) return '不可為連續數字';
  if (cas.indexOf(pin) >= 0) return '不可使用隊員編號或其中部分';
  return '';
}
function setPin_(s, token, req) {
  var pin = str_(req.pin);
  if (!/^\d{6}$/.test(pin)) throw new Error('秘碼須為剛好 6 位數字 PIN must be exactly 6 digits');
  var weak = weakPin_(pin, s.cas_no);
  if (weak) throw new Error('秘碼太簡單：' + weak);
  var m = readTable_('Members').filter(function (x) { return casNo_(x.cas_no) === s.cas_no; })[0];
  if (!m) throw new Error('名單內沒有此隊員編號');
  if (!s.must_set_pin && !checkPin_(m, req.old_pin)) throw new Error('現有秘碼不正確 Current PIN incorrect');
  m.pin = makePin_(s.cas_no, pin);
  m.admin_password = ''; // LG-08：唔存明文
  update_('Members', m._row, m);
  s.must_set_pin = false;
  CacheService.getScriptCache().put('s_' + token, JSON.stringify(s), SESSION_SECONDS);
  log_(s.cas_no, 'setPin', '');
  return true;
}
/** 重設秘碼：只限中隊指揮官；可一人或批量（cas_no / cas_nos），包括自己 */
function adminResetPin_(s, req) {
  if (!isCommander_(s)) throw new Error('只限中隊指揮官重設密碼 Commander only');
  var list = [];
  if (req.cas_nos && req.cas_nos.length) {
    for (var i = 0; i < req.cas_nos.length; i++) {
      var c = casNo_(req.cas_nos[i]);
      if (c) list.push(c);
    }
  } else if (req.cas_no) {
    list = [casNo_(req.cas_no)];
  }
  if (!list.length) throw new Error('請選擇要重設的人員');
  var members = readTable_('Members');
  var n = 0;
  var missing = [];
  list.forEach(function (cas) {
    var m = members.filter(function (x) { return casNo_(x.cas_no) === cas; })[0];
    if (!m) { missing.push(cas); return; }
    m.pin = '';
    m.admin_password = '';
    update_('Members', m._row, m);
    n++;
    log_(s.cas_no, 'resetPin', cas);
  });
  if (!n && missing.length) throw new Error('名單內沒有此隊員編號');
  return { reset: n, missing: missing };
}

function session_(token) {
  if (!token) throw new Error('請先登入 Please login');
  var raw = CacheService.getScriptCache().get('s_' + token);
  if (!raw) throw new Error('登入已過期，請重新登入 Session expired');
  return JSON.parse(raw);
}

/* ---------- 行動 Operations ---------- */
function emptyCounts_() { return { confirmed: 0, pending: 0, waitlist: 0, total: 0, by_platoon: {} }; }

function counts_(regs) {
  var c = {};
  regs.forEach(function (r) {
    var k = r.op_id;
    c[k] = c[k] || emptyCounts_();
    if (r.status === 'confirmed' || r.status === 'pending' || r.status === 'waitlist') {
      c[k][r.status]++;
      c[k].total++;
      var p = c[k].by_platoon[r.platoon] = c[k].by_platoon[r.platoon] || { main: 0, reserve: 0 };
      if (r.status === 'waitlist') p.reserve++; else p.main++;
    }
  });
  return c;
}

function opOut_(o, c) {
  var r = pick_(o, OP_FIELDS);
  r.counts = c[o.id] || emptyCounts_();
  return r;
}

/* ---------- 分隊名額 Platoon Quota（正選 Main / 後備 Reserve） ---------- */
function quotaOf_(op, platoon) {
  var k = 'q_' + String(platoon || '').toLowerCase();
  return { main: Number(op[k + '_main'] || 0), reserve: Number(op[k + '_reserve'] || 0) };
}

function hasQuota_(op) {
  return QUOTA_PLATOONS.some(function (p) { var q = quotaOf_(op, p); return q.main > 0 || q.reserve > 0; });
}

// 回傳某分隊已用名額 Used slots of a platoon in an op
function platoonUsed_(op, regs, platoon) {
  var rs = regs.filter(function (r) { return r.op_id === op.id && r.platoon === platoon; });
  return {
    main: rs.filter(function (r) { return r.status === 'confirmed' || r.status === 'pending'; }).length,
    reserve: rs.filter(function (r) { return r.status === 'waitlist'; }).length
  };
}

function listOperationsForMember_(s) {
  var today = today_();
  var ops = readTable_('Operations').filter(function (o) {
    return (o.status === 'open' || o.status === 'closed') && o.date >= today;
  });
  var regs = readTable_('Registrations');
  var c = counts_(regs);
  var mine = {};
  regs.forEach(function (r) {
    if (r.cas_no === s.cas_no && r.status !== 'withdrawn') mine[r.op_id] = pick_(r, REG_FIELDS);
  });
  var now = now_();
  return ops.sort(function (a, b) { return (a.date + a.muster_time).localeCompare(b.date + b.muster_time); })
    .map(function (o) {
      var x = opOut_(o, c);
      x.my = mine[o.id] || null;
      x.can_register = o.status === 'open' && (!o.deadline || now <= o.deadline);
      if (hasQuota_(o) && QUOTA_PLATOONS.indexOf(s.platoon) >= 0) {
        var q = quotaOf_(o, s.platoon), u = platoonUsed_(o, regs, s.platoon);
        x.my_quota = { platoon: s.platoon, main: q.main, reserve: q.reserve, main_used: u.main, reserve_used: u.reserve };
        if (!x.my && (!q.main && !q.reserve || (u.main >= q.main && u.reserve >= q.reserve))) x.can_register = false;
      }
      return x;
    });
}

function findOp_(id) {
  var o = readTable_('Operations').filter(function (x) { return x.id === id; })[0];
  if (!o) throw new Error('找不到行動 Operation not found');
  return o;
}

function decideStatus_(op, regs, platoon) {
  var mainStatus = op.approval === 'manual' ? 'pending' : 'confirmed';
  if (hasQuota_(op) && QUOTA_PLATOONS.indexOf(platoon) >= 0) {
    var q = quotaOf_(op, platoon), u = platoonUsed_(op, regs, platoon);
    if (!q.main && !q.reserve) throw new Error('此行動未有分配名額予 ' + platoon + ' No quota for your platoon');
    if (u.main < q.main) return mainStatus;
    if (u.reserve < q.reserve) return 'waitlist';
    throw new Error(platoon + ' 正選及後備名額已滿 Platoon quota full');
  }
  if (hasQuota_(op)) return mainStatus; // KB0 指揮層不受分隊名額限制 Command element not limited
  if (op.approval === 'manual') return 'pending';
  var cap = Number(op.manpower || 0);
  if (!cap) return 'confirmed';
  var used = regs.filter(function (r) { return r.op_id === op.id && (r.status === 'confirmed' || r.status === 'pending'); }).length;
  return used < cap ? 'confirmed' : 'waitlist';
}

function register_(s, req) {
  var op = findOp_(req.op_id);
  if (op.status !== 'open') throw new Error('此行動已停止報名 Registration closed');
  if (op.deadline && now_() > op.deadline) throw new Error('已過報名截止時間 Deadline passed');
  var regs = readTable_('Registrations');
  var existing = regs.filter(function (r) { return r.op_id === op.id && r.cas_no === s.cas_no && r.status !== 'withdrawn'; })[0];
  if (existing) throw new Error('你已報名此行動 Already registered');
  var shifts = op.shifts ? op.shifts.split(/[,，\n]/).map(function (x) { return x.trim(); }).filter(String) : [];
  var shift = str_(req.shift);
  if (shifts.length && shifts.indexOf(shift) < 0) throw new Error('請選擇更次 Please select a shift');
  if (req.parking && op.parking_provided === 'N') throw new Error('此行動不設泊車申請 Parking not available');
  if (req.parking && !str_(req.vehicle_no)) throw new Error('請填寫車牌號碼 Vehicle No.');
  if (req.parking && !/^[2-9]\d{7}$/.test(str_(req.contact_phone).replace(/\s/g, ''))) throw new Error('泊車申請須填寫 8 位聯絡電話 Contact Phone');
  if (req.overnight && op.overnight_allowed !== 'Y') throw new Error('此行動不設夜間逗留 Overnight stay not available');
  var reg = {
    id: uuid_().slice(0, 8).toUpperCase(),
    op_id: op.id, cas_no: s.cas_no, name: s.name, rank: s.rank, title: s.title, platoon: s.platoon,
    shift: shift,
    meal: req.meal ? 'Y' : 'N', meal_pref: str_(req.meal_pref),
    parking: req.parking ? 'Y' : 'N', vehicle_no: str_(req.vehicle_no).toUpperCase(),
    transport: str_(req.transport), remarks: str_(req.remarks).slice(0, 300),
    status: decideStatus_(op, regs, s.platoon), attendance: '', check_in: '', check_out: '', admin_remarks: '',
    created_at: now_(), updated_at: now_(),
    park_from: req.parking ? (str_(req.park_from) || op.muster_time) : '',
    park_to: req.parking ? (str_(req.park_to) || op.dismiss_time) : '',
    overnight: req.overnight ? 'Y' : 'N',
    vehicle_type: req.parking ? (str_(req.vehicle_type) || '私家車') : '',
    contact_phone: req.parking ? str_(req.contact_phone).replace(/\s/g, '') : '',
    park_status: '', overnight_status: '',
    early_leave: req.early_leave ? 'Y' : 'N',
    late_arrival: req.late_arrival ? 'Y' : 'N',
    self_arrive: req.self_arrive ? 'Y' : 'N'
  };
  append_('Registrations', reg);
  log_(s.cas_no, 'register', op.id + ' ' + reg.id + ' ' + reg.status);
  return reg;
}

function promoteWaitlist_(op) {
  if (hasQuota_(op)) return promotePlatoonReserve_(op);
  if (op.approval === 'manual') return;
  var cap = Number(op.manpower || 0);
  if (!cap) return;
  var regs = readTable_('Registrations').filter(function (r) { return r.op_id === op.id; });
  var used = regs.filter(function (r) { return r.status === 'confirmed' || r.status === 'pending'; }).length;
  var wl = regs.filter(function (r) { return r.status === 'waitlist'; })
    .sort(function (a, b) { return a.created_at.localeCompare(b.created_at); });
  while (used < cap && wl.length) {
    var r = wl.shift();
    r.status = 'confirmed'; r.updated_at = now_();
    update_('Registrations', r._row, r);
    log_('system', 'promote', op.id + ' ' + r.id);
    used++;
  }
}

// 分隊模式：同分隊正選有空缺時，按報名先後由後備補上 Promote reserve within the same platoon
function promotePlatoonReserve_(op) {
  var regs = readTable_('Registrations').filter(function (r) { return r.op_id === op.id; });
  var to = op.approval === 'manual' ? 'pending' : 'confirmed';
  QUOTA_PLATOONS.forEach(function (p) {
    var q = quotaOf_(op, p), u = platoonUsed_(op, regs, p);
    var wl = regs.filter(function (r) { return r.platoon === p && r.status === 'waitlist'; })
      .sort(function (a, b) { return a.created_at.localeCompare(b.created_at); });
    while (u.main < q.main && wl.length) {
      var r = wl.shift();
      r.status = to; r.updated_at = now_();
      update_('Registrations', r._row, r);
      log_('system', 'promote', op.id + ' ' + r.id + ' ' + p);
      u.main++;
    }
  });
}

/* ---------- 正式輸出人手 Finalize Manpower ---------- */
// 後備次序 Reserve priority, e.g. "KB1>KB2>KB3>KB4"
function reserveOrder_(op) {
  var list = str_(op.reserve_order).toUpperCase().split(/[>,，\s]+/).filter(function (p) { return QUOTA_PLATOONS.indexOf(p) >= 0; });
  QUOTA_PLATOONS.forEach(function (p) { if (list.indexOf(p) < 0) list.push(p); });
  return list.filter(function (p, i) { return list.indexOf(p) === i; });
}

// 截止後自動正式輸出 Auto-finalize ops past deadline
function finalizeDue_() {
  var now = now_();
  var due = readTable_('Operations').filter(function (o) {
    return o.status === 'open' && o.deadline && now > o.deadline && !o.finalized_at;
  });
  if (!due.length) return 0;
  withLock_(function () {
    due.forEach(function (o) {
      var cur = findOp_(o.id);
      if (!cur.finalized_at) finalize_(cur, 'system');
    });
  });
  return due.length;
}

/**
 * 正式輸出：
 * 1. 同分隊後備先補同分隊正選空位；
 * 2. 仍有空位時，按後備次序（例：KB1>KB2>KB3>KB4）由其他分隊後備補上；
 * 3. 停止報名，記錄輸出時間，名單即為最終 Nominal Roll。
 */
function finalize_(op, by) {
  if (op.status === 'cancelled') throw new Error('行動已取消 Operation cancelled');
  var filled = [];
  if (hasQuota_(op)) {
    promotePlatoonReserve_(op);
    var regs = readTable_('Registrations').filter(function (r) { return r.op_id === op.id; });
    var vacancies = [];
    QUOTA_PLATOONS.forEach(function (p) {
      var gap = quotaOf_(op, p).main - platoonUsed_(op, regs, p).main;
      for (var i = 0; i < gap; i++) vacancies.push(p);
    });
    var order = reserveOrder_(op);
    var pool = regs.filter(function (r) { return r.status === 'waitlist'; }).sort(function (a, b) {
      var pa = order.indexOf(a.platoon), pb = order.indexOf(b.platoon);
      if (pa < 0) pa = 99; if (pb < 0) pb = 99;
      return pa - pb || a.created_at.localeCompare(b.created_at);
    });
    vacancies.forEach(function (gapPlatoon) {
      var r = pool.shift();
      if (!r) return;
      r.status = 'confirmed'; r.updated_at = now_();
      r.admin_remarks = (r.admin_remarks ? r.admin_remarks + '；' : '') + '後備補上 ' + gapPlatoon + ' 空缺 Filled ' + gapPlatoon + ' vacancy';
      update_('Registrations', r._row, r);
      filled.push({ reg_id: r.id, cas_no: r.cas_no, name: r.name, from: r.platoon, to: gapPlatoon });
      log_(by, 'finalizeFill', op.id + ' ' + r.id + ' ' + r.platoon + '->' + gapPlatoon);
    });
  } else {
    promoteWaitlist_(op);
  }
  op.status = 'closed'; op.finalized_at = now_(); op.finalized_by = by;
  update_('Operations', op._row, op);
  log_(by, 'finalize', op.id + ' 補位 ' + filled.length);
  var c = counts_(readTable_('Registrations').filter(function (r) { return r.op_id === op.id; }))[op.id] || emptyCounts_();
  return { op_id: op.id, finalized_at: op.finalized_at, filled: filled, confirmed: c.confirmed, pending: c.pending, reserve_left: c.waitlist, manpower: Number(op.manpower || 0) };
}

function withdraw_(s, regId) {
  var r = readTable_('Registrations').filter(function (x) { return x.id === regId && x.cas_no === s.cas_no; })[0];
  if (!r) throw new Error('找不到報名紀錄 Registration not found');
  var op = findOp_(r.op_id);
  if (op.deadline && now_() > op.deadline) throw new Error('已過截止時間，請聯絡 PC 退出 Contact your PC');
  r.status = 'withdrawn'; r.updated_at = now_();
  update_('Registrations', r._row, r);
  log_(s.cas_no, 'withdraw', r.op_id + ' ' + r.id);
  promoteWaitlist_(op);
  return true;
}

function myRegistrations_(s) {
  var ops = {};
  readTable_('Operations').forEach(function (o) { ops[o.id] = o; });
  return readTable_('Registrations').filter(function (r) { return r.cas_no === s.cas_no; })
    .map(function (r) {
      var x = pick_(r, REG_FIELDS);
      var o = ops[r.op_id] || {};
      x.op = pick_(o, ['id', 'title', 'type', 'date', 'muster_time', 'dismiss_time', 'assembly_point', 'location', 'deadline', 'status']);
      return x;
    })
    .sort(function (a, b) { return (b.op.date || '').localeCompare(a.op.date || ''); });
}

/* ---------- 後台 Admin ---------- */
function adminListOperations_() {
  var c = counts_(readTable_('Registrations'));
  return readTable_('Operations').map(function (o) { return opOut_(o, c); })
    .sort(function (a, b) { return (b.date + b.muster_time).localeCompare(a.date + a.muster_time); });
}

function adminSaveOperation_(s, op) {
  if (!str_(op.title) || !str_(op.date)) throw new Error('請填寫行動名稱及日期');
  if (!str_(op.deadline)) throw new Error('請填寫截止報名時間 Deadline is required');
  if (!str_(op.date_end)) op.date_end = op.date;
  var rows = readTable_('Operations');
  var cur = op.id ? rows.filter(function (x) { return x.id === op.id; })[0] : null;
  var rec = {};
  OP_FIELDS.forEach(function (k) { rec[k] = str_(op[k]); });
  OP_FIELDS.filter(function (k) { return k.indexOf('q_') === 0; }).forEach(function (k) {
    var n = Math.floor(Number(rec[k] || 0));
    if (!(n >= 0)) throw new Error('名額必須為 0 或正整數 Quota must be a whole number');
    // KB0 預設保留 0；其他名額 0 存空字串
    if (k === 'q_kb0_main') rec[k] = String(n);
    else rec[k] = n ? String(n) : '';
  });
  rec.reserve_order = reserveOrder_(rec).join('>');
  if (hasQuota_(rec) || Number(rec.q_kb0_main || 0) > 0) {
    var total = 0;
    QUOTA_PLATOONS.forEach(function (p) { total += quotaOf_(rec, p).main; });
    var kb0 = Math.floor(Number(rec.q_kb0_main || 0));
    if (kb0) total += kb0;
    var need = Math.floor(Number(rec.manpower || 0));
    if (!need) throw new Error('設定分隊名額時，請先填寫招募實力 Manpower is required');
    if (total !== need) throw new Error('各分隊正選總和（' + total + '）必須等於招募實力（' + need + '）Main quota total must equal manpower');
  }
  if (cur) {
    rec.id = cur.id; rec.created_by = cur.created_by; rec.created_at = cur.created_at;
    rec.finalized_at = cur.finalized_at; rec.finalized_by = cur.finalized_by;
    if (rec.status === 'open' && cur.finalized_at) { rec.finalized_at = ''; rec.finalized_by = ''; } // 重新開放 Re-open
    rec.status = rec.status || cur.status;
    update_('Operations', cur._row, rec);
    log_(s.cas_no, 'updateOperation', rec.id);
    promoteWaitlist_(rec); // 名額增加時自動由後備補上
  } else {
    rec.id = 'OP' + Utilities.formatDate(new Date(), TZ, 'yyMMdd') + '-' + uuid_().slice(0, 4).toUpperCase();
    rec.status = rec.status || 'open';
    rec.approval = rec.approval || 'auto';
    rec.finalized_at = ''; rec.finalized_by = '';
    rec.created_by = s.cas_no; rec.created_at = now_();
    append_('Operations', rec);
    log_(s.cas_no, 'createOperation', rec.id);
  }
  return rec;
}

function adminSetOperationStatus_(s, id, status) {
  if (['open', 'closed', 'cancelled', 'completed'].indexOf(status) < 0) throw new Error('無效狀態');
  var o = findOp_(id);
  o.status = status;
  update_('Operations', o._row, o);
  log_(s.cas_no, 'opStatus', id + ' ' + status);
  return true;
}

/* ---------- 刪除 Delete（須輸入 Delete 確認，不設備份，資料摘要寫入 Log） ---------- */
function requireDeleteConfirm_(c) {
  if (c !== 'Delete') throw new Error('請輸入 Delete 以確認刪除 Type "Delete" to confirm');
}

function deleteRows_(name, rows) {
  var sh = sheet_(name);
  rows.slice().sort(function (a, b) { return b - a; }).forEach(function (r) { sh.deleteRow(r); });
}

function adminDeleteOperation_(s, id, confirm) {
  requireDeleteConfirm_(confirm);
  var o = findOp_(id);
  var regs = readTable_('Registrations').filter(function (r) { return r.op_id === id; });
  deleteRows_('Registrations', regs.map(function (r) { return r._row; }));
  deleteRows_('Operations', [o._row]);
  log_(s.cas_no, 'deleteOperation', id + ' ' + o.date + ' ' + o.title + '（連 ' + regs.length + ' 個報名 registrations）');
  return { deleted: id, registrations: regs.length };
}

function adminDeleteRegistration_(s, regId, confirm) {
  requireDeleteConfirm_(confirm);
  var r = readTable_('Registrations').filter(function (x) { return x.id === regId; })[0];
  if (!r) throw new Error('找不到報名紀錄 Registration not found');
  deleteRows_('Registrations', [r._row]);
  log_(s.cas_no, 'deleteRegistration', regId + ' ' + r.op_id + ' ' + r.cas_no + ' ' + r.name + ' ' + r.status);
  var op = findOpSafe_(r.op_id);
  if (op && (r.status === 'confirmed')) promoteWaitlist_(op);
  return { deleted: regId };
}

function findOpSafe_(id) {
  try { return findOp_(id); } catch (e) { return null; }
}

function adminListRegistrations_(opId) {
  return readTable_('Registrations').filter(function (r) { return r.op_id === opId; })
    .map(function (r) { return pick_(r, REG_FIELDS); })
    .sort(function (a, b) { return a.created_at.localeCompare(b.created_at); });
}

function adminUpdateRegistration_(s, regId, patch) {
  var r = readTable_('Registrations').filter(function (x) { return x.id === regId; })[0];
  if (!r) throw new Error('找不到報名紀錄');
  var allowed = ['status', 'attendance', 'check_in', 'check_out', 'admin_remarks', 'shift', 'meal', 'meal_pref', 'parking', 'vehicle_no', 'transport', 'park_from', 'park_to', 'overnight', 'vehicle_type', 'contact_phone', 'park_status', 'overnight_status'];
  allowed.forEach(function (k) { if (patch[k] !== undefined) r[k] = str_(patch[k]); });
  r.updated_at = now_();
  update_('Registrations', r._row, r);
  log_(s.cas_no, 'updateReg', regId + ' ' + JSON.stringify(patch));
  if (patch.status === 'withdrawn' || patch.status === 'rejected') promoteWaitlist_(findOp_(r.op_id));
  return pick_(r, REG_FIELDS);
}

function adminAddRegistration_(s, req) {
  var op = findOp_(req.op_id);
  var cas = casNo_(req.cas_no);
  var m = readTable_('Members').filter(function (x) { return casNo_(x.cas_no) === cas; })[0];
  if (!m) throw new Error('名單內沒有此 CAS No.');
  var regs = readTable_('Registrations');
  if (regs.some(function (r) { return r.op_id === op.id && r.cas_no === cas && r.status !== 'withdrawn'; })) throw new Error('此隊員已報名');
  var reg = {
    id: uuid_().slice(0, 8).toUpperCase(), op_id: op.id, cas_no: cas, name: m.name, rank: m.rank, title: m.title,
    platoon: m.platoon, shift: str_(req.shift), meal: req.meal ? 'Y' : 'N', meal_pref: str_(req.meal_pref),
    parking: req.parking ? 'Y' : 'N', vehicle_no: str_(req.vehicle_no).toUpperCase(), transport: str_(req.transport),
    remarks: '', status: str_(req.status) || 'confirmed', attendance: '', check_in: '', check_out: '',
    admin_remarks: '由後台加入 Added by ' + s.cas_no, created_at: now_(), updated_at: now_(),
    park_from: req.parking ? (str_(req.park_from) || op.muster_time) : '', park_to: req.parking ? (str_(req.park_to) || op.dismiss_time) : '',
    overnight: req.overnight ? 'Y' : 'N',
    vehicle_type: req.parking ? (str_(req.vehicle_type) || '私家車') : '',
    contact_phone: req.parking ? str_(req.contact_phone).replace(/\s/g, '') : '',
    park_status: '', overnight_status: ''
  };
  append_('Registrations', reg);
  log_(s.cas_no, 'addReg', op.id + ' ' + cas);
  return reg;
}

function adminReportData_(from, to) {
  from = str_(from) || '0000-00-00'; to = str_(to) || '9999-12-31';
  var ops = readTable_('Operations').filter(function (o) { return o.date >= from && o.date <= to; });
  var ids = {};
  ops.forEach(function (o) { ids[o.id] = true; });
  var regs = readTable_('Registrations').filter(function (r) { return ids[r.op_id]; }).map(function (r) { return pick_(r, REG_FIELDS); });
  return { operations: ops.map(function (o) { return pick_(o, OP_FIELDS); }), registrations: regs, members: adminListMembers_() };
}

function adminListMembers_() {
  return readTable_('Members').map(function (m) {
    var x = pick_(m, MEMBER_PUBLIC);
    x.cas_no = casNo_(m.cas_no);
    x.pin_set = pinSet_(m);
    return x;
  });
}

function adminImportMembers_(s, list) {
  var rows = readTable_('Members');
  var byCas = {};
  rows.forEach(function (r) { byCas[casNo_(r.cas_no)] = r; });
  var added = 0, updated = 0;
  list.forEach(function (m) {
    var cas = casNo_(m.cas_no);
    if (!cas) return;
    var cur = byCas[cas];
    var rec = {
      cas_no: cas,
      name: str_(m.name) || (cur && cur.name) || '',
      rank: str_(m.rank) || (cur && cur.rank) || '',
      title: str_(m.title) || (cur && cur.title) || '',
      platoon: str_(m.platoon) || platoonOf_(m.title) || (cur && cur.platoon) || '',
      gender: str_(m.gender) || (cur && cur.gender) || '',
      pin: (cur && cur.pin) || '', // 已停用：密碼改為 CAS No.
      role: (cur && cur.role) || 'member',
      admin_password: '', // LG-08：唔再存明文後台密碼
      active: str_(m.active) || (cur && cur.active) || 'Y',
      qualifications: str_(m.qualifications) || (cur && cur.qualifications) || ''
    };
    if (cur) { update_('Members', cur._row, rec); updated++; } else { append_('Members', rec); added++; }
  });
  // 職位調動：同一職位只可屬一人；舊人職位清空 Title moved
  var latest = {};
  list.forEach(function (m) { var c = casNo_(m.cas_no); if (c && str_(m.title)) latest[titleKey_(m.title)] = c; });
  var cleared = 0;
  readTable_('Members').forEach(function (r) {
    var k = titleKey_(r.title), c = latest[k];
    if (k && c && c !== casNo_(r.cas_no)) { r.title = ''; update_('Members', r._row, r); cleared++; }
  });
  if (cleared) log_(s.cas_no, 'importMembers', 'cleared moved titles ' + cleared);
  log_(s.cas_no, 'importMembers', 'added ' + added + ', updated ' + updated);
  return { added: added, updated: updated, cleared: cleared };
}
