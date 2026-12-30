import { createDemoBackend } from './backend/demo';
import { getLang, toSimplified } from './i18n';

// Apps Script Web App URL（於 GitHub repo Settings > Variables 設定 VITE_API_URL，或直接填入）
export const API_URL: string = (import.meta.env.VITE_API_URL as string | undefined)?.trim() || 'https://script.google.com/macros/s/AKfycbzb16m8QdkH4I-uW7PeqMcsDqP-kzDGTQ5hWRViJCSDt-CalaC_kLEtwSEg2vby91xfwA/exec';
export const DEMO = !API_URL;

export type Role = 'member' | 'pc' | 'ssl' | 'admin';
export interface User {
  cas_no: string; name: string; rank: string; title: string; platoon: string; gender: string;
  role: Role; admin: boolean; qualifications: string; must_set_pin?: boolean;
}
export interface PlatoonCount { main: number; reserve: number }
export interface Counts {
  registered: number; confirmed: number; waitlist: number; rejected: number; total: number;
  by_platoon?: Record<string, PlatoonCount>;
}
export const QUOTA_PLATOONS = ['KB1', 'KB2', 'KB3', 'KB4'] as const;
export type QuotaKey = `q_${'kb1' | 'kb2' | 'kb3' | 'kb4'}_${'main' | 'reserve'}`;
export const qKey = (p: string, kind: 'main' | 'reserve') => `q_${p.toLowerCase()}_${kind}` as QuotaKey;
export const hasQuota = (op: Partial<Operation>) => QUOTA_PLATOONS.some((p) => Number(op[qKey(p, 'main')] || 0) > 0 || Number(op[qKey(p, 'reserve')] || 0) > 0);
export interface Operation {
  id: string; title: string; type: string; date: string; date_end: string; muster_time: string; dismiss_time: string;
  assembly_point: string; location: string; map_url: string; dress_code: string; equipment: string;
  meals: string; rest_area: string; transport: string; parking: string; manpower: string; manpower_total: string;
  recruit_officers: string; shifts: string;
  qualifications: string; oic: string; contact: string; deadline: string; approval: string; status: string;
  remarks: string; created_by?: string; created_at?: string;
  parking_location: string; overnight_allowed: string; overnight_location: string; overnight_from: string; overnight_to: string;
  q_kb0_main: string; q_kb1_main: string; q_kb1_reserve: string; q_kb2_main: string; q_kb2_reserve: string;
  q_kb3_main: string; q_kb3_reserve: string; q_kb4_main: string; q_kb4_reserve: string;
  reserve_order: string; finalized_at?: string; finalized_by?: string;
  op_start: string; deputy: string; third_ic: string; uniform: string; dress_extras: string; meal_mode: string;
  transport_mode: string; pickup_point: string; pickup_time: string; vehicles: string; stand_down?: string;
  home_team: string; kb_is_main: string;
  allow_early_leave: string; allow_late_arrival: string; allow_self_arrive: string;
  parking_provided: string;
  vehicle_driver: string; vehicle_phone: string; vehicle_kind: string; vehicle_plate: string;
  title_en?: string; location_en?: string; early_leave_time?: string;
  oic_cas: string; deputy_cas: string; third_ic_cas: string;
  roster_stage: '' | 'draft' | 'confirmed';
  draft_at?: string; draft_by?: string;
  confirmed_at?: string; confirmed_by?: string;
  is_op_commander?: boolean;
  counts?: Counts; my?: Registration | null; can_register?: boolean;
}
export interface Registration {
  id: string; op_id: string; cas_no: string; name: string; rank: string; title: string; platoon: string;
  shift: string; meal: string; meal_pref: string; parking: string; vehicle_no: string; transport: string;
  remarks: string; status: string; admin_remarks: string; created_at: string; updated_at: string;
  park_from: string; park_to: string; overnight: string;
  vehicle_type?: string; contact_phone?: string;
  early_leave?: string; late_arrival?: string; self_arrive?: string; early_leave_time?: string; late_arrival_time?: string;
  reg_tier?: 'main' | 'reserve' | 'kb0' | '';
  draft_status?: '' | 'confirmed' | 'waitlist' | 'rejected' | 'withdrawn';
  not_recommended?: string;
  not_recommended_by?: string;
  notice?: string;
  op?: Partial<Operation>;
}
export interface Member {
  cas_no: string; name: string; rank: string; title: string; platoon: string; gender: string;
  role: string; active: string; qualifications: string; pin_set?: boolean;
}
export interface DraftResult {
  op_id: string; draft_at: string; main_count: number; reserve_count: number; reserve_cap: number;
  manpower: number; shortfall: number;
  filled: { reg_id: string; cas_no: string; name: string; platoon: string }[];
  main_fill_order: string[]; final_reserve_order: string[];
}
export interface ConfirmRosterResult {
  op_id: string; confirmed_at: string; confirmed_members: number; confirmed_kb0: number;
  waitlist: number; rejected: number; manpower: number; shortfall: number;
  need_support_alert: boolean; alert_message: string;
}

let demo: ReturnType<typeof createDemoBackend> | null = null;
let token = '';
export const setToken = (t: string) => { token = t; };

export async function call<T = unknown>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  const body = { action, token, ...payload };
  let res: { ok: boolean; data?: T; error?: string };
  if (DEMO) {
    demo ??= createDemoBackend();
    await new Promise((r) => setTimeout(r, 150));
    res = demo.call(body);
  } else {
    let r: Response;
    try {
      r = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(body),
        redirect: 'follow',
      });
    } catch {
      throw new Error('未能連接伺服器，請檢查網絡 Network error');
    }
    res = await r.json();
  }
  if (!res.ok) throw new Error(res.error || '發生錯誤 Error');
  return res.data as T;
}

export const OP_TYPES = [
  '人群管理',
  '(颱風)陸上搶救',
  '(颱風)水災搶救',
  '(黑雨)水災搶救',
  '(火牌)恆常山火侯命',
  '特別山火/侯命',
  '恆常山徑巡邏',
  '緊急行動',
  '其他特別行動',
];

/** 四種隊員狀態（MB-09）：已報名／已確認正選／已確認後備／未能入選（另保留已退出／已取消報名作後台／通知顯示） */
export const STATUS_LABEL: Record<string, { zh: string; en: string; cls: string }> = {
  registered: { zh: '已報名', en: 'Registered', cls: 'bg-sky-50 text-sky-700 ring-sky-200' },
  confirmed: { zh: '已確認正選', en: 'Confirmed Main', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  waitlist: { zh: '已確認後備', en: 'Confirmed Reserve', cls: 'bg-amber-50 text-amber-800 ring-amber-200' },
  rejected: { zh: '未能入選', en: 'Not Selected', cls: 'bg-red-50 text-red-700 ring-red-200' },
  withdrawn: { zh: '已退出', en: 'Withdrawn', cls: 'bg-slate-100 text-slate-600 ring-slate-200' },
  cancelled: { zh: '已取消報名', en: 'Cancelled', cls: 'bg-slate-100 text-slate-500 ring-slate-200' },
};

export const DRAFT_STATUS_LABEL: Record<string, { zh: string; cls: string }> = {
  confirmed: { zh: '名單正選', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  waitlist: { zh: '名單後備', cls: 'bg-amber-50 text-amber-800 ring-amber-200' },
  rejected: { zh: '未能入選', cls: 'bg-red-50 text-red-700 ring-red-200' },
};

export const OP_STATUS: Record<string, { zh: string; cls: string }> = {
  open: { zh: '接受報名 Open', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  closed: { zh: '已截止報名 Closed', cls: 'bg-amber-50 text-amber-800 ring-amber-200' },
  completed: { zh: '已完成 Completed', cls: 'bg-slate-100 text-slate-600 ring-slate-200' },
  cancelled: { zh: '已取消 Cancelled', cls: 'bg-red-50 text-red-700 ring-red-200' },
};

export const PLATOONS = ['KB0', 'KB1', 'KB2', 'KB3', 'KB4'];

export const RANK_ORDER = ['VI', 'SV', 'V', 'SIV', 'IV', 'SIII', 'III', 'II', 'I'];
export function rankWeight(rank?: string) {
  const idx = RANK_ORDER.indexOf((rank || '').trim().toUpperCase());
  return idx < 0 ? 99 : idx;
}

/** 計算距離行動集合時間（香港時間 +08:00）尚餘小時數 */
export function hoursUntilMuster(op: Partial<Operation>): number {
  const d = (op.date || '').slice(0, 10);
  const t = (op.muster_time || '').slice(0, 5) || '00:00';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return Infinity;
  const ms = new Date(`${d}T${/^\d{2}:\d{2}$/.test(t) ? t : '00:00'}:00+08:00`).getTime();
  if (isNaN(ms)) return Infinity;
  return (ms - Date.now()) / 3600000;
}

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
export function fmtDate(d: string) {
  if (!d) return '';
  const dt = new Date(d.slice(0, 10) + 'T00:00:00');
  if (isNaN(dt.getTime())) return d;
  const w = WEEK[dt.getDay()];
  return getLang() === 'en' ? `${d.slice(0, 10)} (${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dt.getDay()]})` : `${d.slice(0, 10)}（${w}）`;
}
export const fmtDT = (s: string) => (s ? s.replace('T', ' ') : '');

export const parseOrder = (s?: string) => {
  const l = (s || '').toUpperCase().split(/[^A-Z0-9]+/).filter((p) => (QUOTA_PLATOONS as readonly string[]).includes(p));
  QUOTA_PLATOONS.forEach((p) => { if (!l.includes(p)) l.push(p); });
  return l.filter((p, i) => l.indexOf(p) === i);
};


/** 依介面語言顯示行動名稱／地點：英文用英文欄（未填則用中文）；簡體由繁體轉譯。 */
export function localizedPair(zhText?: string, enText?: string) {
  const zhv = (zhText || '').trim();
  const env = (enText || '').trim();
  const lang = getLang();
  if (lang === 'en') return env || zhv;
  if (lang === 'zh-Hans') return toSimplified(zhv || env);
  return zhv || env;
}
export const opTitle = (op: Partial<Operation>) => localizedPair(op.title, op.title_en);
export const opLocation = (op: Partial<Operation>) => localizedPair(op.location, op.location_en);

/** 將通知內文的中文名稱／地點換成目前語言版本。 */
export function localizeOpText(op: Partial<Operation>, text: string) {
  let s = text || '';
  const title = opTitle(op);
  const loc = opLocation(op);
  if (op.title && title && title !== op.title) s = s.split(op.title).join(title);
  const rawLoc = op.location || '';
  if (rawLoc && loc && loc !== rawLoc) s = s.split(rawLoc).join(loc);
  return s;
}

export function splitStrength(raw?: string) {
  const t = (raw || '').trim();
  const m = /^(\d+)\s*\+\s*(\d+)$/.exec(t);
  if (m) return { officers: m[1], members: m[2] };
  if (/^\d+$/.test(t)) return { officers: '0', members: String(Number(t)) };
  return { officers: '', members: '' };
}
export function joinStrength(officers: string, members: string) {
  const o = (officers || '').trim();
  const m = (members || '').trim();
  if (!o && !m) return '';
  return `${o === '' ? '0' : String(Math.floor(Number(o) || 0))}+${m === '' ? '0' : String(Math.floor(Number(m) || 0))}`;
}
/** 行動總實力顯示：長官為 0 時仍顯示 0+X。 */
export function fmtTotalStrength(raw?: string) {
  const t = (raw || '').trim();
  if (!t) return '';
  const p = splitStrength(t);
  if (!p.members && !p.officers) return t;
  return `${Number(p.officers || 0)}+${p.members}`;
}
/** 招募實力顯示：長官為 0 或未填時仍顯示 0+X。 */
export function fmtRecruitStrength(op: Partial<Operation>) {
  const members = String(op.manpower || '').trim();
  if (!members) return '';
  if (members.includes('+')) return fmtTotalStrength(members);
  if (members === '0') return '';
  const officers = String(op.recruit_officers || '').trim();
  return `${officers === '' ? 0 : Number(officers) || 0}+${members}`;
}

// 衣 Dress
export const UNIFORMS = [
  '長袖行動制服 Long-sleeve Operational Uniform',
  '短袖行動制服 Short-sleeve Operational Uniform',
  '戶外制服 Outdoor Uniform',
  'No.1 民安隊制服 No.1 CAS Uniform',
  '便服 Civilian Clothes',
];
export const DRESS_EXTRAS = [
  '皮鞋 Leather Shoes', '短靴 Ankle Boots', '長靴 Boots',
  '軟帽 Soft Cap', '太陽帽 Sun Hat', '頭盔 Helmet',
  '反光衣 Reflective Vest', '反光袖 Reflective Armband',
  '水樽袋 Water Bottle Bag', '藥糧袋 First Aid / Ration Pouch',
  '電筒 Torch', '肩燈 Shoulder Light', '風褸 Windbreaker',
  '皮手套 Leather Gloves',
];
/** 其他裝備分類：帽／鞋／腰間裝備／反光／個人裝備。沿用現有裝備項目，不另加目錄。 */
export const DRESS_EXTRA_GROUPS: { cat: string; items: string[] }[] = [
  { cat: '帽', items: ['軟帽 Soft Cap', '太陽帽 Sun Hat', '頭盔 Helmet'] },
  { cat: '鞋', items: ['皮鞋 Leather Shoes', '短靴 Ankle Boots', '長靴 Boots'] },
  { cat: '腰間裝備', items: ['水樽袋 Water Bottle Bag', '藥糧袋 First Aid / Ration Pouch'] },
  { cat: '反光', items: ['反光衣 Reflective Vest', '反光袖 Reflective Armband'] },
  { cat: '個人裝備', items: ['電筒 Torch', '肩燈 Shoulder Light', '風褸 Windbreaker', '皮手套 Leather Gloves'] },
];
export const TIME_TICK_OPTIONS = [
  { key: 'allow_early_leave', label: '早走 Early Leave' },
  { key: 'allow_late_arrival', label: '遲到 Late Arrival' },
  { key: 'allow_self_arrive', label: '自行到場 Self Arrive' },
] as const;
// 食 Meals
export const MEAL_SELF = '自備/自行外賣';
export const MEAL_HQ = '總部訂餐';
export const MEAL_MODES = [MEAL_SELF, MEAL_HQ];
/** 舊膳食選項對應到兩個新選項：自備、外賣 → 自備/自行外賣；總部訂飯 → 總部訂餐。 */
export function normalizeMealMode(mode?: string) {
  const m = (mode || '').trim();
  if (!m) return '';
  if (m === MEAL_SELF || m.startsWith('自備') || m.startsWith('外賣')) return MEAL_SELF;
  if (m === MEAL_HQ || m.includes('總部訂')) return MEAL_HQ;
  return m;
}
export const mealProvided = (op: Partial<Operation>) => !!op.meal_mode && !op.meal_mode.startsWith('自備');
// 行 Transport
export const TRANSPORT_MODES = ['自行前往 Own Arrangement', '提供交通接送 Transport Provided'];
export const transportProvided = (op: Partial<Operation>) => (op.transport_mode || '').startsWith('提供');
export const parkingProvided = (op: Partial<Operation>) => (op.parking_provided || 'Y') !== 'N';
export const fmtDateZh = (d: string) => {
  if (!d) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
  if (!m) return fmtDate(d);
  const dt = new Date(d.slice(0, 10) + 'T00:00:00');
  if (isNaN(dt.getTime())) return d;
  if (getLang() === 'en') return `${Number(m[3])} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][dt.getMonth()]} ${m[1]} (${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dt.getDay()]})`;
  return m[1] + '年' + Number(m[2]) + '月' + Number(m[3]) + '日（' + WEEK[dt.getDay()] + '）';
};
export const dayNum = (d: string) => {
  const m = /-(\d{2})$/.exec((d || '').slice(0, 10));
  return m ? String(Number(m[1])) : '';
};
export const deadlineTimeOf = (deadline: string) => {
  if (!deadline) return '';
  const m = /T(\d{2}:\d{2})/.exec(deadline);
  if (m) return m[1];
  if (/^\d{2}:\d{2}$/.test(deadline)) return deadline;
  return '';
};
export const combineDeadline = (date: string, time: string) => {
  if (!time) return '';
  if (!date) return time;
  return date.slice(0, 10) + 'T' + time.slice(0, 5);
};
const compactHM = (t?: string) => (t || '').replace(':', '').slice(0, 4);
const dayOfMonth = (d?: string) => {
  const m = /^\d{4}-\d{2}-(\d{2})/.exec(d || '');
  return m ? m[1] : '';
};
const ymdCompact = (d?: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || '');
  return m ? m[1] + m[2] + m[3] : '';
};
/** 詳情「行動時間」：日子 + 時間（無冒號），例如 31 1200 - 01 0500。 */
export function fmtOpTimeDays(op: Partial<Operation>) {
  const startDay = dayOfMonth(op.date);
  const endDay = dayOfMonth(op.date_end || op.date);
  const left = [startDay, compactHM(op.op_start)].filter(Boolean).join(' ');
  const right = [endDay, compactHM(op.dismiss_time)].filter(Boolean).join(' ');
  if (left && right) return left + ' - ' + right;
  return left || right;
}
/** 卡片日期及時間：YYYYMMDD HHMM - YYYYMMDD HHMM，例如 20261231 1200 - 20270101 0500。 */
export function fmtOpRangeCompact(op: Partial<Operation>) {
  const startDate = ymdCompact(op.date);
  const endDate = ymdCompact(op.date_end || op.date);
  const left = [startDate, compactHM(op.op_start)].filter(Boolean).join(' ');
  const right = [endDate, compactHM(op.dismiss_time)].filter(Boolean).join(' ');
  if (left && right) return left + ' - ' + right;
  return left || right;
}
/** 帶隊長官：OIC / 2nd-IC / 3rd-IC；全部未指定時顯示 —。 */
export function leadingOfficers(op: Partial<Operation>) {
  const parts = [
    op.oic && 'OIC：' + op.oic,
    op.deputy && '2nd-IC：' + op.deputy,
    op.third_ic && '3rd-IC：' + op.third_ic,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : '—';
}
const UNIFORM_DISPLAY: [string, string][] = [
  ['長袖行動制服', '長袖行動'],
  ['短袖行動制服', '短袖行動'],
  ['戶外制服', '營務制服'],
  ['No.1', '一級制服'],
  ['便服', '便服'],
];
/** 制服顯示名稱。儲存值保持舊標籤，只改顯示。 */
export function uniformDisplayName(u?: string) {
  const raw = (u || '').trim();
  const head = raw.split(' ')[0];
  for (const [oldName, next] of UNIFORM_DISPLAY) {
    if (head === oldName || raw === oldName || raw.startsWith(oldName + ' ')) return next;
  }
  return head || raw;
}
export function uniformDisplayList(s?: string) {
  return splitList(s).map(uniformDisplayName).filter(Boolean).join('、');
}

export const splitList = (s?: string) => (s || '').split(/[,，\n]/).map((x) => x.trim()).filter(Boolean);
export const zh = (s?: string) => (s || '').split(' ')[0];

// 長官職級 Officer grades（實力 = 長官 + 隊員）
export const OFFICER_RANKS = ['IV', 'SIV', 'V', 'SV', 'VI'];
export const isOfficer = (rank?: string) => OFFICER_RANKS.includes((rank || '').trim().toUpperCase());

export function nominalRollRows(_op: Partial<Operation>, regs: Registration[]): (string | number)[][] {
  const list = regs
    .filter((r) => r.status === 'confirmed' || r.status === 'waitlist')
    .sort((a, b) => (a.status === 'confirmed' ? 0 : 1) - (b.status === 'confirmed' ? 0 : 1)
      || a.platoon.localeCompare(b.platoon) || rankWeight(a.rank) - rankWeight(b.rank)
      || Number(a.cas_no) - Number(b.cas_no));
  return [
    ['序號 No.', '名單類別', '分隊 Platoon', '職級 Rank', 'CAS No.', '職位 Title', '姓名 Name', '報更時間備註', '膳食 Meal', '總部泊車 HQ Parking', '夜間逗留', '簽名 Signature'],
    ...list.map((r, i) => [
      i + 1,
      r.status === 'confirmed' ? '正選' : '後備',
      r.platoon, r.rank, r.cas_no, r.title, r.name,
      [r.early_leave === 'Y' && '早走', r.late_arrival === 'Y' && '遲到', r.self_arrive === 'Y' && '自行到場'].filter(Boolean).join('、'),
      r.meal === 'Y' ? r.meal_pref || 'Y' : '',
      r.parking === 'Y' ? r.vehicle_no : '',
      r.overnight === 'Y' ? 'Y' : '',
      '',
    ]),
  ];
}
