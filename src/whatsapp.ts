import { fmtDate, fmtDT, mealProvided, parseOrder, QUOTA_PLATOONS, qKey, hasQuota, splitList, transportProvided, zh, type Operation, type Registration } from './api';

const appUrl = () => (typeof window !== 'undefined' ? window.location.origin + window.location.pathname : '');
const line = (label: string, v?: string) => (v ? `${label}：${v}` : '');
const BR = '\u0001';
const join = (xs: (string | false | undefined)[]) => xs.filter(Boolean).join('\n').replace(/(\n?\u0001)+/g, '\n').replace(/^\n+|\n+$/g, '');

function logistics(op: Operation) {
  const dress = [op.uniform && zh(op.uniform), splitList(op.dress_extras).length ? `另備${splitList(op.dress_extras).map(zh).join('、')}` : '', op.dress_code].filter(Boolean).join('；');
  const meal = [op.meal_mode && zh(op.meal_mode), op.meals].filter(Boolean).join('，');
  const tr = transportProvided(op)
    ? ['提供交通接送', op.pickup_time && `${op.pickup_time} 開車`, op.pickup_point && `於${op.pickup_point}上車`].filter(Boolean).join('，')
    : [op.transport_mode && zh(op.transport_mode), op.transport].filter(Boolean).join('，');
  return join([
    '*【時】*', line('日期', fmtDate(op.date)), line('集合時間', op.muster_time), line('行動時間', [op.op_start, op.dismiss_time].filter(Boolean).join('–')),
    BR, '*【地】*', line('集合地點', op.assembly_point), line('行動地點', op.location), op.map_url && `地圖：${op.map_url}`,
    BR, '*【人】*', line('帶隊長官', op.oic), line('帶隊副官', op.deputy),
    BR, '*【衣】*', dress || '—',
    BR, '*【食】*', meal || '—',
    BR, '*【住】*', op.overnight_allowed === 'Y' ? `可申請夜間逗留（${op.overnight_location}${op.overnight_from ? `，${op.overnight_from} 至翌日 ${op.overnight_to}` : ''}）` : '不設夜間逗留',
    BR, '*【行】*', tr || '—', op.parking_location && `自駕可申請臨時泊車（${op.parking_location}，須經審批）`,
  ]);
}

/** 招募通告 Recruitment notice */
export function waRecruit(op: Operation) {
  const quota = hasQuota(op)
    ? QUOTA_PLATOONS.map((p) => {
      const m = Number(op[qKey(p, 'main')] || 0), r = Number(op[qKey(p, 'reserve')] || 0);
      return `${p}：正選 ${m}${r ? `／後備 ${r}` : '／不設後備'}`;
    }).join('\n')
    : '';
  return join([
    `*民安隊九龍B中隊 行動招募*`,
    `*${op.title}*`, op.type,
    BR,
    logistics(op),
    BR,
    `*【招募人數】* 共 ${op.manpower || '不限'} 人`, quota,
    BR,
    `*報名截止：${fmtDT(op.deadline)}*`,
    `請登入報更系統報名（CAS No. + 手提電話尾 2 位）：`, appUrl(),
    op.remarks && `\n備註：${op.remarks}`,
  ]);
}

/** 正式名單 Final roster */
export function waRoster(op: Operation, regs: Registration[]) {
  const ok = regs.filter((r) => r.status === 'confirmed' || r.status === 'pending');
  const res = regs.filter((r) => r.status === 'waitlist');
  const byP = (list: Registration[]) => ['KB0', ...QUOTA_PLATOONS].map((p) => {
    const l = list.filter((r) => r.platoon === p).sort((a, b) => a.cas_no.localeCompare(b.cas_no));
    return l.length ? `${p}（${l.length}）\n${l.map((r) => `- ${r.rank} ${r.name} ${r.cas_no}${r.admin_remarks.includes('後備補上') ? '（後備補上）' : ''}`).join('\n')}` : '';
  }).filter(Boolean).join('\n');
  return join([
    `*民安隊九龍B中隊 正式行動人手*`,
    `*${op.title}*`,
    `${fmtDate(op.date)}｜集合 ${op.muster_time}｜${op.assembly_point}`,
    BR,
    `*正選 ${ok.length}${op.manpower ? ` / ${op.manpower}` : ''} 人*`,
    byP(ok),
    res.length ? `\n*後備（${res.length} 人，如有正選缺席將按次序 ${parseOrder(op.reserve_order).join(' > ')} 通知）*\n${byP(res)}` : '',
    BR,
    logistics(op),
    BR,
    '如未能出席，請盡快通知所屬 PC。',
  ]);
}

/** 行動前提示 Pre-op reminder */
export function waReminder(op: Operation) {
  return join([
    `*【行動提示】${op.title}*`,
    BR,
    `明日 ${fmtDate(op.date)} ${op.muster_time} 於 *${op.assembly_point}* 集合。`,
    transportProvided(op) && op.pickup_time ? `接送車 ${op.pickup_time} 於${op.pickup_point}開出，請準時上車。` : '',
    op.uniform && `制服：${zh(op.uniform)}${splitList(op.dress_extras).length ? `，另備${splitList(op.dress_extras).map(zh).join('、')}` : ''}`,
    op.dress_code && `請帶備：${op.dress_code}`,
    mealProvided(op) ? `膳食：${zh(op.meal_mode)}${op.meals ? `（${op.meals}）` : ''}` : op.meal_mode ? '膳食：請自備' : '',
    BR,
    '請攜帶民安隊證件。如未能出席，請立即通知所屬 PC。',
    [op.oic && `帶隊長官：${op.oic}`, op.deputy && `帶隊副官：${op.deputy}`].filter(Boolean).join('｜'),
  ]);
}
