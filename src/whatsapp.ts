import { hasQuota, isOfficer, mealProvided, QUOTA_PLATOONS, qKey, splitList, transportProvided, zh, type Operation, type Registration } from './api';

const appUrl = () => (typeof window !== 'undefined' ? window.location.origin + window.location.pathname : '');
const WD = ['日', '一', '二', '三', '四', '五', '六'];
/** 6/1/2027 (三) */
export const waDate = (d?: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || '');
  if (!m) return d || '';
  const w = new Date(+m[1], +m[2] - 1, +m[3]).getDay();
  return `${+m[3]}/${+m[2]}/${m[1]} (${WD[w]})`;
};
/** 08:00 -> 0800 */
export const hhmm = (t?: string) => (t || '').replace(':', '');
const nl = (xs: (string | false | undefined | null)[]) => xs.filter((x) => x !== false && x !== undefined && x !== null).join('\n');

export const waTime = (op: Operation) => {
  const a = hhmm(op.op_start || op.muster_time), b = hhmm(op.dismiss_time);
  const t = [a, b].filter(Boolean).join('-');
  return op.stand_down === 'Y' ? `${t} 或直到 Stand Down` : t;
};
export const waDress = (op: Operation) => [op.uniform && zh(op.uniform), ...splitList(op.dress_extras).map(zh), ...splitList((op.dress_code || '').replace(/[、；;]/g, ','))].filter(Boolean).join('、');
export const waMeal = (op: Operation) => [op.meal_mode ? zh(op.meal_mode) : '', op.meals].filter(Boolean).join('，');

const active = (r: Registration) => r.status === 'confirmed' || r.status === 'pending';
const sortRoll = (a: Registration, b: Registration) =>
  Number(isOfficer(b.rank)) - Number(isOfficer(a.rank)) || a.platoon.localeCompare(b.platoon) || a.cas_no.localeCompare(b.cas_no);
/** 實力 Strength：長官 + 隊員，例如 1+19 */
export const waStrength = (list: Registration[]) => {
  const o = list.filter((r) => isOfficer(r.rank)).length;
  return `${o}+${list.length - o}`;
};
const person = (r: Registration, i: number) => `${i + 1}. ${r.platoon} ${r.name} ${r.cas_no} ${r.rank}`;

/** 共用標題 Header（按中隊 WhatsApp 格式） */
function header(op: Operation, strength: string) {
  return nl([
    `‼️*${op.title}*`,
    `日期: ${waDate(op.date)}`,
    `地點: ${op.location || op.assembly_point}`,
    `性質: ${zh(op.type)}`,
    `時間: ${waTime(op)}`,
    `集合: ${hhmm(op.muster_time)}${op.assembly_point ? ` @ ${op.assembly_point}` : ''}`,
    `制服: ${waDress(op)}`,
    `膳食: ${waMeal(op)}`,
    op.overnight_allowed === 'Y' ? `住宿: 可申請夜間逗留 @ ${op.overnight_location}${op.overnight_from ? ` (${hhmm(op.overnight_from)}-${hhmm(op.overnight_to)})` : ''}` : null,
    transportProvided(op) ? `交通: ${hhmm(op.pickup_time)} @ ${op.pickup_point} 開車${op.vehicles ? `\n${op.vehicles}` : ''}` : (op.transport ? `交通: ${op.transport}` : null),
    `OIC: ${op.oic}`,
    `2nd IC: ${op.deputy}`,
    `實力: ${strength}`,
  ]);
}

/** 正式名單 Final roster（截止後發出） */
export function waRoster(op: Operation, regs: Registration[]) {
  const main = regs.filter(active).sort(sortRoll);
  const res = regs.filter((r) => r.status === 'waitlist').sort(sortRoll);
  return nl([
    header(op, waStrength(main)),
    '',
    '*人員名單*',
    ...main.map((r, i) => person(r, i) + (r.admin_remarks.includes('後備補上') ? ' (後備補上)' : '')),
    res.length ? '' : null,
    res.length ? '*後備*' : null,
    ...res.map(person),
  ]);
}

/** 招募通告 Recruitment（開行動時發出） */
export function waRecruit(op: Operation) {
  const quota = hasQuota(op)
    ? QUOTA_PLATOONS.map((p) => {
      const m = Number(op[qKey(p, 'main')] || 0), r = Number(op[qKey(p, 'reserve')] || 0);
      return m || r ? `${p}: 正選 ${m}${r ? ` / 後備 ${r}` : ''}` : null;
    })
    : [];
  return nl([
    header(op, `招募 ${op.manpower || '不限'} 人`),
    ...quota,
    '',
    `*報名截止: ${waDate(op.deadline.slice(0, 10))} ${hhmm(op.deadline.slice(11, 16))}*`,
    `報名: ${appUrl()}`,
    op.remarks ? `\n備註: ${op.remarks}` : null,
  ]);
}

/** 行動前提示 Reminder（行動前一日發出） */
export function waReminder(op: Operation, regs: Registration[] = []) {
  const main = regs.filter(active).sort(sortRoll);
  return nl([
    header(op, waStrength(main)),
    '',
    `*提示*: 請準時 ${hhmm(op.muster_time)} @ ${op.assembly_point} 集合${transportProvided(op) && op.pickup_time ? `；接送車 ${hhmm(op.pickup_time)} 開出` : ''}。`,
    mealProvided(op) ? null : op.meal_mode ? '膳食請自備。' : null,
    '如未能出席，請立即通知所屬 PC。',
  ]);
}
