// 示範模式 Demo mode：未設定 Apps Script URL 時，在瀏覽器內以虛構資料運行同一套後台邏輯。
import code from '../../apps-script/Code.gs?raw';
import { loadGas } from './gasShim.js';

const H = {
  Members: ['cas_no', 'name', 'rank', 'title', 'platoon', 'gender', 'pin', 'role', 'admin_password', 'active', 'qualifications'],
};

function addDays(n: number) {
  const d = new Date(Date.now() + 8 * 3600e3 + n * 86400e3);
  return d.toISOString().slice(0, 10);
}

/** 首次用 Title 登入後設 6 位秘碼，回傳 token */
function loginWithTitle(gas: ReturnType<typeof loadGas>, cas: string, title: string, pin = '258013') {
  const r = gas.call({ action: 'login', login_id: cas, password: title });
  if (!r.ok) return null;
  if (r.data?.user?.must_set_pin) {
    const s = gas.call({ action: 'setPin', token: r.data.token, pin });
    if (!s.ok) return null;
  }
  return r.data.token as string;
}

export function createDemoBackend() {
  const store: Record<string, string[][]> = {};
  const gas = loadGas(code, store);
  gas.setup();
  // admin_password 欄留空（LG-08）；首次密碼用 Title；SSL 用 role=ssl 以便管理登入（LG-01 / PS-01）
  const fake: string[][] = [
    ['90000', '示範管理員', 'V', 'DC1', 'KB0', 'M', '', 'admin', '', 'Y', ''],
    ['90101', '陳大文', 'IV', 'PC-1', 'KB1', 'M', '', 'pc', '', 'Y', 'First Aid'],
    ['90102', '李小玲', 'II', 'DSL1-11', 'KB1', 'F', '', 'member', '', 'Y', ''],
    ['90201', '張志強', 'SIII', 'SSL-2', 'KB2', 'M', '', 'ssl', '', 'Y', 'Chain Saw'],
    ['90202', '黃美儀', 'I', 'M01-21', 'KB2', 'F', '', 'member', '', 'Y', ''],
    ['90301', '何家明', 'III', 'SL-31', 'KB3', 'M', '', 'member', '', 'Y', 'Flood Rescue'],
    ['90401', '周慧敏', 'II', 'DSL1-41', 'KB4', 'F', '', 'member', '', 'Y', 'First Aid'],
  ];
  store.Members = [H.Members, ...fake];
  const adminFirst = gas.call({ action: 'adminLogin', login_id: '90000', password: 'DC1' });
  if (!adminFirst.ok) throw new Error('demo admin login: ' + adminFirst.error);
  gas.call({ action: 'setPin', token: adminFirst.data.token, pin: '258013' });
  const admin = adminFirst.data.token;
  const base = {
    dress_code: '水樽、雨具、電筒', equipment: '', uniform: '短袖行動制服 Short-sleeve Operational Uniform', dress_extras: '反光衣 Reflective Vest',
    meal_mode: '總部訂飯 HQ Meal Order', meals: '19:00 派飯盒', rest_area: '', transport: '', transport_mode: '自行前往 Own Arrangement',
    parking: '可申請臨時泊車 Temporary Parking（名額有限）', parking_provided: 'Y', qualifications: '', status: 'open', remarks: '',
    allow_early_leave: 'Y', allow_late_arrival: 'Y', allow_self_arrive: 'Y',
  };
  const ops = [
    { ...base, title: '尖沙咀海濱煙花匯演人群管理', type: '人群管理 Crowd Management', date: addDays(5), date_end: addDays(5), muster_time: '17:00', op_start: '18:00', dismiss_time: '23:30',
      assembly_point: '尖沙咀民安隊集合點', location: '尖沙咀海濱長廊', manpower_total: '3+67', recruit_officers: '1', manpower: '12',
      home_team: 'KB1', kb_is_main: 'Y', q_kb0_main: '0', q_kb1_main: '6', q_kb1_reserve: '', q_kb2_main: '2', q_kb2_reserve: '1', q_kb3_main: '2', q_kb3_reserve: '1', q_kb4_main: '2', q_kb4_reserve: '1',
      oic: 'DC1 示範管理員', oic_cas: '90000', deputy: 'PC-1 陳大文', deputy_cas: '90101', third_ic: 'SSL-2 張志強', third_ic_cas: '90201',
      contact: 'DC1/KB 示範管理員', deadline: `${addDays(3)}T23:59` },
    { ...base, title: '颱風當值 Typhoon Standby（八號風球）', type: '颱風/惡劣天氣 Typhoon / Inclement Weather', date: addDays(9), date_end: addDays(10), muster_time: '08:00', op_start: '08:30', dismiss_time: '20:00',
      uniform: '長袖行動制服 Long-sleeve Operational Uniform', dress_extras: '頭盔 Helmet,反光衣 Reflective Vest', meal_mode: '外賣 Takeaway', transport_mode: '提供交通接送 Transport Provided',
      vehicle_driver: '黃志強', vehicle_phone: '91234567', vehicle_kind: '16座小巴', vehicle_plate: 'AB1234',
      overnight_allowed: 'Y', overnight_location: '九龍區總部休息室', overnight_from: '22:00', overnight_to: '07:00',
      assembly_point: '九龍區總部', location: '九龍區總部 / 機動支援', manpower_total: '2+40', recruit_officers: '1', manpower: '8',
      home_team: 'KB2', kb_is_main: 'N', q_kb0_main: '0', q_kb1_main: '2', q_kb1_reserve: '1', q_kb2_main: '2', q_kb2_reserve: '1', q_kb3_main: '2', q_kb3_reserve: '1', q_kb4_main: '2', q_kb4_reserve: '1',
      oic: 'PC-1 陳大文', oic_cas: '90101', deputy: 'SSL-2 張志強', deputy_cas: '90201', third_ic: '', third_ic_cas: '',
      contact: 'PC-1 陳大文', deadline: `${addDays(7)}T18:00` },
    { ...base, title: '西貢山嶺搜索支援', type: '山火/山嶺搜索 Hill Fire / Mountain Search', date: addDays(14), date_end: addDays(14), muster_time: '07:30', op_start: '08:00', dismiss_time: '18:00',
      uniform: '戶外制服 Outdoor Uniform', dress_extras: '水樽袋 Water Bottle Bag,皮手套 Leather Gloves', meal_mode: '自備 Self-provided', meals: '自備乾糧及 2L 飲用水', parking_provided: 'N',
      assembly_point: '西貢北潭涌停車場', location: '西貢東郊野公園', manpower_total: '20', recruit_officers: '0', manpower: '6',
      home_team: 'KB3', kb_is_main: 'Y', q_kb0_main: '0', q_kb1_main: '1', q_kb1_reserve: '1', q_kb2_main: '1', q_kb2_reserve: '1', q_kb3_main: '3', q_kb3_reserve: '', q_kb4_main: '1', q_kb4_reserve: '1',
      oic: 'DC1 示範管理員', oic_cas: '90000', deputy: '', deputy_cas: '', third_ic: '', third_ic_cas: '',
      contact: 'DC1/KB 示範管理員', deadline: `${addDays(12)}T20:00` },
  ];
  const saved = ops.map((op) => gas.call({ action: 'admin.saveOperation', token: admin, op }).data);
  const m1 = loginWithTitle(gas, '90101', 'PC-1');
  const m2 = loginWithTitle(gas, '90201', 'SSL-2');
  const m3 = loginWithTitle(gas, '90301', 'SL-31');
  if (m1) gas.call({ action: 'register', token: m1, op_id: saved[0].id, meal: true, meal_pref: '一般 Normal', parking: true, vehicle_no: 'AB1234', contact_phone: '91234567' });
  if (m2) gas.call({ action: 'register', token: m2, op_id: saved[0].id, meal: true, meal_pref: '素食 Vegetarian', early_leave: true });
  if (m3) gas.call({ action: 'register', token: m3, op_id: saved[0].id, meal: false });
  // Reset demo seed accounts back to first-time login state so Title works as advertised
  for (let i = 1; i < store.Members.length; i++) store.Members[i][6] = "";
  for (const t of [admin, m1, m2, m3]) if (t) gas.call({ action: "logout", token: t });
  return gas;
}
