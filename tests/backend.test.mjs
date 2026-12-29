import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadGas } from '../src/backend/gasShim.js';

const code = fs.readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8');

function freshGas() {
  const store = {};
  const g = loadGas(code, store);
  g.setup();
  return { g, store };
}

const ok = (r, msg) => {
  if (!r.ok) throw new Error(msg + ': ' + r.error);
  return r.data;
};
const bad = (r, msg, expectSubstr) => {
  if (r.ok) throw new Error('expected fail: ' + msg);
  if (expectSubstr && !String(r.error).includes(expectSubstr)) {
    throw new Error(`expected error for ${msg} to contain "${expectSubstr}", got "${r.error}"`);
  }
};

const PIN = '258013';
const PIN2 = '369147';

function hktIso(offsetHours) {
  const d = new Date(Date.now() + 8 * 3600e3 + offsetHours * 3600e3);
  return {
    date: d.toISOString().slice(0, 10),
    time: d.toISOString().slice(11, 16),
    dt: d.toISOString().slice(0, 16),
  };
}

function loginMember(g, cas, password, pin = PIN) {
  const r = ok(g.call({ action: 'login', login_id: cas, password }), 'login ' + cas);
  if (r.user.must_set_pin) ok(g.call({ action: 'setPin', token: r.token, pin }), 'setPin ' + cas);
  return r.token;
}

function loginAdmin(g, cas, password, pin = PIN) {
  const r = ok(g.call({ action: 'adminLogin', login_id: cas, password }), 'adminLogin ' + cas);
  if (r.user.must_set_pin) ok(g.call({ action: 'setPin', token: r.token, pin }), 'setPin admin ' + cas);
  return r.token;
}

/* ============================================================================
 * 1. Phase 1 & Phase 2 Regression Tests
 * ========================================================================== */
{
  const { g, store } = freshGas();
  store.Members.push(
    ['1', '管理', 'V', 'DC1', 'KB0', 'M', '', 'admin', 'oldplain', 'Y', ''],
    ['2', '甲', 'I', 'T2', 'KB1', 'M', '', 'member', '', 'Y', ''],
    ['7', 'PC甲', 'IV', 'PC-1', 'KB1', 'M', '', 'pc', '', 'Y', ''],
    ['8', 'SSL甲', 'SIII', 'SSL-2', 'KB2', 'M', '', 'ssl', '', 'Y', ''],
  );

  // Dual login & plaintext admin_password rejected
  bad(g.call({ action: 'adminLogin', login_id: '2', password: '2' }), 'member no manage');
  bad(g.call({ action: 'adminLogin', login_id: '1', password: 'oldplain' }), 'plaintext rejected');
  bad(g.call({ action: 'adminLogin', login_id: 'DC1', password: PIN }), 'title as id rejected');

  const aFirst = ok(g.call({ action: 'adminLogin', login_id: '1', password: '1' }), 'admin first');
  assert.equal(aFirst.user.must_set_pin, true);
  // Plaintext admin_password cleared on login (LG-08)
  const adminRow = store.Members.find((r) => r[0] === '1');
  assert.equal(adminRow[8], '');
  bad(g.call({ action: 'admin.listMembers', token: aFirst.token }), 'blocked before pin');
  bad(g.call({ action: 'setPin', token: aFirst.token, pin: '111111' }), 'weak same');
  bad(g.call({ action: 'setPin', token: aFirst.token, pin: '123456' }), 'weak seq');
  bad(g.call({ action: 'setPin', token: aFirst.token, pin: '12345' }), '5 digits');
  ok(g.call({ action: 'setPin', token: aFirst.token, pin: PIN }), 'admin setPin');
  assert.ok(adminRow[6].startsWith('h:'), 'pin must be salted hash');

  const A = ok(g.call({ action: 'adminLogin', login_id: '1', password: PIN }), 'admin pin login').token;
  const PC = loginAdmin(g, '7', '7');
  const SSL = loginAdmin(g, '8', '8');
  const M2 = loginMember(g, '2', '2');

  // Batch & single PIN reset: Commander ONLY (member / PC / SSL rejected; commander can reset self & officers)
  bad(g.call({ action: 'admin.resetPin', token: M2, cas_no: '2' }), 'member reset');
  bad(g.call({ action: 'admin.resetPin', token: PC, cas_no: '2' }), 'pc reset');
  bad(g.call({ action: 'admin.resetPin', token: SSL, cas_no: '2' }), 'ssl reset');
  const rst = ok(g.call({ action: 'admin.resetPin', token: A, cas_nos: ['1', '2', '8'] }), 'batch reset incl self');
  assert.equal(rst.reset, 3);
  const aRe = ok(g.call({ action: 'adminLogin', login_id: '1', password: '1' }), 're-login with CAS No. after reset');
  assert.equal(aRe.user.must_set_pin, true);
  ok(g.call({ action: 'setPin', token: aRe.token, pin: PIN2 }), 're-set pin');

  // Phase 2 checks: deadline required, KB0 quota
  const A2 = ok(g.call({ action: 'adminLogin', login_id: '1', password: PIN2 }), 'admin pin2').token;
  bad(g.call({ action: 'admin.saveOperation', token: A2, op: { title: 'NoDL', date: '2099-02-01' } }), 'deadline required');
  const baseOp = {
    title: 'P2', date: '2099-02-01', date_end: '2099-02-02', muster_time: '09:00', deadline: '2099-02-01T08:00',
    manpower: '20', home_team: 'KB1', kb_is_main: 'Y',
    q_kb0_main: '0', q_kb1_main: '10', q_kb2_main: '4', q_kb3_main: '3', q_kb4_main: '3',
    parking_provided: 'N', overnight_allowed: 'N',
  };
  ok(g.call({ action: 'admin.saveOperation', token: A2, op: baseOp }), 'save p2');
  bad(g.call({ action: 'admin.saveOperation', token: A2, op: { ...baseOp, q_kb0_main: '1' } }), 'kb0 breaks total');
  ok(g.call({ action: 'admin.saveOperation', token: A2, op: { ...baseOp, manpower: '21', q_kb0_main: '1' } }), 'kb0 in total');

  // All platoon quotas empty: reject creation and updates without changing saved data
  {
    const savedOp = ok(g.call({ action: 'admin.listOperations', token: A2 }), 'list operations for quota test')[0];
    const emptyQuota = {
      ...baseOp,
      q_kb0_main: '', q_kb1_main: '', q_kb1_reserve: '', q_kb2_main: '', q_kb2_reserve: '',
      q_kb3_main: '', q_kb3_reserve: '', q_kb4_main: '', q_kb4_reserve: '',
    };
    const before = JSON.stringify(store.Operations);
    const zeros = Object.fromEntries(Object.keys(emptyQuota).filter((k) => k.startsWith('q_')).map((k) => [k, 0]));
    const omitted = Object.fromEntries(Object.entries(baseOp).filter(([k]) => !k.startsWith('q_')));
    for (const candidate of [
      emptyQuota,
      { ...emptyQuota, q_kb1_main: '   ' },
      { ...emptyQuota, ...zeros },
      { ...emptyQuota, ...zeros, manpower: '2', q_kb0_main: '2' },
      omitted,
      { ...emptyQuota, id: savedOp.id },
    ]) {
      const result = g.call({ action: 'admin.saveOperation', token: A2, op: candidate });
      assert.equal(result.ok, false);
      assert.match(String(result.error), /不可全部留空/);
    }
    assert.equal(JSON.stringify(store.Operations), before);
  }

  // Login lockout after 5 failures
  for (let i = 0; i < 5; i++) g.call({ action: 'login', login_id: '2', password: 'WRONG' });
  bad(g.call({ action: 'login', login_id: '2', password: '2' }), 'locked', '15 分鐘');
}
console.log('Phase 1 & 2 tests OK');

/* ============================================================================
 * 2. Phase 3: Roles, OIC/2nd-IC/3rd-IC, 24h Lock, Not Recommended Tag, SSL
 * ========================================================================== */
{
  const { g, store } = freshGas();
  store.Members.push(
    ['10', '指揮官', 'V', 'DC1', 'KB0', 'M', '', 'admin', '', 'Y', ''],
    ['11', 'PC一', 'IV', 'PC-1', 'KB1', 'M', '', 'pc', '', 'Y', ''],
    ['12', 'SSL二', 'SIII', 'SSL-2', 'KB2', 'M', '', 'ssl', '', 'Y', ''],
    ['13', '普通隊員做3IC', 'III', 'SL-31', 'KB3', 'M', '', 'member', '', 'Y', ''],
    ['14', '隊員甲', 'I', 'M01-11', 'KB1', 'F', '', 'member', '', 'Y', ''],
  );

  const A = loginAdmin(g, '10', '10');
  const PC = loginAdmin(g, '11', '11');
  const SSL = loginAdmin(g, '12', '12');

  // Member 13 cannot adminLogin before being assigned as 3rd-IC
  bad(g.call({ action: 'adminLogin', login_id: '13', password: '13' }), 'unassigned member no manage');

  const far = hktIso(72); // 72 hours ahead (>24h, >48h)
  const opFar = ok(g.call({
    action: 'admin.saveOperation', token: A,
    op: {
      title: '遠期行動', date: far.date, muster_time: far.time, deadline: hktIso(48).dt,
      manpower: '4', home_team: 'KB1', kb_is_main: 'Y',
      q_kb0_main: '0', q_kb1_main: '2', q_kb2_main: '1', q_kb3_main: '1', q_kb4_main: '0',
      oic: 'PC-1 PC一', oic_cas: '11', deputy: 'SSL-2 SSL二', deputy_cas: '12', third_ic: 'SL-31 普通隊員做3IC', third_ic_cas: '13',
    },
  }), 'create far op');

  // Now member 13 (assigned as 3rd-IC) CAN log in to management portal and edit op!
  const IC3 = loginAdmin(g, '13', '13');
  const updatedBy3IC = ok(g.call({
    action: 'admin.saveOperation', token: IC3,
    op: { ...opFar, location: '3rd-IC 更新地點', oic: 'HACK', oic_cas: '14' },
  }), '3rd-IC edit op >24h');
  assert.equal(updatedBy3IC.location, '3rd-IC 更新地點');
  // Non-commander CANNOT change OIC/2nd-IC/3rd-IC assignment (CC-01)
  assert.equal(updatedBy3IC.oic_cas, '11');

  // Within 24h: 2nd-IC / 3rd-IC / OIC CANNOT edit op details (OC-03), shows 24h prompt
  const near20 = hktIso(20);
  const opNear = ok(g.call({
    action: 'admin.saveOperation', token: A,
    op: {
      title: '20小時後行動', date: near20.date, muster_time: near20.time, deadline: hktIso(10).dt,
      manpower: '4', home_team: 'KB1', kb_is_main: 'Y',
      q_kb0_main: '0', q_kb1_main: '2', q_kb2_main: '1', q_kb3_main: '1', q_kb4_main: '0',
      oic: 'PC-1 PC一', oic_cas: '11', deputy: 'SSL-2 SSL二', deputy_cas: '12', third_ic: 'SL-31 普通隊員做3IC', third_ic_cas: '13',
    },
  }), 'create near op');
  bad(g.call({ action: 'admin.saveOperation', token: PC, op: { ...opNear, location: 'fail' } }), 'OIC edit <24h', '24 小時');
  bad(g.call({ action: 'admin.saveOperation', token: SSL, op: { ...opNear, location: 'fail' } }), '2nd-IC edit <24h', '24 小時');
  bad(g.call({ action: 'admin.saveOperation', token: IC3, op: { ...opNear, location: 'fail' } }), '3rd-IC edit <24h', '24 小時');
  // Company commander CAN still edit
  ok(g.call({ action: 'admin.saveOperation', token: A, op: { ...opNear, location: '指揮官可改' } }), 'commander edit <24h');

  // SSL & 3rd-IC can view all regs, manually add, and tag 「不建議隊員參與」
  const added = ok(g.call({ action: 'admin.addRegistration', token: SSL, op_id: opFar.id, cas_no: '14' }), 'SSL manual add');
  assert.equal(added.status, 'registered');
  const tagged = ok(g.call({ action: 'admin.setNotRecommended', token: IC3, reg_id: added.id, flag: true }), '3rd-IC tag not recommended');
  assert.equal(tagged.not_recommended, 'Y');
  assert.equal(ok(g.call({ action: 'admin.listRegistrations', token: SSL, op_id: opFar.id }), 'SSL list regs').length, 1);
}
console.log('Phase 3 tests OK');

/* ============================================================================
 * 3. Phase 4: 4 Statuses, Main Cap, Unlimited Reserves, Pre-confirm Cancel,
 *    Member Edit (post-deadline / >48h / <=48h), Officer Proxy Cancel/Withdraw + In-App Notice
 * ========================================================================== */
{
  const { g, store } = freshGas();
  store.Members.push(
    ['100', 'OC', 'V', 'OC', 'KB0', 'M', '', 'admin', '', 'Y', ''],
    ['101', 'PC1', 'IV', 'PC-1', 'KB1', 'M', '', 'pc', '', 'Y', ''],
    ['102', '員一', 'I', 'M1', 'KB1', 'M', '', 'member', '', 'Y', ''],
    ['103', '員二', 'I', 'M2', 'KB2', 'M', '', 'member', '', 'Y', ''],
    ['104', '員三', 'I', 'M3', 'KB3', 'M', '', 'member', '', 'Y', ''],
    ['105', '員四', 'I', 'M4', 'KB4', 'M', '', 'member', '', 'Y', ''],
  );

  const A = loginAdmin(g, '100', '100');
  const PC = loginAdmin(g, '101', '101');
  const M1 = loginMember(g, '102', '102');
  const M2 = loginMember(g, '103', '103');
  const M3 = loginMember(g, '104', '104');
  const M4 = loginMember(g, '105', '105');
  const A_MEM = loginMember(g, '100', PIN);

  const far = hktIso(96);
  const op = ok(g.call({
    action: 'admin.saveOperation', token: A,
    op: {
      title: 'P4行動', date: far.date, muster_time: far.time, deadline: hktIso(72).dt,
      manpower: '2', recruit_officers: '1', home_team: 'KB1', kb_is_main: 'Y',
      q_kb0_main: '0', q_kb1_main: '1', q_kb2_main: '1', q_kb3_main: '0', q_kb4_main: '0',
      allow_early_leave: 'Y', parking_provided: 'Y', overnight_allowed: 'Y',
    },
  }), 'create p4 op');

  // KB0 officer registers (does not consume member cap of 2!)
  const rKb0 = ok(g.call({ action: 'register', token: A_MEM, op_id: op.id }), 'KB0 register');
  assert.equal(rKb0.status, 'registered');
  assert.equal(rKb0.reg_tier, 'kb0');

  // 4 members register for cap=2 -> first 2 main, next 2 reserve (unlimited reserves!), ALL show status='registered'
  const r1 = ok(g.call({ action: 'register', token: M1, op_id: op.id, meal: true }), 'm1 reg');
  const r2 = ok(g.call({ action: 'register', token: M2, op_id: op.id, meal: false }), 'm2 reg');
  const r3 = ok(g.call({ action: 'register', token: M3, op_id: op.id, meal: false }), 'm3 reg');
  const r4 = ok(g.call({ action: 'register', token: M4, op_id: op.id, meal: false }), 'm4 reg');
  assert.equal(r1.status, 'registered'); assert.equal(r1.reg_tier, 'main');
  assert.equal(r2.status, 'registered'); assert.equal(r2.reg_tier, 'main');
  assert.equal(r3.status, 'registered'); assert.equal(r3.reg_tier, 'reserve');
  assert.equal(r4.status, 'registered'); assert.equal(r4.reg_tier, 'reserve');

  // Member edits before deadline -> whatsapp_prompt = false
  const editBeforeDl = ok(g.call({ action: 'updateRegistration', token: M1, reg_id: r1.id, patch: { early_leave: true } }), 'edit before dl');
  assert.equal(editBeforeDl.whatsapp_prompt, false);
  assert.equal(editBeforeDl.reg.early_leave, 'Y');

  // Pre-confirm cancel (even after deadline!) -> no time limit, promotes r3 from reserve to main
  const opRow = store.Operations.find((r) => r[0] === op.id);
  const dlIdx = store.Operations[0].indexOf('deadline');
  opRow[dlIdx] = '2000-01-01T00:00'; // force past deadline

  // Member edits after deadline -> allowed, whatsapp_prompt = true
  const editAfterDl = ok(g.call({ action: 'updateRegistration', token: M2, reg_id: r2.id, patch: { meal: true } }), 'edit after dl');
  assert.equal(editAfterDl.whatsapp_prompt, true);

  // Member cancels before confirmation (past deadline) -> allowed!
  ok(g.call({ action: 'cancelRegistration', token: M1, reg_id: r1.id }), 'cancel before confirm');
  const afterCancel = ok(g.call({ action: 'admin.listRegistrations', token: PC, op_id: op.id }), 'list after cancel');
  assert.equal(afterCancel.find((x) => x.id === r3.id).reg_tier, 'main', 'r3 auto-promoted to main');

  // Officer proxy cancel before confirmation -> sets in-app notice visible in myRegistrations
  ok(g.call({ action: 'admin.cancelRegistration', token: PC, reg_id: r4.id }), 'PC proxy cancel r4');
  const m4Regs = ok(g.call({ action: 'myRegistrations', token: M4 }), 'm4 myRegs');
  assert.equal(m4Regs.length, 1);
  assert.ok(m4Regs[0].notice.includes('代取消報名'), 'm4 sees in-app proxy cancel notice');

  // Confirm roster (>48h ahead)
  const conf = ok(g.call({ action: 'admin.confirmRoster', token: A, op_id: op.id }), 'confirm p4');
  assert.equal(conf.confirmed_members, 2);

  // Post-confirm >48h member edit -> allowed + whatsapp_prompt = true
  const editPostConf = ok(g.call({ action: 'updateRegistration', token: M2, reg_id: r2.id, patch: { early_leave: true } }), 'edit post confirm >48h');
  assert.equal(editPostConf.whatsapp_prompt, true);

  // Post-confirm >48h officer proxy edit -> allowed
  ok(g.call({ action: 'admin.updateRegistration', token: PC, reg_id: r2.id, patch: { meal: false } }), 'PC proxy edit >48h');

  // Now move muster time to 30 hours from now (<= 48h!) -> member & officer edit/withdraw BLOCKED with WhatsApp prompt
  const near30 = hktIso(30);
  opRow[store.Operations[0].indexOf('date')] = near30.date;
  opRow[store.Operations[0].indexOf('muster_time')] = near30.time;
  bad(g.call({ action: 'updateRegistration', token: M2, reg_id: r2.id, patch: { meal: true } }), 'member edit <=48h', 'WhatsApp');
  bad(g.call({ action: 'withdraw', token: M2, reg_id: r2.id }), 'member withdraw <=48h', 'WhatsApp');
  bad(g.call({ action: 'admin.updateRegistration', token: PC, reg_id: r2.id, patch: { meal: true } }), 'officer edit <=48h', '48 小時');
  bad(g.call({ action: 'admin.withdrawRegistration', token: PC, reg_id: r2.id }), 'officer proxy withdraw <=48h', 'WhatsApp');
  bad(g.call({ action: 'admin.updateDraft', token: A, op_id: op.id, changes: { [r2.id]: 'waitlist' } }), 'commander adjust confirmed <=48h', '48 小時');
}
console.log('Phase 4 tests OK');

/* ============================================================================
 * 4. Phase 5: Roster Draft, Early Export Stops Registration, Backfill & 10% Floor
 *    Reserve Rotation (KB Main vs Support Friend Team), Post-Confirm Withdraw
 *    Auto-Backfill Draft, Insufficient Reserve Alert, KB0 Manual Pick, Manpower Shrink
 * ========================================================================== */
{
  const { g, store } = freshGas();
  // Create 1 commander + 1 KB0 officer + 16 members across KB1..KB4
  store.Members.push(
    ['200', 'DC1', 'V', 'DC1', 'KB0', 'M', '', 'admin', '', 'Y', ''],
    ['201', 'DC2', 'V', 'DC2', 'KB0', 'M', '', 'admin', '', 'Y', ''],
  );
  for (let p = 1; p <= 4; p++) {
    for (let i = 1; i <= 5; i++) {
      const cas = String(200 + p * 10 + i);
      store.Members.push([cas, `KB${p}員${i}`, 'I', `M${p}-${i}`, `KB${p}`, 'M', '', 'member', '', 'Y', '']);
    }
  }

  const A = loginAdmin(g, '200', '200');
  const KB0_M = loginMember(g, '201', '201');
  const far = hktIso(120);

  // ---- Case A: KB 為主隊, home_team = KB3, manpower = 10 -> reserveCap = floor(10*0.1) = 1 ----
  // mainFillOrder = [KB4, KB1, KB2], finalReserveOrder = [KB4, KB1, KB2] (KB3 excluded!)
  const opMain = ok(g.call({
    action: 'admin.saveOperation', token: A,
    op: {
      title: 'KB主隊測試', date: far.date, muster_time: far.time, deadline: hktIso(96).dt,
      manpower: '10', home_team: 'KB3', kb_is_main: 'Y',
      q_kb0_main: '1', q_kb1_main: '2', q_kb2_main: '1', q_kb3_main: '5', q_kb4_main: '1',
    },
  }), 'create KB main op');

  // Register KB0 officer + 14 members (first 10 main, next 4 reserves: KB3, KB4, KB1, KB2)
  const rKb0 = ok(g.call({ action: 'register', token: KB0_M, op_id: opMain.id }), 'kb0 reg');
  const regIds = [];
  const seqMain = ['211', '212', '221', '222', '231', '232', '233', '241', '242', '243']; // 10 main
  const seqRes = ['234', '244', '213', '223']; // reserves: KB3, KB4, KB1, KB2
  for (const cas of [...seqMain, ...seqRes]) {
    const m = store.Members.find((x) => x[0] === cas);
    const tok = loginMember(g, cas, cas);
    regIds.push(ok(g.call({ action: 'register', token: tok, op_id: opMain.id }), 'reg ' + cas));
  }

  // Early export immediately stops registration!
  const draftA = ok(g.call({ action: 'admin.generateDraft', token: A, op_id: opMain.id }), 'early draft A');
  assert.deepEqual(draftA.main_fill_order, ['KB4', 'KB1', 'KB2']);
  assert.deepEqual(draftA.final_reserve_order, ['KB4', 'KB1', 'KB2']);
  assert.equal(draftA.reserve_cap, 1);
  assert.equal(draftA.main_count, 10);
  assert.equal(draftA.reserve_count, 1);
  // Both member register and officer manual add MUST fail after early export!
  const extraTok = loginMember(g, '214', '214');
  bad(g.call({ action: 'register', token: extraTok, op_id: opMain.id }), 'member reg after early export');
  bad(g.call({ action: 'admin.addRegistration', token: A, op_id: opMain.id, cas_no: '214' }), 'officer add after early export');

  // Verify final reserve picked KB4 (244) first, NOT KB3 (234), and others are rejected (未能入選), and KB0 is unselected until commander picks
  const regsA = ok(g.call({ action: 'admin.listRegistrations', token: A, op_id: opMain.id }), 'regsA');
  assert.equal(regsA.find((r) => r.cas_no === '244').draft_status, 'waitlist', 'KB4 gets the 1 final reserve slot');
  assert.equal(regsA.find((r) => r.cas_no === '234').draft_status, 'rejected', 'KB3 excluded from reserve when KB is main');
  assert.equal(regsA.find((r) => r.cas_no === '213').draft_status, 'rejected', 'excess reserve is 未能入選');
  assert.equal(regsA.find((r) => r.id === rKb0.id).draft_status, 'rejected', 'KB0 not auto-confirmed');

  // Before confirmation, members STILL see status='registered'
  assert.equal(regsA.find((r) => r.cas_no === '244').status, 'registered');

  // Commander manually selects KB0 officer and confirms!
  ok(g.call({ action: 'admin.updateDraft', token: A, op_id: opMain.id, changes: { [rKb0.id]: 'confirmed' } }), 'commander picks KB0');
  const confA = ok(g.call({ action: 'admin.confirmRoster', token: A, op_id: opMain.id }), 'confirm A');
  assert.equal(confA.confirmed_members, 10);
  assert.equal(confA.confirmed_kb0, 1);
  assert.equal(confA.need_support_alert, false);

  // Post-confirmation withdrawal (>48h) auto-backfills into draft WITHOUT changing other members' visible status until re-confirm!
  const m211Tok = loginMember(g, '211', PIN);
  const r211 = regsA.find((r) => r.cas_no === '211');
  ok(g.call({ action: 'withdraw', token: m211Tok, reg_id: r211.id }), 'm211 withdraw post-confirm');
  const regsAfterW = ok(g.call({ action: 'admin.listRegistrations', token: A, op_id: opMain.id }), 'regs after withdraw');
  const r244AfterW = regsAfterW.find((r) => r.cas_no === '244');
  assert.equal(r244AfterW.draft_status, 'confirmed', 'KB4 reserve auto-backfilled into draft');
  assert.equal(r244AfterW.status, 'waitlist', 'visible status unchanged until commander re-confirms (MB-07)');
  // Commander re-confirms -> now 244 becomes confirmed!
  ok(g.call({ action: 'admin.confirmRoster', token: A, op_id: opMain.id }), 're-confirm after backfill');
  const regsAfterReconf = ok(g.call({ action: 'admin.listRegistrations', token: A, op_id: opMain.id }), 'regs after reconfirm');
  assert.equal(regsAfterReconf.find((r) => r.cas_no === '244').status, 'confirmed');

  // ---- Case B: 支援友隊 (kb_is_main = 'N', home_team = KB3), manpower = 20 -> reserveCap = 2 ----
  // mainFillOrder = [KB4, KB1, KB2, KB3], finalReserveOrder = [KB3, KB4, KB1, KB2] (starts at KB3!)
  // Test insufficient reserve shortfall alert too!
  const opSup = ok(g.call({
    action: 'admin.saveOperation', token: A,
    op: {
      title: '支援友隊測試', date: far.date, muster_time: far.time, deadline: hktIso(96).dt,
      manpower: '20', home_team: 'KB3', kb_is_main: 'N',
      q_kb0_main: '0', q_kb1_main: '5', q_kb2_main: '5', q_kb3_main: '5', q_kb4_main: '5',
    },
  }), 'create support op');
  // Only 3 members register for manpower=20 -> shortfall = 17!
  for (const cas of ['231', '241', '211']) {
    ok(g.call({ action: 'register', token: loginMember(g, cas, PIN), op_id: opSup.id }), 'reg sup ' + cas);
  }
  const draftB = ok(g.call({ action: 'admin.generateDraft', token: A, op_id: opSup.id }), 'draft B');
  assert.deepEqual(draftB.main_fill_order, ['KB4', 'KB1', 'KB2', 'KB3']);
  assert.deepEqual(draftB.final_reserve_order, ['KB3', 'KB4', 'KB1', 'KB2']);
  const confB = ok(g.call({ action: 'admin.confirmRoster', token: A, op_id: opSup.id }), 'confirm B shortfall');
  assert.equal(confB.shortfall, 17);
  assert.equal(confB.need_support_alert, true);
  assert.ok(confB.alert_message.includes('請求友隊支援'));

  // ---- Case C: Auto-draft at deadline (does NOT auto-confirm) ----
  const opAuto = ok(g.call({
    action: 'admin.saveOperation', token: A,
    op: {
      title: '自動草稿測試', date: far.date, muster_time: far.time, deadline: hktIso(48).dt,
      manpower: '4', home_team: 'KB1', kb_is_main: 'Y',
      q_kb0_main: '0', q_kb1_main: '2', q_kb2_main: '1', q_kb3_main: '1', q_kb4_main: '0',
    },
  }), 'create auto op');
  const opAutoRow = store.Operations.find((r) => r[0] === opAuto.id);
  opAutoRow[store.Operations[0].indexOf('deadline')] = '2000-01-01T00:00';
  ok(g.call({ action: 'admin.listOperations', token: A }), 'trigger finalizeDue');
  const autoAfter = ok(g.call({ action: 'admin.listOperations', token: A }), 'check auto').find((o) => o.id === opAuto.id);
  assert.equal(autoAfter.status, 'closed');
  assert.equal(autoAfter.roster_stage, 'draft');
  assert.equal(autoAfter.draft_by, 'system');
  assert.equal(autoAfter.confirmed_at, '');

  // ---- Case D: Round-robin reserve rotation skipping empty platoon & manpower shrink (CC-27 / v3.4) ----
  const opShrink = ok(g.call({
    action: 'admin.saveOperation', token: A,
    op: {
      title: '縮減實力及跳隊輪流測試', date: far.date, muster_time: far.time, deadline: hktIso(96).dt,
      manpower: '10', home_team: 'KB3', kb_is_main: 'N',
      q_kb0_main: '0', q_kb1_main: '3', q_kb2_main: '2', q_kb3_main: '3', q_kb4_main: '2',
    },
  }), 'create shrink op');
  // Register 4 members (KB1, KB2, KB3, KB1) - KB4 has 0 reserves
  for (const cas of ['211', '221', '231', '212']) {
    ok(g.call({ action: 'register', token: loginMember(g, cas, PIN), op_id: opShrink.id }), 'reg shrink ' + cas);
  }
  // Shrink manpower from 10 to 2 -> first 2 (211, 221) become main, next 2 (231, 212) become reserve!
  ok(g.call({
    action: 'admin.saveOperation', token: A,
    op: { ...opShrink, manpower: '2', q_kb1_main: '1', q_kb2_main: '1', q_kb3_main: '', q_kb4_main: '' },
  }), 'shrink manpower to 2');
  const shrinkRegs = ok(g.call({ action: 'admin.listRegistrations', token: A, op_id: opShrink.id }), 'shrink regs');
  assert.equal(shrinkRegs.find((r) => r.cas_no === '211').reg_tier, 'main');
  assert.equal(shrinkRegs.find((r) => r.cas_no === '221').reg_tier, 'main');
  assert.equal(shrinkRegs.find((r) => r.cas_no === '231').reg_tier, 'reserve');
  assert.equal(shrinkRegs.find((r) => r.cas_no === '212').reg_tier, 'reserve');
}
console.log('Phase 5 tests OK');

/* ============================================================================
 * 5. Phase 6: Cancel Operation (Hides from Member Login incl. Officers),
 *    Stops All Actions, Removed Features (Delete Op/Reg, Report Data)
 * ========================================================================== */
{
  const { g, store } = freshGas();
  store.Members.push(
    ['300', 'OC', 'V', 'OC', 'KB0', 'M', '', 'admin', '', 'Y', ''],
    ['301', 'PC1', 'IV', 'PC-1', 'KB1', 'M', '', 'pc', '', 'Y', ''],
    ['302', '員一', 'I', 'M1', 'KB1', 'M', '', 'member', '', 'Y', ''],
  );
  const A = loginAdmin(g, '300', '300');
  const PC_ADMIN = loginAdmin(g, '301', '301');
  const PC_MEM = loginMember(g, '301', PIN);
  const M1 = loginMember(g, '302', '302');

  const far = hktIso(96);
  const op = ok(g.call({
    action: 'admin.saveOperation', token: A,
    op: {
      title: '將取消行動', date: far.date, muster_time: far.time, deadline: hktIso(72).dt,
      manpower: '4', home_team: 'KB1', kb_is_main: 'Y',
      q_kb0_main: '0', q_kb1_main: '2', q_kb2_main: '1', q_kb3_main: '1', q_kb4_main: '0',
    },
  }), 'create cancel op');

  const rM1 = ok(g.call({ action: 'register', token: M1, op_id: op.id }), 'm1 reg');
  ok(g.call({ action: 'register', token: PC_MEM, op_id: op.id }), 'pc reg as member');

  // Removed actions must fail (Phase 6)
  bad(g.call({ action: 'admin.deleteOperation', token: A, op_id: op.id, confirm: 'Delete' }), 'deleteOperation removed');
  bad(g.call({ action: 'admin.deleteRegistration', token: A, reg_id: rM1.id, confirm: 'Delete' }), 'deleteRegistration removed');
  bad(g.call({ action: 'admin.reportData', token: A }), 'reportData removed');

  // Cancel operation (Commander only)
  bad(g.call({ action: 'admin.cancelOperation', token: PC_ADMIN, op_id: op.id }), 'PC cannot cancel op');
  ok(g.call({ action: 'admin.cancelOperation', token: A, op_id: op.id }), 'Commander cancels op');

  // Hidden from member login AND officer logged in via 報名登入 (listOperations + myRegistrations)
  assert.equal(ok(g.call({ action: 'listOperations', token: M1 }), 'm1 ops').length, 0);
  assert.equal(ok(g.call({ action: 'myRegistrations', token: M1 }), 'm1 myRegs').length, 0);
  assert.equal(ok(g.call({ action: 'listOperations', token: PC_MEM }), 'pc member ops').length, 0);
  assert.equal(ok(g.call({ action: 'myRegistrations', token: PC_MEM }), 'pc member myRegs').length, 0);

  // Still visible in management login (both op and all registrations kept!)
  const adminOps = ok(g.call({ action: 'admin.listOperations', token: PC_ADMIN }), 'admin ops');
  assert.equal(adminOps.find((o) => o.id === op.id).status, 'cancelled');
  assert.equal(ok(g.call({ action: 'admin.listRegistrations', token: PC_ADMIN, op_id: op.id }), 'admin regs').length, 2);

  // All actions on cancelled op are stopped!
  bad(g.call({ action: 'updateRegistration', token: M1, reg_id: rM1.id, patch: { meal: true } }), 'member edit cancelled', '已取消');
  bad(g.call({ action: 'cancelRegistration', token: M1, reg_id: rM1.id }), 'member cancel on cancelled', '已取消');
  bad(g.call({ action: 'admin.saveOperation', token: A, op: { ...op, title: '改名' } }), 'edit cancelled op', '已取消');
  bad(g.call({ action: 'admin.addRegistration', token: A, op_id: op.id, cas_no: '300' }), 'add reg cancelled', '已取消');
  bad(g.call({ action: 'admin.generateDraft', token: A, op_id: op.id }), 'draft cancelled', '已取消');
  bad(g.call({ action: 'admin.confirmRoster', token: A, op_id: op.id }), 'confirm cancelled', '已取消');
}
console.log('Phase 6 tests OK');
console.log('ALL BACKEND TESTS (PHASES 1-6) PASSED');

/* ============================================================================
 * 6. Phase 7: auto notices & reports
 * ========================================================================== */
{
  const { g, store } = freshGas();
  store.Members.push(
    ['400', 'OC', 'V', 'OC', 'KB0', 'M', '', 'admin', '', 'Y', ''],
    ['401', 'PC1', 'IV', 'PC-1', 'KB1', 'M', '', 'pc', '', 'Y', ''],
    ['402', 'SSL2', 'SIII', 'SSL-2', 'KB2', 'M', '', 'ssl', '', 'Y', ''],
    ['403', '三IC', 'III', 'SL-31', 'KB3', 'M', '', 'member', '', 'Y', ''],
    ['404', '二IC', 'II', 'DSL-41', 'KB4', 'F', '', 'member', '', 'Y', ''],
    ['405', '隊員', 'I', 'M1', 'KB1', 'M', '', 'member', '', 'Y', ''],
    ['406', '隊員乙', 'I', 'M2', 'KB2', 'F', '', 'member', '', 'Y', ''],
  );
  const A = loginAdmin(g, '400', '400');
  const PC = loginAdmin(g, '401', '401');
  const SSL = loginAdmin(g, '402', '402');
  const M = loginMember(g, '405', '405');
  const M2 = loginMember(g, '406', '406');
  const PC_AS_MEMBER = loginMember(g, '401', PIN);

  const far = hktIso(120);
  const op = ok(g.call({
    action: 'admin.saveOperation', token: A,
    op: {
      title: '第7期招募測試', date: far.date, muster_time: '09:00', deadline: hktIso(96).dt,
      manpower: '4', recruit_officers: '1', home_team: 'KB1', kb_is_main: 'Y',
      q_kb0_main: '0', q_kb1_main: '2', q_kb2_main: '1', q_kb3_main: '1', q_kb4_main: '0',
      oic: 'SL-31 三IC', oic_cas: '403', deputy: 'DSL-41 二IC', deputy_cas: '404',
      parking_provided: 'Y', overnight_allowed: 'Y', overnight_location: '總部休息室',
      assembly_point: '九龍區總部',
    },
  }), 'create op phase7');

  const noticesOf = (token, opId) => ok(g.call({ action: 'admin.listNotices', token, op_id: opId }), 'list notices ' + opId).notices;
  const kind = (list, k) => list.find((n) => n.kind === k);

  const created = noticesOf(A, op.id);
  assert.ok(kind(created, 'recruit'), 'recruit notice generated on create');
  assert.ok(kind(created, 'recruit').body.includes('第7期招募測試'));
  assert.ok(kind(created, 'recruit').body.includes('報名截止'));
  assert.equal(kind(created, 'confirm'), undefined);
  assert.equal(kind(created, 'reminder'), undefined);
  assert.ok(store.Notices && store.Notices.length >= 2, 'Notices sheet exists');
  const recruitAt = kind(created, 'recruit').generated_at;

  // permissions: PC, SSL, OIC, 2nd-IC can view; ordinary member and 報名登入 blocked
  assert.ok(kind(noticesOf(PC, op.id), 'recruit'));
  assert.ok(kind(noticesOf(SSL, op.id), 'recruit'));
  const OIC = loginAdmin(g, '403', '403');
  const IC2 = loginAdmin(g, '404', '404');
  assert.ok(kind(noticesOf(OIC, op.id), 'recruit'));
  assert.ok(kind(noticesOf(IC2, op.id), 'recruit'));
  bad(g.call({ action: 'admin.listNotices', token: M, op_id: op.id }), 'member blocked', '後台');
  bad(g.call({ action: 'admin.listNotices', token: PC_AS_MEMBER, op_id: op.id }), 'pc via member login blocked', '後台');

  // assigned commander cannot see another operation they are not assigned to
  const other = ok(g.call({
    action: 'admin.saveOperation', token: A,
    op: {
      title: '另一行動', date: far.date, muster_time: '10:00', deadline: hktIso(96).dt,
      manpower: '4', home_team: 'KB1', kb_is_main: 'Y',
      q_kb0_main: '0', q_kb1_main: '2', q_kb2_main: '1', q_kb3_main: '1', q_kb4_main: '0',
    },
  }), 'other op');
  bad(g.call({ action: 'admin.listNotices', token: OIC, op_id: other.id }), 'oic other op blocked', '沒有權限');
  assert.ok(kind(noticesOf(PC, other.id), 'recruit'));

  // confirm generates confirmation notice + reports
  const r1 = ok(g.call({ action: 'register', token: M, op_id: op.id, overnight: true, parking: true, vehicle_no: 'AB1234', contact_phone: '91234567' }), 'm reg');
  ok(g.call({ action: 'register', token: M2, op_id: op.id }), 'm2 reg');
  ok(g.call({ action: 'admin.confirmRoster', token: A, op_id: op.id }), 'confirm');
  const afterConfirm = noticesOf(A, op.id);
  assert.ok(kind(afterConfirm, 'confirm'), 'confirm notice');
  assert.ok(kind(afterConfirm, 'confirm').body.includes('人員名單'));
  assert.ok(kind(afterConfirm, 'overnight'), 'overnight report');
  assert.ok(kind(afterConfirm, 'parking'), 'parking report');
  assert.ok(kind(afterConfirm, 'overnight').body.includes('夜間逗留'));
  assert.ok(Array.isArray(kind(afterConfirm, 'overnight').payload));
  assert.equal(kind(afterConfirm, 'overnight').payload.length, 1);
  assert.equal(kind(afterConfirm, 'parking').payload.length, 1);
  assert.equal(kind(afterConfirm, 'recruit').generated_at, recruitAt, 'recruit generated once');

  // later option change after confirm (>48h) syncs reports
  ok(g.call({ action: 'updateRegistration', token: M, reg_id: r1.id, patch: { overnight: false, parking: false } }), 'member edit options');
  const synced = noticesOf(A, op.id);
  assert.equal(kind(synced, 'overnight').payload.length, 0, 'overnight report synced');
  assert.equal(kind(synced, 'parking').payload.length, 0, 'parking report synced');

  // 48h reminder: not generated when >48h
  assert.equal(kind(noticesOf(A, op.id), 'reminder'), undefined, 'no reminder >48h');

  const opRow = store.Operations.find((r) => r[0] === op.id);
  const dateIdx = store.Operations[0].indexOf('date');
  const musterIdx = store.Operations[0].indexOf('muster_time');
  const near = hktIso(30);
  opRow[dateIdx] = near.date;
  opRow[musterIdx] = near.time;
  ok(g.call({ action: 'admin.listOperations', token: A }), 'read ops triggers reminder');
  const reminded = noticesOf(A, op.id);
  assert.ok(kind(reminded, 'reminder'), 'reminder generated within 48h on read');
  assert.ok(kind(reminded, 'reminder').body.includes('提示'));
  const remAt = kind(reminded, 'reminder').generated_at;
  const remCount = store.Notices.filter((row) => row[1] === op.id && row[2] === 'reminder').length;
  assert.equal(remCount, 1);
  ok(g.call({ action: 'me', token: A }), 'second read');
  const again = noticesOf(A, op.id);
  assert.equal(kind(again, 'reminder').generated_at, remAt, 'reminder not duplicated');
  assert.equal(store.Notices.filter((row) => row[1] === op.id && row[2] === 'reminder').length, 1);

  // past muster: do not generate
  const pastOp = ok(g.call({
    action: 'admin.saveOperation', token: A,
    op: {
      title: '已過集合', date: far.date, muster_time: '09:00', deadline: hktIso(96).dt,
      manpower: '4', home_team: 'KB1', kb_is_main: 'Y',
      q_kb0_main: '0', q_kb1_main: '2', q_kb2_main: '1', q_kb3_main: '1', q_kb4_main: '0',
    },
  }), 'past op');
  const pastRow = store.Operations.find((r) => r[0] === pastOp.id);
  const past = hktIso(-3);
  pastRow[dateIdx] = past.date;
  pastRow[musterIdx] = past.time;
  ok(g.call({ action: 'admin.listOperations', token: A }), 'read past');
  assert.equal(kind(noticesOf(A, pastOp.id), 'reminder'), undefined, 'no reminder after muster');

  // cancelled within 48h: do not generate reminder
  const cancelOp = ok(g.call({
    action: 'admin.saveOperation', token: A,
    op: {
      title: '取消不生成提醒', date: far.date, muster_time: '09:00', deadline: hktIso(96).dt,
      manpower: '4', home_team: 'KB1', kb_is_main: 'Y',
      q_kb0_main: '0', q_kb1_main: '2', q_kb2_main: '1', q_kb3_main: '1', q_kb4_main: '0',
    },
  }), 'cancel target');
  ok(g.call({ action: 'admin.cancelOperation', token: A, op_id: cancelOp.id }), 'cancel');
  const cancelRow = store.Operations.find((r) => r[0] === cancelOp.id);
  cancelRow[dateIdx] = near.date;
  cancelRow[musterIdx] = near.time;
  ok(g.call({ action: 'admin.listOperations', token: A }), 'read cancelled');
  const cancelledNotices = noticesOf(A, cancelOp.id);
  assert.equal(kind(cancelledNotices, 'reminder'), undefined, 'cancelled no reminder');
  assert.ok(kind(cancelledNotices, 'recruit'), 'recruit created before cancel remains');

  // op created already within 48h still gets recruit, and reminder on next check if not cancelled
  const soon = hktIso(12);
  const soonOp = ok(g.call({
    action: 'admin.saveOperation', token: A,
    op: {
      title: '短期行動', date: soon.date, muster_time: soon.time, deadline: hktIso(6).dt,
      manpower: '4', home_team: 'KB2', kb_is_main: 'N',
      q_kb0_main: '0', q_kb1_main: '1', q_kb2_main: '1', q_kb3_main: '1', q_kb4_main: '1',
    },
  }), 'soon op');
  const soonNotices = noticesOf(SSL, soonOp.id);
  assert.ok(kind(soonNotices, 'recruit'));
  assert.ok(kind(soonNotices, 'reminder'), 'reminder for op already inside 48h');
}
console.log('Phase 7 tests OK');


/* ============================================================================
 * First login and PIN reset use CAS No. for registration and management login
 * ========================================================================== */
for (const action of ['login', 'adminLogin']) {
  const cas = action === 'login' ? '012345' : '123456';
  const other = '654321';
  const { g, store } = freshGas();
  store.Members.push(
    ['10', '指揮官', 'V', 'DC1', 'KB0', 'M', '', 'admin', '', 'Y', ''],
    [cas, '測試', 'IV', action === 'login' ? 'M01-11' : 'PC-1', 'KB1', 'F', '', action === 'login' ? 'member' : 'pc', '', 'Y', ''],
    [other, '另一人', 'I', 'M01-21', 'KB2', 'M', '', 'member', '', 'Y', ''],
  );
  const title = store.Members[2][3];
  const login = (password) => g.call({ action, login_id: cas, password });
  bad(login(title), action + ': title is not first password');
  bad(login(other), action + ': another member CAS is not first password');
  if (cas.startsWith('0')) bad(login(String(Number(cas))), action + ': leading zeros preserved');
  const first = ok(login(cas), action + ': CAS No. first password');
  assert.equal(first.user.must_set_pin, true);
  ok(g.call({ action: 'setPin', token: first.token, pin: PIN }), action + ': set PIN');

  for (const mode of ['login', action === 'login' ? 'login' : 'adminLogin']) {
    bad(g.call({ action: mode, login_id: cas, password: cas }), mode + ': CAS rejected after PIN set');
    bad(g.call({ action: mode, login_id: cas, password: title }), mode + ': title rejected after PIN set');
    const current = ok(g.call({ action: mode, login_id: cas, password: PIN }), mode + ': PIN accepted');
    assert.equal(current.user.must_set_pin, false);
  }

  const A = loginAdmin(g, '10', '10');
  ok(g.call({ action: 'admin.resetPin', token: A, cas_no: cas }), action + ': reset PIN');
  bad(login(PIN), action + ': old PIN rejected after reset');
  bad(login(title), action + ': title rejected after reset');
  const reset = ok(login(cas), action + ': CAS No. after reset');
  assert.equal(reset.user.must_set_pin, true);
  bad(g.call({ action: action === 'login' ? 'admin.listMembers' : 'admin.listMembers', token: reset.token }), action + ': reset session requires PIN');
  ok(g.call({ action: 'setPin', token: reset.token, pin: PIN2 }), action + ': set new PIN');
  bad(login(cas), action + ': CAS rejected after new PIN');
  ok(login(PIN2), action + ': new PIN accepted');
}
console.log('CAS No. first-login and reset tests OK');
