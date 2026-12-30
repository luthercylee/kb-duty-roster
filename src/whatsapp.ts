import { fmtRecruitStrength, hasQuota, isOfficer, mealProvided, normalizeMealMode, QUOTA_PLATOONS, qKey, splitList, transportProvided, uniformDisplayList, zh, type Operation, type Registration } from './api';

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
  return [a, b].filter(Boolean).join('-');
};
export const waDress = (op: Operation) => [op.uniform && uniformDisplayList(op.uniform), ...splitList(op.dress_extras).map(zh), ...splitList((op.dress_code || '').replace(/[、；;]/g, ','))].filter(Boolean).join('、');
export const waMeal = (op: Operation) => (op.meal_mode ? zh(normalizeMealMode(op.meal_mode)) : '');

const active = (r: Registration) => r.status === 'confirmed';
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
    `日期: ${waDate(op.date)}${op.date_end && op.date_end !== op.date ? ` 至 ${waDate(op.date_end)}` : ''}`,
    `地點: ${op.location || op.assembly_point}`,
    `性質: ${zh(op.type)}`,
    `時間: ${waTime(op)}`,
    `集合: ${hhmm(op.muster_time)}${op.assembly_point ? ` @ ${op.assembly_point}` : ''}`,
    `制服: ${waDress(op)}`,
    `膳食: ${waMeal(op)}`,
    op.overnight_allowed === 'Y' ? `住宿: 可申請夜間逗留 @ ${op.overnight_location}${op.overnight_from ? ` (${hhmm(op.overnight_from)}-${hhmm(op.overnight_to)})` : ''}` : null,
    transportProvided(op) ? `交通: ${[op.vehicle_driver && `司機 ${op.vehicle_driver}`, op.vehicle_phone, op.vehicle_kind, op.vehicle_plate].filter(Boolean).join(' / ') || '提供交通接送'}` : null,
    `OIC: ${op.oic}`,
    op.deputy ? `2nd IC: ${op.deputy}` : null,
    op.third_ic ? `3rd IC: ${op.third_ic}` : null,
    `實力: ${strength}`,
  ]);
}

/** 正式名單 Final roster（確認後發出） */
export function waRoster(op: Operation, regs: Registration[]) {
  const main = regs.filter(active).sort(sortRoll);
  const res = regs.filter((r) => r.status === 'waitlist').sort(sortRoll);
  return nl([
    header(op, waStrength(main)),
    '',
    '*人員名單*',
    ...main.map((r, i) => person(r, i)),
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
    header(op, `招募 ${fmtRecruitStrength(op) || '不限'} 人`),
    ...quota,
    '',
    `*報名截止: ${waDate(op.deadline.slice(0, 10))} ${hhmm(op.deadline.slice(11, 16))}*`,
    `報名: ${appUrl()}`,
  ]);
}

/** 行動前提示 Reminder（集合前 48 小時） */
export function waReminder(op: Operation, regs: Registration[] = []) {
  const main = regs.filter(active).sort(sortRoll);
  return nl([
    header(op, waStrength(main)),
    '',
    `*提示*: 請準時 ${hhmm(op.muster_time)} @ ${op.assembly_point} 集合。`,
    mealProvided(op) ? null : op.meal_mode ? '膳食請自備。' : null,
    '如未能出席，請立即用 WhatsApp 通知行動指揮官。',
  ]);
}
