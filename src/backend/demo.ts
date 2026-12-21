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
  // admin_password 欄留空（LG-08）；首次密碼用 Title；SSL 用 role=ssl 以便管理登入（LG-01）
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
    parking: '可申請臨時泊車 Temporary Parking（名額有限）', qualifications: '', approval: 'auto', status: 'open', remarks: '',
  };
  const ops = [
    { ...base, title: '尖沙咀海濱煙花匯演人群管理', type: '人群管理 Crowd Management', date: addDays(5), muster_time: '17:00', op_start: '18:00', dismiss_time: '23:30', deputy: 'PC-1 陳大文',
      assembly_point: '尖沙咀民安隊集合點', location: '尖沙咀海濱長廊', map_url: '', manpower: '12', q_kb1_main: '3', q_kb1_reserve: '1', q_kb2_main: '3', q_kb2_reserve: '1', q_kb3_main: '3', q_kb3_reserve: '1', q_kb4_main: '3', q_kb4_reserve: '1', shifts: '全更 Full,上半更 1st Half,下半更 2nd Half',
      oic: 'DC1', contact: 'DC1/KB 示範管理員', deadline: `${addDays(3)}T23:59` },
    { ...base, title: '颱風當值 Typhoon Standby（八號風球）', type: '颱風/惡劣天氣 Typhoon / Inclement Weather', date: addDays(9), muster_time: '08:00', op_start: '08:30', dismiss_time: '20:00', uniform: '長袖行動制服 Long-sleeve Operational Uniform', dress_extras: '頭盔 Helmet,反光衣 Reflective Vest', meal_mode: '外賣 Takeaway', transport_mode: '提供交通接送 Transport Provided', pickup_point: '九龍區總部', pickup_time: '07:45', vehicles: 'AB1234 / 司機 黃志強 / 9123 4567', overnight_allowed: 'Y', overnight_location: '九龍區總部休息室', overnight_from: '22:00', overnight_to: '07:00',
      assembly_point: '九龍區總部', location: '九龍區總部', map_url: '', manpower: '6', shifts: '日更 Day', meals: '提供早午晚膳',
      rest_area: '', oic: 'PC-1', contact: 'PC-1 陳大文', deadline: `${addDays(8)}T18:00`, approval: 'manual' },
  ];
  const saved = ops.map((op) => gas.call({ action: 'admin.saveOperation', token: admin, op }).data);
  const ty = saved[1];
  if (!ty?.id) console.warn('demo seed op', JSON.stringify(saved));
  if (ty?.id) {
    const reg = (cas: string, title: string, extra: Record<string, unknown>) => {
      const t = loginWithTitle(gas, cas, title);
      const r = t ? gas.call({ action: 'register', token: t, op_id: ty.id, shift: '日更 Day', ...extra }) : { ok: false, error: 'login' };
      if (!r.ok) console.warn('demo seed', cas, (r as { error?: string }).error);
    };
    reg('90201', 'SSL-2', { parking: true, vehicle_no: 'KB2021', vehicle_type: '私家車', contact_phone: '91230001', park_from: '07:30', park_to: '20:30', overnight: true });
    reg('90301', 'SL-31', { parking: true, vehicle_no: 'MC331', vehicle_type: '電單車', contact_phone: '61230002', park_from: '07:30', park_to: '20:30' });
    reg('90401', 'DSL1-41', { overnight: true });
  }
  return gas;
}
