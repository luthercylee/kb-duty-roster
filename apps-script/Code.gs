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
    'vehicle_driver', 'vehicle_phone', 'vehicle_kind', 'vehicle_plate',
    'oic_cas', 'deputy_cas', 'third_ic_cas', 'roster_stage', 'draft_at', 'draft_by', 'confirmed_at', 'confirmed_by',
    'notice_recruit_at', 'notice_confirm_at', 'notice_reminder_at', 'reports_at',
    'title_en', 'location_en', 'early_leave_time'],
  Registrations: ['id', 'op_id', 'cas_no', 'name', 'rank', 'title', 'platoon', 'shift', 'meal', 'meal_pref', 'parking',
    'vehicle_no', 'transport', 'remarks', 'status', 'attendance', 'check_in', 'check_out', 'admin_remarks',
    'created_at', 'updated_at', 'park_from', 'park_to', 'overnight',
    'vehicle_type', 'contact_phone', 'park_status', 'overnight_status',
    'early_leave', 'late_arrival', 'self_arrive',
    'reg_tier', 'draft_status', 'not_recommended', 'not_recommended_by', 'notice', 'early_leave_time', 'late_arrival_time'],
  Log: ['ts', 'cas_no', 'action', 'detail'],
  Notices: ['id', 'op_id', 'kind', 'title', 'body', 'payload', 'generated_at', 'generated_by', 'updated_at']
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

// 每 15 分鐘檢查截止行動並自動生成名單草稿 Time-driven trigger for auto-draft
function installTrigger_() {
  if (typeof ScriptApp === 'undefined') return;
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'autoFinalize') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('autoFinalize').timeBased().everyMinutes(15).create();
}

function autoFinalize() {
  var n = finalizeDue_();
  generateRemindersDue_();
  return n;
}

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
    // 第 7 期：請求處理完成後先檢查 48 小時提醒，避免同一請求內取消行動前先生成提醒
    try { generateRemindersDue_(); } catch (e2) { }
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

  // 截止自動生成草稿 Auto-generate draft when past deadline
  finalizeDue_();

  // 隊員 Member（含使用報名登入之長官）
  if (a === 'listOperations') return listOperationsForMember_(s);
  if (a === 'register') return withLock_(function () { return register_(s, req); });
  if (a === 'updateRegistration') return withLock_(function () { return memberUpdateRegistration_(s, req.reg_id, req.patch || {}); });
  if (a === 'cancelRegistration') return withLock_(function () { return memberCancelRegistration_(s, req.reg_id); });
  if (a === 'withdraw') return withLock_(function () { return withdraw_(s, req.reg_id); });
  if (a === 'myRegistrations') return myRegistrations_(s);

  // 後台 Back-end（管理登入：admin / pc / ssl / 行動指揮官 OIC, 2nd-IC, 3rd-IC）
  if (a.indexOf('admin.') === 0) {
    if (!s.admin) throw new Error('沒有後台權限 No admin access');
    if (a === 'admin.listOperations') return adminListOperations_(s);
    if (a === 'admin.listRegistrations') return adminListRegistrations_(s, req.op_id);
    if (a === 'admin.listMembers') return adminListMembers_();
    if (a === 'admin.saveOperation') return withLock_(function () { return adminSaveOperation_(s, req.op || {}); });
    if (a === 'admin.addRegistration') return withLock_(function () { return adminAddRegistration_(s, req); });
    if (a === 'admin.updateRegistration') return withLock_(function () { return adminUpdateRegistration_(s, req.reg_id, req.patch || {}); });
    if (a === 'admin.setNotRecommended') return withLock_(function () { return adminSetNotRecommended_(s, req.reg_id, !!req.flag); });
    if (a === 'admin.cancelRegistration') return withLock_(function () { return adminCancelRegistration_(s, req.reg_id); });
    if (a === 'admin.withdrawRegistration') return withLock_(function () { return adminWithdrawRegistration_(s, req.reg_id); });
    if (a === 'admin.listNotices') return withLock_(function () { return adminListNotices_(s, req.op_id); });

    // 以下只限中隊指揮官 Company Commander (admin) only
    if (!isCommander_(s)) throw new Error('只限中隊指揮官 Commander only');
    if (a === 'admin.cancelOperation') return withLock_(function () { return adminCancelOperation_(s, req.op_id); });
    if (a === 'admin.setOperationStatus') return withLock_(function () { return adminSetOperationStatus_(s, req.op_id, req.status); });
    if (a === 'admin.generateDraft') return withLock_(function () { return adminGenerateDraft_(s, req.op_id); });
    if (a === 'admin.updateDraft') return withLock_(function () { return adminUpdateDraft_(s, req.op_id, req.changes || {}); });
    if (a === 'admin.confirmRoster') return withLock_(function () { return adminConfirmRoster_(s, req.op_id); });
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

/** 集合時間（屬開始日期，香港時間 +08:00）距今小時數 */
function musterEpoch_(op) {
  var d = str_(op.date).slice(0, 10);
  var t = str_(op.muster_time).slice(0, 5) || '00:00';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return NaN;
  if (!/^\d{2}:\d{2}$/.test(t)) t = '00:00';
  return new Date(d + 'T' + t + ':00+08:00').getTime();
}
function hoursUntilMuster_(op) {
  var ms = musterEpoch_(op);
  if (isNaN(ms)) return Infinity;
  return (ms - Date.now()) / 3600000;
}

/** 招募實力隊員人數上限（例如 '1+20' -> 20，'20' -> 20） */
function parseRecruitMembers_(op) {
  var raw = str_(op.manpower);
  if (!raw) return 0;
  var m = /^(\d+)\s*\+\s*(\d+)$/.exec(raw);
  if (m) return Math.max(0, Math.floor(Number(m[2])));
  var n = Math.floor(Number(raw));
  return n > 0 ? n : 0;
}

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

/** 若工作表現有標題是預期標題的前綴，只補上尾端缺少的標題，不改動已有資料。 */
function ensureTrailingHeaders_(name) {
  var sh = sheet_(name);
  var want = SHEETS[name];
  var lastCol = sh.getLastColumn();
  if (lastCol < 1) return;
  var have = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(str_);
  while (have.length && !have[have.length - 1]) have.pop();
  for (var i = 0; i < have.length; i++) {
    if (have[i] !== want[i]) return;
  }
  if (have.length < want.length) {
    var missing = want.slice(have.length);
    sh.getRange(1, have.length + 1, 1, missing.length).setValues([missing]);
  }
}

function append_(name, obj) {
  ensureTrailingHeaders_(name);
  var sh = sheet_(name);
  var vals = rowValues_(name, obj);
  var r = sh.getLastRow() + 1;
  sh.getRange(r, 1, 1, vals.length).setNumberFormat('@');
  sh.getRange(r, 1, 1, vals.length).setValues([vals]);
}

function update_(name, row, obj) {
  ensureTrailingHeaders_(name);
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

/* ---------- 角色與權限 Roles & Permissions ---------- */
function titleKey_(v) { return str_(v).toUpperCase().replace(/\s+/g, ''); }
/** 由職位推斷分隊：OC/DC → KB0；PC-1、SL-11、M01-21 → KB1/KB2… */
function platoonOf_(title) {
  var t = titleKey_(title);
  if (/^(OC|DC\d*)(\/|$)/.test(t)) return 'KB0';
  var m = /-(\d)/.exec(t);
  return m && +m[1] >= 1 && +m[1] <= 4 ? 'KB' + m[1] : '';
}

function isCommander_(m) {
  return str_(m.role).toLowerCase() === 'admin';
}

function isPlatoonOfficer_(m) {
  var r = str_(m.role).toLowerCase();
  return r === 'pc' || r === 'ssl';
}

/** 檢查該人員是否為某行動嘅 OIC / 2nd-IC / 3rd-IC */
function isOpCommander_(user, op) {
  if (!user || !op) return false;
  var cas = casNo_(user.cas_no);
  if (cas && (casNo_(op.oic_cas) === cas || casNo_(op.deputy_cas) === cas || casNo_(op.third_ic_cas) === cas)) return true;
  // 向後相容舊資料：以 Title 配對
  var tk = titleKey_(user.title);
  if (tk) {
    var fields = [op.oic, op.deputy, op.third_ic];
    for (var i = 0; i < fields.length; i++) {
      var fv = str_(fields[i]);
      if (!fv) continue;
      var firstTok = titleKey_(fv.split(/\s+/)[0]);
      if (firstTok === tk || titleKey_(fv) === tk) return true;
    }
  }
  return false;
}

/** 是否可登入「管理登入」：中隊指揮官、PC、SSL，或已被委派為任何行動之 OIC/2nd-IC/3rd-IC */
function canManage_(m) {
  if (isCommander_(m) || isPlatoonOfficer_(m)) return true;
  try {
    var ops = readTable_('Operations');
    return ops.some(function (o) { return o.status !== 'cancelled' && isOpCommander_(m, o); });
  } catch (e) { return false; }
}

/** 是否可管理該行動之報名（查看／手動報名／修改報名選項／標記不建議／代取消／代退出） */
function canManageOp_(s, op) {
  return isCommander_(s) || isPlatoonOfficer_(s) || isOpCommander_(s, op);
}

/* ---------- 登入 Auth ---------- */
function login_(idRaw, secret, adminMode) {
  var raw = str_(idRaw);
  secret = str_(secret);
  // 隊員編號必須係純數字（避免 Title 如 DC1 被當成 CAS 1）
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
      ok = /^\d{6}$/.test(secret) && checkPin_(m, secret); // 已自設密碼：只接受 6 位數字
    } else {
      // 首次登入／重設後：密碼為隊員編號 CAS No.
      ok = secret === casNo_(m.cas_no);
      mustSet = ok;
    }
  }
  if (!ok) {
    cache.put(failKey, String(fails + 1), LOCK_SECONDS);
    log_(cas, adminMode ? 'adminLoginFail' : 'loginFail', cas);
    throw new Error(adminMode
      ? '隊員編號或密碼錯誤，或沒有管理登入權限'
      : '隊員編號或密碼錯誤（首次登入用隊員編號，之後用 6 位密碼）');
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

/* ---------- 自設密碼 Personal PIN ---------- */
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
  if (!/^\d{6}$/.test(pin)) throw new Error('密碼須為剛好 6 位數字 PIN must be exactly 6 digits');
  var weak = weakPin_(pin, s.cas_no);
  if (weak) throw new Error('密碼太簡單：' + weak);
  var m = readTable_('Members').filter(function (x) { return casNo_(x.cas_no) === s.cas_no; })[0];
  if (!m) throw new Error('名單內沒有此隊員編號');
  if (!s.must_set_pin && !checkPin_(m, req.old_pin)) throw new Error('現有密碼不正確 Current PIN incorrect');
  m.pin = makePin_(s.cas_no, pin);
  m.admin_password = ''; // LG-08：唔存明文
  update_('Members', m._row, m);
  s.must_set_pin = false;
  CacheService.getScriptCache().put('s_' + token, JSON.stringify(s), SESSION_SECONDS);
  log_(s.cas_no, 'setPin', '');
  return true;
}
/** 重設密碼：只限中隊指揮官；可一人或批量（cas_no / cas_nos），包括自己 */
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

/* ---------- 行動 Operations & 名額統計 ---------- */
function emptyCounts_() {
  return { registered: 0, confirmed: 0, waitlist: 0, rejected: 0, total: 0, by_platoon: {} };
}

function isActiveReg_(r) {
  return r.status !== 'withdrawn' && r.status !== 'cancelled';
}

function counts_(regs) {
  var c = {};
  regs.forEach(function (r) {
    if (!isActiveReg_(r)) return;
    var k = r.op_id;
    c[k] = c[k] || emptyCounts_();
    if (r.status === 'registered') c[k].registered++;
    else if (r.status === 'confirmed') c[k].confirmed++;
    else if (r.status === 'waitlist') c[k].waitlist++;
    else if (r.status === 'rejected') c[k].rejected++;
    c[k].total++;
    var p = c[k].by_platoon[r.platoon] = c[k].by_platoon[r.platoon] || { main: 0, reserve: 0 };
    if (r.status === 'registered') {
      if (r.reg_tier === 'reserve') p.reserve++; else p.main++;
    } else if (r.status === 'confirmed') {
      p.main++;
    } else if (r.status === 'waitlist') {
      p.reserve++;
    }
  });
  return c;
}

function opOut_(o, c) {
  var r = pick_(o, OP_FIELDS);
  r.counts = c[o.id] || emptyCounts_();
  return r;
}

function quotaOf_(op, platoon) {
  var k = 'q_' + String(platoon || '').toLowerCase();
  return { main: Number(op[k + '_main'] || 0), reserve: Number(op[k + '_reserve'] || 0) };
}

function hasQuota_(op) {
  return QUOTA_PLATOONS.some(function (p) { var q = quotaOf_(op, p); return q.main > 0 || q.reserve > 0; });
}

function findOp_(id) {
  var o = readTable_('Operations').filter(function (x) { return x.id === id; })[0];
  if (!o) throw new Error('找不到行動 Operation not found');
  return o;
}

function assertNotCancelled_(op) {
  if (op.status === 'cancelled') throw new Error('此行動已取消，所有操作已停止 Operation cancelled');
}

/* ---------- 報名正選／後備次序（確認前） Pre-confirmation Registration Order ---------- */
/**
 * CC-23 / CC-27 / v3.4：
 * - 非 KB0 隊員按報名次序（created_at, _row）先排報名正選（上限 = 招募實力隊員數），超出自動列報名後備（冇上限）。
 * - KB0 長官由中隊指揮官自選，唔計入隊員招募實力上限（reg_tier = 'kb0'）。
 */
function rebalanceRegTiers_(op) {
  var cap = parseRecruitMembers_(op);
  var regs = readTable_('Registrations')
    .filter(function (r) { return r.op_id === op.id && isActiveReg_(r); })
    .sort(function (a, b) { return a.created_at.localeCompare(b.created_at) || a._row - b._row; });
  var mainCount = 0;
  regs.forEach(function (r) {
    var nextTier;
    if (r.platoon === 'KB0') {
      nextTier = 'kb0';
    } else if (!cap || mainCount < cap) {
      nextTier = 'main';
      mainCount++;
    } else {
      nextTier = 'reserve';
    }
    if (r.reg_tier !== nextTier) {
      r.reg_tier = nextTier;
      update_('Registrations', r._row, r);
    }
  });
}

/* ---------- 隊員端操作 Member Operations ---------- */
function listOperationsForMember_(s) {
  var today = today_();
  // MB-15 & MB-16：已取消行動對所有「報名登入」人員隱藏（包括長官用報名登入）
  var ops = readTable_('Operations').filter(function (o) {
    return (o.status === 'open' || o.status === 'closed') && o.date >= today;
  });
  var regs = readTable_('Registrations');
  var c = counts_(regs);
  var mine = {};
  regs.forEach(function (r) {
    if (r.cas_no === s.cas_no && isActiveReg_(r)) mine[r.op_id] = pick_(r, REG_FIELDS);
  });
  var now = now_();
  return ops.sort(function (a, b) { return (a.date + a.muster_time).localeCompare(b.date + b.muster_time); })
    .map(function (o) {
      var x = opOut_(o, c);
      x.my = mine[o.id] || null;
      // 報名後備無上限，只要行動仍開放且未過截止及未提早輸出草稿即可報名
      x.can_register = o.status === 'open' && !o.draft_at && !o.confirmed_at && (!o.deadline || now <= o.deadline);
      return x;
    });
}

function validateRegOptions_(op, req) {
  if (req.parking && op.parking_provided === 'N') throw new Error('此行動不設泊車申請 Parking not available');
  if (req.parking && !str_(req.vehicle_no)) throw new Error('請填寫車牌號碼 Vehicle No.');
  if (req.parking && !/^[2-9]\d{7}$/.test(str_(req.contact_phone).replace(/\s/g, ''))) throw new Error('泊車申請須填寫 8 位聯絡電話 Contact Phone');
  if (req.overnight && op.overnight_allowed !== 'Y') throw new Error('此行動不設夜間逗留 Overnight stay not available');
}

function register_(s, req) {
  var op = findOp_(req.op_id);
  assertNotCancelled_(op);
  if (op.status !== 'open' || op.draft_at || op.confirmed_at) throw new Error('此行動已停止報名 Registration closed');
  if (op.deadline && now_() > op.deadline) throw new Error('已過報名截止時間 Deadline passed');
  var regs = readTable_('Registrations');
  var existing = regs.filter(function (r) { return r.op_id === op.id && r.cas_no === s.cas_no && isActiveReg_(r); })[0];
  if (existing) throw new Error('你已報名此行動 Already registered');
  validateRegOptions_(op, req);

  var reg = {
    id: uuid_().slice(0, 8).toUpperCase(),
    op_id: op.id, cas_no: s.cas_no, name: s.name, rank: s.rank, title: s.title, platoon: s.platoon,
    shift: '',
    meal: req.meal ? 'Y' : 'N', meal_pref: str_(req.meal_pref),
    parking: req.parking ? 'Y' : 'N', vehicle_no: str_(req.vehicle_no).toUpperCase(),
    transport: str_(req.transport), remarks: str_(req.remarks).slice(0, 300),
    status: 'registered', attendance: '', check_in: '', check_out: '', admin_remarks: '',
    created_at: now_(), updated_at: now_(),
    park_from: req.parking ? (str_(req.park_from) || op.muster_time) : '',
    park_to: req.parking ? (str_(req.park_to) || op.dismiss_time) : '',
    overnight: req.overnight ? 'Y' : 'N',
    vehicle_type: req.parking ? (str_(req.vehicle_type) || '私家車') : '',
    contact_phone: req.parking ? str_(req.contact_phone).replace(/\s/g, '') : '',
    park_status: '', overnight_status: '',
    early_leave: req.early_leave ? 'Y' : 'N',
    early_leave_time: req.early_leave ? hhmmTime_(req.early_leave_time || op.early_leave_time) : '',
    late_arrival: req.late_arrival ? 'Y' : 'N',
    late_arrival_time: req.late_arrival ? hhmmTime_(req.late_arrival_time) : '',
    self_arrive: req.self_arrive ? 'Y' : 'N',
    reg_tier: s.platoon === 'KB0' ? 'kb0' : 'main',
    draft_status: '', not_recommended: '', not_recommended_by: '', notice: ''
  };
  append_('Registrations', reg);
  rebalanceRegTiers_(op);
  // 重新讀取以取回最新 reg_tier
  var saved = readTable_('Registrations').filter(function (x) { return x.id === reg.id; })[0] || reg;
  log_(s.cas_no, 'register', op.id + ' ' + reg.id + ' ' + saved.reg_tier);
  return pick_(saved, REG_FIELDS);
}

/** 隊員修改報名選項（MB-02 / MB-03 / MB-04） */
function memberUpdateRegistration_(s, regId, patch) {
  var r = readTable_('Registrations').filter(function (x) { return x.id === regId && x.cas_no === s.cas_no; })[0];
  if (!r || !isActiveReg_(r)) throw new Error('找不到報名紀錄 Registration not found');
  var op = findOp_(r.op_id);
  assertNotCancelled_(op);
  if (op.status === 'completed') throw new Error('此行動已完成 Operation completed');

  var isConfirmed = !!op.confirmed_at;
  if (isConfirmed && hoursUntilMuster_(op) <= 48) {
    throw new Error('距離集合時間不足 48 小時，不可修改報名選項，請用 WhatsApp 通知行動指揮官。');
  }

  var merged = {
    parking: patch.parking !== undefined ? (patch.parking === true || patch.parking === 'Y') : (r.parking === 'Y'),
    vehicle_no: patch.vehicle_no !== undefined ? patch.vehicle_no : r.vehicle_no,
    contact_phone: patch.contact_phone !== undefined ? patch.contact_phone : r.contact_phone,
    overnight: patch.overnight !== undefined ? (patch.overnight === true || patch.overnight === 'Y') : (r.overnight === 'Y')
  };
  validateRegOptions_(op, merged);

  applyRegOptionPatch_(op, r, patch);
  r.updated_at = now_();
  update_('Registrations', r._row, r);
  log_(s.cas_no, 'memberUpdateReg', op.id + ' ' + r.id);
  if (isConfirmed) syncConfirmArtifacts_(findOp_(op.id), s.cas_no);

  var pastDeadline = (op.deadline && now_() > op.deadline) || op.status === 'closed';
  var needWa = isConfirmed || pastDeadline;
  return {
    reg: pick_(r, REG_FIELDS),
    whatsapp_prompt: needWa,
    message: needWa ? '已儲存修改，請用 WhatsApp 通知行動指揮官。' : '已儲存修改。'
  };
}

function applyRegOptionPatch_(op, r, patch) {
  if (patch.meal !== undefined) r.meal = (patch.meal === true || patch.meal === 'Y') ? 'Y' : 'N';
  if (patch.meal_pref !== undefined) r.meal_pref = str_(patch.meal_pref);
  if (patch.parking !== undefined) r.parking = (patch.parking === true || patch.parking === 'Y') ? 'Y' : 'N';
  if (r.parking === 'Y') {
    if (patch.vehicle_no !== undefined) r.vehicle_no = str_(patch.vehicle_no).toUpperCase();
    if (patch.vehicle_type !== undefined) r.vehicle_type = str_(patch.vehicle_type) || '私家車';
    if (patch.contact_phone !== undefined) r.contact_phone = str_(patch.contact_phone).replace(/\s/g, '');
    if (patch.park_from !== undefined) r.park_from = str_(patch.park_from) || op.muster_time;
    if (patch.park_to !== undefined) r.park_to = str_(patch.park_to) || op.dismiss_time;
  } else if (patch.parking !== undefined) {
    r.vehicle_no = ''; r.vehicle_type = ''; r.contact_phone = ''; r.park_from = ''; r.park_to = '';
  }
  if (patch.overnight !== undefined) r.overnight = (patch.overnight === true || patch.overnight === 'Y') ? 'Y' : 'N';
  if (patch.transport !== undefined) r.transport = str_(patch.transport);
  if (patch.remarks !== undefined) r.remarks = str_(patch.remarks).slice(0, 300);
  if (patch.early_leave !== undefined) r.early_leave = (patch.early_leave === true || patch.early_leave === 'Y') ? 'Y' : 'N';
  if (patch.early_leave_time !== undefined) r.early_leave_time = hhmmTime_(patch.early_leave_time);
  if (r.early_leave !== 'Y') r.early_leave_time = '';
  if (patch.late_arrival !== undefined) r.late_arrival = (patch.late_arrival === true || patch.late_arrival === 'Y') ? 'Y' : 'N';
  if (patch.late_arrival_time !== undefined) r.late_arrival_time = hhmmTime_(patch.late_arrival_time);
  if (r.late_arrival !== 'Y') r.late_arrival_time = '';
  if (patch.self_arrive !== undefined) r.self_arrive = (patch.self_arrive === true || patch.self_arrive === 'Y') ? 'Y' : 'N';
}

/** 隊員確認前「取消報名」（MB-05：冇時限，確認前隨時可以取消，自動按報名次序遞補正選） */
function memberCancelRegistration_(s, regId) {
  var r = readTable_('Registrations').filter(function (x) { return x.id === regId && x.cas_no === s.cas_no; })[0];
  if (!r || !isActiveReg_(r)) throw new Error('找不到報名紀錄 Registration not found');
  var op = findOp_(r.op_id);
  assertNotCancelled_(op);
  if (op.confirmed_at) throw new Error('名單已確認，請使用「退出」功能 Roster confirmed, please use Withdraw');
  r.status = 'cancelled';
  r.draft_status = '';
  r.updated_at = now_();
  update_('Registrations', r._row, r);
  log_(s.cas_no, 'cancelReg', op.id + ' ' + r.id);
  rebalanceRegTiers_(op);
  if (op.roster_stage === 'draft') generateDraft_(op, 'system', false);
  return true;
}

/** 隊員確認後「退出」（MB-06 / MB-07：集合時間前 48 小時之外先可以，自動補上生成草稿待中隊指揮官確認） */
function withdraw_(s, regId) {
  var r = readTable_('Registrations').filter(function (x) { return x.id === regId && x.cas_no === s.cas_no; })[0];
  if (!r || !isActiveReg_(r)) throw new Error('找不到報名紀錄 Registration not found');
  var op = findOp_(r.op_id);
  assertNotCancelled_(op);
  if (!op.confirmed_at) throw new Error('名單尚未確認，請使用「取消報名」 Roster not yet confirmed, please use Cancel');
  if (hoursUntilMuster_(op) <= 48) {
    throw new Error('距離集合時間不足 48 小時，不可在系統退出，請用 WhatsApp 通知行動指揮官。');
  }
  r.status = 'withdrawn';
  r.draft_status = 'withdrawn';
  r.updated_at = now_();
  update_('Registrations', r._row, r);
  log_(s.cas_no, 'withdraw', op.id + ' ' + r.id);
  // MB-07：確認後有人退出，自動補上生成新草稿，等中隊指揮官確認；再確認前其他隊員結果不變
  generateDraft_(op, 'system', false);
  return true;
}

function myRegistrations_(s) {
  var ops = {};
  readTable_('Operations').forEach(function (o) { ops[o.id] = o; });
  return readTable_('Registrations').filter(function (r) {
    if (r.cas_no !== s.cas_no) return false;
    var o = ops[r.op_id];
    // MB-15 & MB-16：取消行動後，隊員（含以報名登入嘅長官）嘅報名紀錄隱藏
    if (!o || o.status === 'cancelled') return false;
    // 保留有效報名，或長官代取消／代退出而附帶系統通知嘅紀錄（MB-17）
    return isActiveReg_(r) || !!str_(r.notice);
  }).map(function (r) {
    var x = pick_(r, REG_FIELDS);
    var o = ops[r.op_id] || {};
    x.op = pick_(o, ['id', 'title', 'type', 'date', 'date_end', 'muster_time', 'op_start', 'dismiss_time',
      'assembly_point', 'location', 'deadline', 'status', 'roster_stage', 'confirmed_at',
      'meal_mode', 'meals', 'transport_mode', 'parking_provided', 'overnight_allowed',
      'allow_early_leave', 'allow_late_arrival', 'allow_self_arrive', 'oic', 'deputy', 'third_ic', 'title_en', 'location_en', 'early_leave_time',
      'manpower', 'recruit_officers', 'home_team', 'kb_is_main']);
    return x;
  }).sort(function (a, b) { return (b.op.date || '').localeCompare(a.op.date || ''); });
}

/* ---------- 名單草稿、補位與確認 Roster Draft, Backfill & Confirmation（第 5 期） ---------- */
function reserveOrder_(op) {
  var list = str_(op.reserve_order).toUpperCase().split(/[>,，\s]+/).filter(function (p) { return QUOTA_PLATOONS.indexOf(p) >= 0; });
  QUOTA_PLATOONS.forEach(function (p) { if (list.indexOf(p) < 0) list.push(p); });
  return list.filter(function (p, i) { return list.indexOf(p) === i; });
}

/**
 * CC-08 補位次序：
 * - mainFillOrder（報名後備補名單正選）：永遠由主隊之後嗰隊開始；KB 為主隊時剔除主隊，KB 非主隊時 4 隊都計。
 *   例：主隊 KB3 → KB 為主隊：[KB4, KB1, KB2]；支援友隊：[KB4, KB1, KB2, KB3]。
 * - finalReserveOrder（剩低報名後備排名單後備，逐隊輪流一隊一個名額）：
 *   KB 為主隊時剔除主隊、由主隊後一隊開始：[KB4, KB1, KB2]；
 *   KB 非主隊時由主隊開始、4 隊都計：[KB3, KB4, KB1, KB2]。
 */
function draftOrders_(op) {
  var home = str_(op.home_team).toUpperCase();
  var idx = QUOTA_PLATOONS.indexOf(home);
  if (idx < 0) idx = 0;
  var kbIsMain = str_(op.kb_is_main) !== 'N';
  var fromAfter = [];
  var fromHome = [];
  for (var i = 0; i < 4; i++) {
    fromHome.push(QUOTA_PLATOONS[(idx + i) % 4]);
    fromAfter.push(QUOTA_PLATOONS[(idx + 1 + i) % 4]);
  }
  var mainFillOrder = kbIsMain ? fromAfter.filter(function (p) { return p !== QUOTA_PLATOONS[idx]; }) : fromAfter;
  var finalReserveOrder = kbIsMain ? mainFillOrder.slice() : fromHome;
  return { mainFillOrder: mainFillOrder, finalReserveOrder: finalReserveOrder };
}

/** 截止後自動生成名單草稿（CC-04） */
function finalizeDue_() {
  var now = now_();
  var due = readTable_('Operations').filter(function (o) {
    return o.status === 'open' && o.deadline && now > o.deadline && !o.draft_at && !o.confirmed_at;
  });
  if (due.length) {
    withLock_(function () {
      due.forEach(function (o) {
        var cur = findOp_(o.id);
        if (cur.status === 'open' && !cur.draft_at && !cur.confirmed_at) {
          generateDraft_(cur, 'system', false);
        }
      });
    });
  }
  return due.length;
}

/**
 * 生成名單草稿（CC-04 / CC-05 / CC-07 / CC-08 / MB-07 / v3.4）：
 * - 不直接改寫 r.status（確認前隊員仍見「已報名」；再確認前隊員結果不變），只寫入 r.draft_status。
 * - forceOrderReset = true 時（例如確認後修改招募實力），全部非 KB0 按報名次序重新分報名正選／後備再排草稿。
 */
function generateDraft_(op, by, forceOrderReset) {
  assertNotCancelled_(op);
  var cap = parseRecruitMembers_(op);
  var reserveCap = Math.floor(cap * 0.1); // 10% 向下取（OF-24 / CC-07）
  var orders = draftOrders_(op);

  var allRegs = readTable_('Registrations')
    .filter(function (r) { return r.op_id === op.id && isActiveReg_(r); })
    .sort(function (a, b) { return a.created_at.localeCompare(b.created_at) || a._row - b._row; });

  var kb0Regs = allRegs.filter(function (r) { return r.platoon === 'KB0'; });
  var memberRegs = allRegs.filter(function (r) { return r.platoon !== 'KB0'; });

  var draftMap = {};

  // KB0 長官由中隊指揮官自選，唔跟自動排序（v3.4）；若先前已被揀為 confirmed 則保留
  kb0Regs.forEach(function (r) {
    draftMap[r.id] = (r.status === 'confirmed' || r.draft_status === 'confirmed') ? 'confirmed' : 'rejected';
  });

  // Step 1: 決定基礎名單正選（mainList）及報名後備池（reservePool）
  var mainList = [];
  var reservePool = [];
  if (op.confirmed_at && !forceOrderReset) {
    // 確認後有人退出：保留現有已確認正選，由剩餘隊員（優先先前已確認後備，再按報名次序）補位
    memberRegs.forEach(function (r) {
      if (r.status === 'confirmed') mainList.push(r);
      else reservePool.push(r);
    });
    reservePool.sort(function (a, b) {
      var wa = a.status === 'waitlist' ? 0 : 1;
      var wb = b.status === 'waitlist' ? 0 : 1;
      return wa - wb || a.created_at.localeCompare(b.created_at) || a._row - b._row;
    });
  } else {
    // 初次生成草稿 或 修改招募實力重算：按報名次序取前 cap 人為報名正選，其餘為報名後備
    rebalanceRegTiers_(op);
    // 重新讀取更新後之 reg_tier
    memberRegs = readTable_('Registrations')
      .filter(function (r) { return r.op_id === op.id && isActiveReg_(r) && r.platoon !== 'KB0'; })
      .sort(function (a, b) { return a.created_at.localeCompare(b.created_at) || a._row - b._row; });
    memberRegs.forEach(function (r) {
      if (r.reg_tier === 'main' && (!cap || mainList.length < cap)) mainList.push(r);
      else reservePool.push(r);
    });
  }

  mainList.forEach(function (r) { draftMap[r.id] = 'confirmed'; });

  // 按分隊建立報名後備隊列
  var queues = { KB1: [], KB2: [], KB3: [], KB4: [], OTHER: [] };
  reservePool.forEach(function (r) {
    if (queues[r.platoon]) queues[r.platoon].push(r);
    else queues.OTHER.push(r);
  });

  // Step 2: 若名單正選未滿 cap，按 mainFillOrder 逐隊逐個補位（該隊冇後備就跳過）
  var filled = [];
  if (cap > 0 && mainList.length < cap) {
    var progress = true;
    while (mainList.length < cap && progress) {
      progress = false;
      for (var i = 0; i < orders.mainFillOrder.length && mainList.length < cap; i++) {
        var p = orders.mainFillOrder[i];
        if (queues[p].length > 0) {
          var picked = queues[p].shift();
          draftMap[picked.id] = 'confirmed';
          mainList.push(picked);
          filled.push({ reg_id: picked.id, cas_no: picked.cas_no, name: picked.name, platoon: picked.platoon });
          progress = true;
        }
      }
    }
  }

  // Step 3: 剩低報名後備排入名單後備（上限 = reserveCap = floor(cap * 0.1)），按 finalReserveOrder 逐隊輪流一隊一個
  var finalReserves = [];
  if (reserveCap > 0) {
    var rProgress = true;
    while (finalReserves.length < reserveCap && rProgress) {
      rProgress = false;
      for (var j = 0; j < orders.finalReserveOrder.length && finalReserves.length < reserveCap; j++) {
        var rp = orders.finalReserveOrder[j];
        if (queues[rp].length > 0) {
          var rPicked = queues[rp].shift();
          draftMap[rPicked.id] = 'waitlist';
          finalReserves.push(rPicked);
          rProgress = true;
        }
      }
    }
  }

  // Step 4: 所有剩餘未入名單正選及名單後備者列為「未能入選」(rejected)
  Object.keys(queues).forEach(function (k) {
    queues[k].forEach(function (r) { draftMap[r.id] = 'rejected'; });
  });

  // 寫回各報名紀錄之 draft_status
  allRegs.forEach(function (r) {
    var ds = draftMap[r.id] || 'rejected';
    if (r.draft_status !== ds) {
      r.draft_status = ds;
      r.updated_at = now_();
      update_('Registrations', r._row, r);
    }
  });

  op.status = 'closed'; // 截止或提早輸出後報名即時停止（CC-05）
  op.roster_stage = 'draft';
  op.draft_at = now_();
  op.draft_by = by;
  update_('Operations', op._row, op);
  log_(by, 'generateDraft', op.id + ' main=' + mainList.length + ' reserve=' + finalReserves.length);

  var shortfall = cap > 0 ? Math.max(0, cap - mainList.length) : 0;
  return {
    op_id: op.id,
    draft_at: op.draft_at,
    main_count: mainList.length,
    reserve_count: finalReserves.length,
    reserve_cap: reserveCap,
    manpower: cap,
    shortfall: shortfall,
    filled: filled,
    main_fill_order: orders.mainFillOrder,
    final_reserve_order: orders.finalReserveOrder
  };
}

function adminGenerateDraft_(s, opId) {
  var op = findOp_(opId);
  assertNotCancelled_(op);
  if (op.confirmed_at && hoursUntilMuster_(op) <= 48) {
    throw new Error('距離集合時間不足 48 小時，不可重新調整已確認名單。');
  }
  return generateDraft_(op, s.cas_no, false);
}

/** 中隊指揮官調整名單草稿（CC-06 / CC-28 / v3.4） */
function adminUpdateDraft_(s, opId, changes) {
  var op = findOp_(opId);
  assertNotCancelled_(op);
  if (op.confirmed_at && hoursUntilMuster_(op) <= 48) {
    throw new Error('距離集合時間不足 48 小時，不可調整已確認名單。');
  }
  var regs = readTable_('Registrations').filter(function (r) { return r.op_id === op.id && isActiveReg_(r); });
  var byId = {};
  regs.forEach(function (r) { byId[r.id] = r; });
  var updated = 0;
  Object.keys(changes).forEach(function (regId) {
    var r = byId[regId];
    var ds = str_(changes[regId]);
    if (!r || ['confirmed', 'waitlist', 'rejected'].indexOf(ds) < 0) return;
    r.draft_status = ds;
    r.updated_at = now_();
    update_('Registrations', r._row, r);
    updated++;
  });
  if (updated > 0 && op.roster_stage !== 'draft') {
    op.roster_stage = 'draft';
    op.draft_at = op.draft_at || now_();
    op.draft_by = s.cas_no;
    update_('Operations', op._row, op);
  }
  log_(s.cas_no, 'updateDraft', op.id + ' count=' + updated);
  return { updated: updated };
}

/** 中隊指揮官確認最終名單（CC-06 / CC-09 / MB-12 / v3.4） */
function adminConfirmRoster_(s, opId) {
  var op = findOp_(opId);
  assertNotCancelled_(op);
  // 確認之前任何時間都可以撳確認；確認之後再次調整確認限集合前 48 小時外
  if (op.confirmed_at && hoursUntilMuster_(op) <= 48) {
    throw new Error('距離集合時間不足 48 小時，不可修改或重新確認已確認名單。');
  }
  if (!op.draft_at) {
    generateDraft_(op, s.cas_no, false);
    op = findOp_(opId);
  }
  var regs = readTable_('Registrations').filter(function (r) { return r.op_id === op.id && isActiveReg_(r); });
  var confirmedMembers = 0, confirmedKb0 = 0, waitlist = 0, rejected = 0;
  regs.forEach(function (r) {
    var finalSt = ['confirmed', 'waitlist', 'rejected'].indexOf(r.draft_status) >= 0 ? r.draft_status : 'rejected';
    r.status = finalSt;
    r.draft_status = finalSt;
    r.updated_at = now_();
    update_('Registrations', r._row, r);
    if (finalSt === 'confirmed') {
      if (r.platoon === 'KB0') confirmedKb0++;
      else confirmedMembers++;
    } else if (finalSt === 'waitlist') waitlist++;
    else rejected++;
  });
  var ts = now_();
  op.status = 'closed';
  op.roster_stage = 'confirmed';
  op.confirmed_at = ts;
  op.confirmed_by = s.cas_no;
  op.finalized_at = ts;
  op.finalized_by = s.cas_no;
  update_('Operations', op._row, op);
  log_(s.cas_no, 'confirmRoster', op.id + ' members=' + confirmedMembers + ' kb0=' + confirmedKb0 + ' waitlist=' + waitlist + ' rejected=' + rejected);
  syncConfirmArtifacts_(findOp_(op.id), s.cas_no);

  var cap = parseRecruitMembers_(op);
  var shortfall = cap > 0 ? Math.max(0, cap - confirmedMembers) : 0;
  return {
    op_id: op.id,
    confirmed_at: ts,
    confirmed_members: confirmedMembers,
    confirmed_kb0: confirmedKb0,
    waitlist: waitlist,
    rejected: rejected,
    manpower: cap,
    shortfall: shortfall,
    need_support_alert: shortfall > 0,
    alert_message: shortfall > 0
      ? '後備不足：已確認正選隊員 ' + confirmedMembers + ' 人，少於招募實力 ' + cap + ' 人（仍欠 ' + shortfall + ' 人），請請求友隊支援。'
      : ''
  };
}

/* ---------- 後台管理 Admin ---------- */
function adminListOperations_(s) {
  var c = counts_(readTable_('Registrations'));
  // CC-13 / CC-21：管理登入列出所有行動（含已取消），不設隱藏已取消開關
  return readTable_('Operations').map(function (o) {
    var x = opOut_(o, c);
    x.is_op_commander = isOpCommander_(s, o);
    return x;
  }).sort(function (a, b) { return (b.date + b.muster_time).localeCompare(a.date + a.muster_time); });
}

function adminSaveOperation_(s, op) {
  var rows = readTable_('Operations');
  var cur = op.id ? rows.filter(function (x) { return x.id === op.id; })[0] : null;

  if (!cur) {
    // 新增行動只限中隊指揮官
    if (!isCommander_(s)) throw new Error('只限中隊指揮官新增行動 Commander only');
  } else {
    assertNotCancelled_(cur);
    if (!isCommander_(s)) {
      // OC-03：OIC / 2nd-IC / 3rd-IC 可修改該行動資料，但集合時間前 24 小時內不可修改
      if (!isOpCommander_(s, cur)) throw new Error('只有中隊指揮官或該行動指揮官（OIC / 2nd-IC / 3rd-IC）可修改行動資料');
      if (hoursUntilMuster_(cur) <= 24) {
        throw new Error('距離集合時間不足 24 小時，不可在系統修改行動資料，請直接修改文件或以 WhatsApp 通知相關人員。');
      }
    }
  }

  if (!str_(op.title) || !str_(op.date)) throw new Error('請填寫行動名稱及日期');
  if (str_(op.meal_mode)) op.meal_mode = normalizeMealMode_(op.meal_mode);
  op.early_leave_time = str_(op.allow_early_leave) === 'Y' ? hhmmTime_(op.early_leave_time) : '';
  if (!str_(op.deadline)) throw new Error('請填寫截止報名時間 Deadline is required');
  if (!str_(op.date_end)) op.date_end = op.date;

  var rec = {};
  OP_FIELDS.forEach(function (k) { rec[k] = str_(op[k]); });
  OP_FIELDS.filter(function (k) { return k.indexOf('q_') === 0; }).forEach(function (k) {
    var n = Math.floor(Number(rec[k] || 0));
    if (!(n >= 0)) throw new Error('名額必須為 0 或正整數 Quota must be a whole number');
    if (k === 'q_kb0_main') rec[k] = String(n);
    else rec[k] = n ? String(n) : '';
  });
  rec.reserve_order = reserveOrder_(rec).join('>');
  if (!hasQuota_(rec)) throw new Error('各隊正選及後備名額不可全部留空，請填寫或按「重新填入建議名額」');
  if (hasQuota_(rec) || Number(rec.q_kb0_main || 0) > 0) {
    var total = 0;
    QUOTA_PLATOONS.forEach(function (p) { total += quotaOf_(rec, p).main; });
    var kb0 = Math.floor(Number(rec.q_kb0_main || 0));
    if (kb0) total += kb0;
    var need = parseRecruitMembers_(rec);
    if (!need) throw new Error('設定分隊名額時，請先填寫招募實力 Manpower is required');
    if (total !== need) throw new Error('各分隊正選總和（' + total + '）必須等於招募實力（' + need + '）Main quota total must equal manpower');
  }

  // 非中隊指揮官不可更改 OIC / 2nd-IC / 3rd-IC 委派（CC-01）
  if (cur && !isCommander_(s)) {
    rec.oic = cur.oic; rec.oic_cas = cur.oic_cas;
    rec.deputy = cur.deputy; rec.deputy_cas = cur.deputy_cas;
    rec.third_ic = cur.third_ic; rec.third_ic_cas = cur.third_ic_cas;
  }

  if (cur) {
    var oldCap = parseRecruitMembers_(cur);
    var newCap = parseRecruitMembers_(rec);
    if (oldCap !== newCap && cur.confirmed_at && hoursUntilMuster_(cur) <= 48) {
      throw new Error('距離集合時間不足 48 小時，名單確認後不可更改招募實力。');
    }
    rec.id = cur.id; rec.created_by = cur.created_by; rec.created_at = cur.created_at;
    rec.finalized_at = cur.finalized_at; rec.finalized_by = cur.finalized_by;
    rec.roster_stage = cur.roster_stage; rec.draft_at = cur.draft_at; rec.draft_by = cur.draft_by;
    rec.confirmed_at = cur.confirmed_at; rec.confirmed_by = cur.confirmed_by;
    rec.notice_recruit_at = cur.notice_recruit_at; rec.notice_confirm_at = cur.notice_confirm_at;
    rec.notice_reminder_at = cur.notice_reminder_at; rec.reports_at = cur.reports_at;
    rec.status = cur.status;
    rec.approval = '';
    update_('Operations', cur._row, rec);
    log_(s.cas_no, 'updateOperation', rec.id);

    // CC-27 / v3.4：招募實力改變時，按報名次序重新分配報名正選／後備；若已有草稿或已確認則重出草稿待確認
    if (oldCap !== newCap) {
      rebalanceRegTiers_(rec);
      if (rec.confirmed_at || rec.roster_stage === 'draft') {
        generateDraft_(findOp_(rec.id), s.cas_no, true);
      }
    }
  } else {
    rec.id = 'OP' + Utilities.formatDate(new Date(), TZ, 'yyMMdd') + '-' + uuid_().slice(0, 4).toUpperCase();
    rec.status = 'open';
    rec.approval = '';
    rec.roster_stage = ''; rec.draft_at = ''; rec.draft_by = '';
    rec.confirmed_at = ''; rec.confirmed_by = '';
    rec.finalized_at = ''; rec.finalized_by = '';
    rec.created_by = s.cas_no; rec.created_at = now_();
    rec.notice_recruit_at = ''; rec.notice_confirm_at = ''; rec.notice_reminder_at = ''; rec.reports_at = '';
    append_('Operations', rec);
    log_(s.cas_no, 'createOperation', rec.id);
    generateRecruitNotice_(findOp_(rec.id), s.cas_no);
    rec = findOp_(rec.id);
  }
  if (cur) {
    var fresh = findOp_(rec.id);
    if (fresh.status !== 'cancelled') generateRecruitNotice_(fresh, s.cas_no);
    if (fresh.confirmed_at && fresh.status !== 'cancelled') syncConfirmArtifacts_(fresh, s.cas_no);
  }
  return rec;
}

/** 取消行動（CC-13 / CC-22：保留紀錄，一切停止，系統不自動發通知） */
function adminCancelOperation_(s, id) {
  var o = findOp_(id);
  o.status = 'cancelled';
  update_('Operations', o._row, o);
  log_(s.cas_no, 'cancelOperation', id);
  return true;
}

function adminSetOperationStatus_(s, id, status) {
  if (['open', 'closed', 'cancelled', 'completed'].indexOf(status) < 0) throw new Error('無效狀態');
  var o = findOp_(id);
  if (o.status === 'cancelled' && status !== 'cancelled') throw new Error('已取消的行動不可重新啟用');
  o.status = status;
  update_('Operations', o._row, o);
  log_(s.cas_no, 'opStatus', id + ' ' + status);
  return true;
}

function adminListRegistrations_(s, opId) {
  var op = findOp_(opId);
  if (!canManageOp_(s, op)) throw new Error('沒有權限檢視此行動報名 No access to this operation');
  return readTable_('Registrations').filter(function (r) { return r.op_id === opId; })
    .sort(function (a, b) { return a.created_at.localeCompare(b.created_at) || a._row - b._row; })
    .map(function (r) { return pick_(r, REG_FIELDS); });
}

/** 長官修改隊員報名選項（PS-05 / OC-10 / CC-24：同隊員一樣受 48 小時時限，無需彈出 WhatsApp 提示） */
function adminUpdateRegistration_(s, regId, patch) {
  var r = readTable_('Registrations').filter(function (x) { return x.id === regId; })[0];
  if (!r) throw new Error('找不到報名紀錄');
  var op = findOp_(r.op_id);
  assertNotCancelled_(op);
  if (!canManageOp_(s, op)) throw new Error('沒有權限修改此行動報名 No access');
  if (op.confirmed_at && hoursUntilMuster_(op) <= 48) {
    throw new Error('距離集合時間不足 48 小時，不可修改隊員報名選項。');
  }
  var merged = {
    parking: patch.parking !== undefined ? (patch.parking === true || patch.parking === 'Y') : (r.parking === 'Y'),
    vehicle_no: patch.vehicle_no !== undefined ? patch.vehicle_no : r.vehicle_no,
    contact_phone: patch.contact_phone !== undefined ? patch.contact_phone : r.contact_phone,
    overnight: patch.overnight !== undefined ? (patch.overnight === true || patch.overnight === 'Y') : (r.overnight === 'Y')
  };
  validateRegOptions_(op, merged);
  applyRegOptionPatch_(op, r, patch);
  if (patch.admin_remarks !== undefined) r.admin_remarks = str_(patch.admin_remarks);
  r.updated_at = now_();
  update_('Registrations', r._row, r);
  log_(s.cas_no, 'adminUpdateReg', regId + ' ' + JSON.stringify(patch));
  if (op.confirmed_at) syncConfirmArtifacts_(findOp_(op.id), s.cas_no);
  return pick_(r, REG_FIELDS);
}

/** 「不建議隊員參與」標記（PS-02 / OC-04 / CC-10：只作顯示 tag，不影響自動排序草稿） */
function adminSetNotRecommended_(s, regId, flag) {
  var r = readTable_('Registrations').filter(function (x) { return x.id === regId; })[0];
  if (!r) throw new Error('找不到報名紀錄');
  var op = findOp_(r.op_id);
  assertNotCancelled_(op);
  if (!canManageOp_(s, op)) throw new Error('沒有權限標記 No access');
  r.not_recommended = flag ? 'Y' : '';
  r.not_recommended_by = flag ? (s.title || s.cas_no) : '';
  r.updated_at = now_();
  update_('Registrations', r._row, r);
  log_(s.cas_no, 'setNotRecommended', regId + ' ' + (flag ? 'Y' : 'N'));
  return pick_(r, REG_FIELDS);
}

/** 長官確認前代隊員取消報名（PS-11 / OC-13 / CC-26 / MB-17：冇時限，系統內通知該隊員） */
function adminCancelRegistration_(s, regId) {
  var r = readTable_('Registrations').filter(function (x) { return x.id === regId; })[0];
  if (!r || !isActiveReg_(r)) throw new Error('找不到有效報名紀錄');
  var op = findOp_(r.op_id);
  assertNotCancelled_(op);
  if (!canManageOp_(s, op)) throw new Error('沒有權限代取消報名 No access');
  if (op.confirmed_at) throw new Error('名單已確認，請使用「代退出」功能');
  var actor = (s.title ? s.title + ' ' : '') + s.name;
  r.status = 'cancelled';
  r.draft_status = '';
  r.notice = '你在「' + op.title + '」的報名已由長官（' + actor + '）於 ' + now_() + ' 代取消報名。';
  r.updated_at = now_();
  update_('Registrations', r._row, r);
  log_(s.cas_no, 'adminCancelReg', op.id + ' ' + r.id + ' ' + r.cas_no);
  rebalanceRegTiers_(op);
  if (op.roster_stage === 'draft') generateDraft_(op, 'system', false);
  return pick_(r, REG_FIELDS);
}

/** 長官確認後代隊員退出（PS-09 / OC-11 / CC-26 / MB-17：限集合前 48 小時外，48 小時內被拒顯示 WhatsApp 提示；成功後系統內通知並生成補位草稿） */
function adminWithdrawRegistration_(s, regId) {
  var r = readTable_('Registrations').filter(function (x) { return x.id === regId; })[0];
  if (!r || !isActiveReg_(r)) throw new Error('找不到有效報名紀錄');
  var op = findOp_(r.op_id);
  assertNotCancelled_(op);
  if (!canManageOp_(s, op)) throw new Error('沒有權限代退出 No access');
  if (!op.confirmed_at) throw new Error('名單尚未確認，請使用「代取消報名」功能');
  if (hoursUntilMuster_(op) <= 48) {
    throw new Error('距離集合時間不足 48 小時，不可在系統代隊員退出，請用 WhatsApp 通知行動指揮官。');
  }
  var actor = (s.title ? s.title + ' ' : '') + s.name;
  r.status = 'withdrawn';
  r.draft_status = 'withdrawn';
  r.notice = '你在「' + op.title + '」的名單已由長官（' + actor + '）於 ' + now_() + ' 代退出。';
  r.updated_at = now_();
  update_('Registrations', r._row, r);
  log_(s.cas_no, 'adminWithdrawReg', op.id + ' ' + r.id + ' ' + r.cas_no);
  generateDraft_(op, 'system', false);
  return pick_(r, REG_FIELDS);
}

/** 長官手動為任何隊員報名（PS-03 / OC-05 / CC-11 / v3.4：不可揀正選／後備，按加入時間排次序；提早輸出或截止後停止） */
function adminAddRegistration_(s, req) {
  var op = findOp_(req.op_id);
  assertNotCancelled_(op);
  if (!canManageOp_(s, op)) throw new Error('沒有權限手動報名 No access');
  if (op.status !== 'open' || op.draft_at || op.confirmed_at) throw new Error('此行動已停止報名，不可再手動加入 Registration closed');
  if (op.deadline && now_() > op.deadline) throw new Error('已過報名截止時間，不可再手動加入 Deadline passed');

  var cas = casNo_(req.cas_no);
  var m = readTable_('Members').filter(function (x) { return casNo_(x.cas_no) === cas; })[0];
  if (!m) throw new Error('名單內沒有此 CAS No.');
  var regs = readTable_('Registrations');
  if (regs.some(function (r) { return r.op_id === op.id && r.cas_no === cas && isActiveReg_(r); })) throw new Error('此隊員已報名');
  validateRegOptions_(op, req);

  var reg = {
    id: uuid_().slice(0, 8).toUpperCase(), op_id: op.id, cas_no: cas, name: m.name, rank: m.rank, title: m.title,
    platoon: m.platoon, shift: '', meal: req.meal ? 'Y' : 'N', meal_pref: str_(req.meal_pref),
    parking: req.parking ? 'Y' : 'N', vehicle_no: str_(req.vehicle_no).toUpperCase(), transport: str_(req.transport),
    remarks: str_(req.remarks).slice(0, 300),
    status: 'registered', attendance: '', check_in: '', check_out: '',
    admin_remarks: '由長官加入 Added by ' + (s.title || s.cas_no), created_at: now_(), updated_at: now_(),
    park_from: req.parking ? (str_(req.park_from) || op.muster_time) : '', park_to: req.parking ? (str_(req.park_to) || op.dismiss_time) : '',
    overnight: req.overnight ? 'Y' : 'N',
    vehicle_type: req.parking ? (str_(req.vehicle_type) || '私家車') : '',
    contact_phone: req.parking ? str_(req.contact_phone).replace(/\s/g, '') : '',
    park_status: '', overnight_status: '',
    early_leave: req.early_leave ? 'Y' : 'N',
    early_leave_time: req.early_leave ? hhmmTime_(req.early_leave_time || op.early_leave_time) : '',
    late_arrival: req.late_arrival ? 'Y' : 'N',
    late_arrival_time: req.late_arrival ? hhmmTime_(req.late_arrival_time) : '',
    self_arrive: req.self_arrive ? 'Y' : 'N',
    reg_tier: m.platoon === 'KB0' ? 'kb0' : 'main',
    draft_status: '', not_recommended: '', not_recommended_by: '', notice: ''
  };
  append_('Registrations', reg);
  rebalanceRegTiers_(op);
  var saved = readTable_('Registrations').filter(function (x) { return x.id === reg.id; })[0] || reg;
  log_(s.cas_no, 'addReg', op.id + ' ' + cas + ' ' + saved.reg_tier);
  return pick_(saved, REG_FIELDS);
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
      pin: (cur && cur.pin) || '',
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


/* ---------- 第 7 期：自動生成通知同報告 Notices & Reports ---------- */
var NOTICE_KINDS = {
  recruit: '行動招募通知',
  confirm: '行動確認通知',
  reminder: '行動提醒',
  overnight: '夜間逗留申請報告',
  parking: '泊車申請報告'
};

function zh_(s) { return str_(s).split(' ')[0]; }
function uniformDisplay_(s) {
  return splitList_(s).map(function (u) {
    var head = zh_(u);
    if (head === '長袖行動制服') return '長袖行動';
    if (head === '短袖行動制服') return '短袖行動';
    if (head === '戶外制服') return '營務制服';
    if (head === 'No.1' || u.indexOf('No.1') === 0) return '一級制服';
    return head;
  }).filter(String).join('、');
}
function splitList_(s) { return str_(s).split(/[,，\n]/).map(function (x) { return x.trim(); }).filter(String); }
function hhmm_(t) { return str_(t).replace(':', ''); }
function waDate_(d) {
  var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(str_(d));
  if (!m) return str_(d);
  var dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  var wd = ['日', '一', '二', '三', '四', '五', '六'][dt.getUTCDay()];
  return (+m[3]) + '/' + (+m[2]) + '/' + m[1] + ' (' + wd + ')';
}
function nl_(xs) {
  return xs.filter(function (x) { return x !== false && x !== undefined && x !== null && x !== ''; }).join('\n');
}
function isOfficerRank_(rank) {
  return ['IV', 'SIV', 'V', 'SV', 'VI'].indexOf(str_(rank).toUpperCase()) >= 0;
}
function transportProvided_(op) { return str_(op.transport_mode).indexOf('提供') === 0; }
function mealProvided_(op) { return !!str_(op.meal_mode) && str_(op.meal_mode).indexOf('自備') !== 0; }
function hasQuotaNotice_(op) {
  return QUOTA_PLATOONS.some(function (p) {
    var q = quotaOf_(op, p);
    return q.main > 0 || q.reserve > 0;
  });
}
function sortRoll_(a, b) {
  var oa = isOfficerRank_(a.rank) ? 0 : 1;
  var ob = isOfficerRank_(b.rank) ? 0 : 1;
  return oa - ob || str_(a.platoon).localeCompare(str_(b.platoon)) || str_(a.cas_no).localeCompare(str_(b.cas_no));
}
function waStrength_(list) {
  var o = list.filter(function (r) { return isOfficerRank_(r.rank); }).length;
  return o + '+' + (list.length - o);
}
function personLine_(r, i) {
  return (i + 1) + '. ' + r.platoon + ' ' + r.name + ' ' + r.cas_no + ' ' + r.rank;
}
function waHeader_(op, strength) {
  var dress = [op.uniform && uniformDisplay_(op.uniform)].concat(splitList_(op.dress_extras).map(zh_)).concat(splitList_(str_(op.dress_code).replace(/[、；;]/g, ','))).filter(Boolean).join('、');
  var meal = op.meal_mode ? zh_(normalizeMealMode_(op.meal_mode)) : '';
  var vehicle = [op.vehicle_driver && ('司機 ' + op.vehicle_driver), op.vehicle_phone, op.vehicle_kind, op.vehicle_plate].filter(Boolean).join(' / ');
  return nl_([
    '‼️*' + op.title + '*',
    '日期: ' + waDate_(op.date) + (op.date_end && op.date_end !== op.date ? ' 至 ' + waDate_(op.date_end) : ''),
    '地點: ' + (op.location || op.assembly_point),
    '性質: ' + zh_(op.type),
    '時間: ' + [hhmm_(op.op_start || op.muster_time), hhmm_(op.dismiss_time)].filter(Boolean).join('-'),
    '集合: ' + hhmm_(op.muster_time) + (op.assembly_point ? ' @ ' + op.assembly_point : ''),
    '制服: ' + dress,
    '膳食: ' + meal,
    op.overnight_allowed === 'Y' ? '住宿: 可申請夜間逗留 @ ' + (op.overnight_location || '') + (op.overnight_from ? ' (' + hhmm_(op.overnight_from) + '-' + hhmm_(op.overnight_to) + ')' : '') : null,
    transportProvided_(op) ? '交通: ' + (vehicle || '提供交通接送') : null,
    'OIC: ' + (op.oic || ''),
    op.deputy ? '2nd IC: ' + op.deputy : null,
    op.third_ic ? '3rd IC: ' + op.third_ic : null,
    '實力: ' + strength
  ]);
}
function hhmmTime_(v) {
  var t = str_(v).slice(0, 5);
  return /^\d{2}:\d{2}$/.test(t) ? t : '';
}
function normalizeMealMode_(mode) {
  var m = str_(mode);
  if (!m) return '';
  if (m === '自備/自行外賣' || m.indexOf('自備') === 0 || m.indexOf('外賣') === 0) return '自備/自行外賣';
  if (m === '總部訂餐' || m.indexOf('總部訂') >= 0) return '總部訂餐';
  return m;
}
function recruitStrengthText_(op) {
  var members = str_(op.manpower);
  var officers = str_(op.recruit_officers);
  if (!members || members === '0') return '招募 不限 人';
  if (members.indexOf('+') >= 0) return '招募 ' + members + ' 人';
  var o = officers === '' ? '0' : officers;
  return '招募 ' + o + '+' + members + ' 人';
}
function buildRecruitNotice_(op) {
  var quota = [];
  if (hasQuotaNotice_(op)) {
    QUOTA_PLATOONS.forEach(function (p) {
      var q = quotaOf_(op, p);
      if (q.main || q.reserve) quota.push(p + ': 正選 ' + q.main + (q.reserve ? ' / 後備 ' + q.reserve : ''));
    });
  }
  var dlDate = str_(op.deadline).slice(0, 10);
  var dlTime = str_(op.deadline).slice(11, 16);
  return nl_([
    waHeader_(op, recruitStrengthText_(op)),
    quota.length ? quota.join('\n') : null,
    '',
    '*報名截止: ' + waDate_(dlDate) + ' ' + hhmm_(dlTime) + '*'
  ]);
}
function opRegs_(opId) {
  return readTable_('Registrations').filter(function (r) { return r.op_id === opId; });
}
function buildConfirmNotice_(op, regs) {
  var main = regs.filter(function (r) { return r.status === 'confirmed'; }).sort(sortRoll_);
  var res = regs.filter(function (r) { return r.status === 'waitlist'; }).sort(sortRoll_);
  var lines = [waHeader_(op, waStrength_(main)), '', '*人員名單*'];
  main.forEach(function (r, i) { lines.push(personLine_(r, i)); });
  if (res.length) {
    lines.push('');
    lines.push('*後備*');
    res.forEach(function (r, i) { lines.push(personLine_(r, i)); });
  }
  return lines.join('\n');
}
function buildReminderNotice_(op, regs) {
  var main = regs.filter(function (r) { return r.status === 'confirmed'; }).sort(sortRoll_);
  return nl_([
    waHeader_(op, waStrength_(main)),
    '',
    '*提示*: 請準時 ' + hhmm_(op.muster_time) + ' @ ' + (op.assembly_point || '') + ' 集合。',
    mealProvided_(op) ? null : (op.meal_mode ? '膳食請自備。' : null),
    '如未能出席，請立即用 WhatsApp 通知行動指揮官。'
  ]);
}
function reportPerson_(r) {
  return {
    id: r.id, cas_no: r.cas_no, name: r.name, rank: r.rank, title: r.title, platoon: r.platoon,
    vehicle_no: r.vehicle_no || '', vehicle_type: r.vehicle_type || '', contact_phone: r.contact_phone || '',
    park_from: r.park_from || '', park_to: r.park_to || '', overnight: r.overnight || ''
  };
}
function buildOvernightReport_(op, regs) {
  var list = regs.filter(function (r) { return r.status === 'confirmed' && r.overnight === 'Y'; }).sort(sortRoll_);
  var lines = [
    '夜間逗留申請報告',
    '行動：' + op.title,
    '日期：' + str_(op.date),
    op.overnight_allowed === 'Y'
      ? '安排：可申請' + (op.overnight_location ? ' @ ' + op.overnight_location : '') + (op.overnight_from ? '（' + op.overnight_from + ' 至 ' + op.overnight_to + '）' : '')
      : '安排：不設夜間逗留',
    '申請人數：' + list.length
  ];
  if (!list.length) lines.push('沒有已確認正選隊員申請夜間逗留。');
  list.forEach(function (r, i) { lines.push((i + 1) + '. ' + r.platoon + ' ' + r.rank + ' ' + r.name + ' ' + r.cas_no); });
  return { body: lines.join('\n'), payload: list.map(reportPerson_) };
}
function buildParkingReport_(op, regs) {
  var list = regs.filter(function (r) { return r.status === 'confirmed' && r.parking === 'Y'; }).sort(sortRoll_);
  var lines = [
    '泊車申請報告',
    '行動：' + op.title,
    '日期：' + str_(op.date),
    str_(op.parking_provided) === 'N' ? '安排：不提供總部泊車申請' : '安排：提供總部泊車申請',
    '申請人數：' + list.length
  ];
  if (!list.length) lines.push('沒有已確認正選隊員申請泊車。');
  list.forEach(function (r, i) {
    lines.push((i + 1) + '. ' + r.platoon + ' ' + r.rank + ' ' + r.name + ' ' + r.cas_no + '　' + (r.vehicle_no || '') + (r.vehicle_type ? '（' + r.vehicle_type + '）' : '') + (r.contact_phone ? '　' + r.contact_phone : ''));
  });
  return { body: lines.join('\n'), payload: list.map(reportPerson_) };
}

function noticesTable_() {
  try { return readTable_('Notices'); } catch (e) { return []; }
}
function findNotice_(opId, kind) {
  return noticesTable_().filter(function (n) { return n.op_id === opId && n.kind === kind; })[0] || null;
}
function upsertNotice_(op, kind, body, payload, by) {
  var existing = findNotice_(op.id, kind);
  var ts = now_();
  var rec = {
    id: existing ? existing.id : ('NT' + uuid_().slice(0, 8).toUpperCase()),
    op_id: op.id,
    kind: kind,
    title: NOTICE_KINDS[kind] || kind,
    body: body || '',
    payload: payload ? JSON.stringify(payload) : '',
    generated_at: existing ? existing.generated_at : ts,
    generated_by: existing ? existing.generated_by : (by || ''),
    updated_at: ts
  };
  if (!existing) append_('Notices', rec);
  else update_('Notices', existing._row, rec);
  return rec;
}
function stampOp_(op, fields) {
  var cur = findOp_(op.id);
  Object.keys(fields).forEach(function (k) { cur[k] = fields[k]; });
  update_('Operations', cur._row, cur);
}

/** 行動生成時自動生成招募通知；其後修改行動資料時同步內容，但不改首次生成時間。已取消不生成。 */
function generateRecruitNotice_(op, by) {
  if (!op || op.status === 'cancelled') return null;
  var existing = findNotice_(op.id, 'recruit');
  var saved = upsertNotice_(op, 'recruit', buildRecruitNotice_(op), null, by);
  if (!op.notice_recruit_at) stampOp_(op, { notice_recruit_at: saved.generated_at });
  if (!existing) log_(by || 'system', 'noticeRecruit', op.id);
  return saved;
}

/** 確認最終名單時生成確認通知＋夜間逗留／泊車報告；再次確認或確認後修改時同步。 */
function syncConfirmArtifacts_(op, by) {
  if (!op || op.status === 'cancelled' || !op.confirmed_at) return;
  var regs = opRegs_(op.id);
  var ov = buildOvernightReport_(op, regs);
  var pk = buildParkingReport_(op, regs);
  var c = upsertNotice_(op, 'confirm', buildConfirmNotice_(op, regs), null, by);
  upsertNotice_(op, 'overnight', ov.body, ov.payload, by);
  upsertNotice_(op, 'parking', pk.body, pk.payload, by);
  stampOp_(op, { notice_confirm_at: c.generated_at, reports_at: now_() });
  log_(by || 'system', 'noticeConfirm', op.id);
}

function reminderDue_(op) {
  if (!op || op.status === 'cancelled') return false;
  if (str_(op.notice_reminder_at) || findNotice_(op.id, 'reminder')) return false;
  var h = hoursUntilMuster_(op);
  return h > 0 && h <= 48;
}
function generateReminderNotice_(op, by) {
  if (!reminderDue_(op)) return null;
  var saved = upsertNotice_(op, 'reminder', buildReminderNotice_(op, opRegs_(op.id)), null, by || 'system');
  stampOp_(op, { notice_reminder_at: saved.generated_at });
  log_(by || 'system', 'noticeReminder', op.id);
  return saved;
}
function generateRemindersDue_() {
  var ops = readTable_('Operations').filter(reminderDue_);
  if (!ops.length) return 0;
  withLock_(function () {
    ops.forEach(function (o) {
      generateReminderNotice_(findOp_(o.id), 'system');
    });
  });
  return ops.length;
}

function canSeeNotices_(s, op) {
  if (!s || !s.admin) return false;
  return isCommander_(s) || isPlatoonOfficer_(s) || isOpCommander_(s, op);
}

function noticeOut_(n) {
  var payload = null;
  if (str_(n.payload)) {
    try { payload = JSON.parse(n.payload); } catch (e) { payload = null; }
  }
  return {
    id: n.id, op_id: n.op_id, kind: n.kind, title: n.title, body: n.body,
    payload: payload, generated_at: n.generated_at, generated_by: n.generated_by, updated_at: n.updated_at
  };
}

function adminListNotices_(s, opId) {
  var op = findOp_(opId);
  if (!canSeeNotices_(s, op)) throw new Error('沒有權限檢視此行動的通知及報告');
  if (op.status !== 'cancelled') {
    if (!findNotice_(op.id, 'recruit')) generateRecruitNotice_(op, 'system');
    generateReminderNotice_(findOp_(op.id), 'system');
    op = findOp_(op.id);
    if (op.confirmed_at && !findNotice_(op.id, 'confirm')) syncConfirmArtifacts_(op, 'system');
  }
  var order = ['recruit', 'confirm', 'reminder', 'overnight', 'parking'];
  var list = noticesTable_().filter(function (n) { return n.op_id === opId; }).map(noticeOut_);
  list.sort(function (a, b) { return order.indexOf(a.kind) - order.indexOf(b.kind); });
  return { op_id: opId, cancelled: op.status === 'cancelled', notices: list };
}
