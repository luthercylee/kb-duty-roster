// 夜間逗留申請表 / 臨時泊車證申請表 (Annex C) — 以總部原裝 Word 範本填寫
import type { Operation, Registration } from './api';

export const UNIT = '民安隊九龍區B中隊';
export const GO5_EMAIL = 'aco-go5@cas.gov.hk';
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];

const parseD = (d: string) => new Date((d || '').slice(0, 10) + 'T00:00:00');
export const dmy = (d: Date) => `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
export const wk = (d: Date) => WEEK[d.getDay()];
export const hhmm = (t?: string) => (t || '').replace(':', '').slice(0, 4);
const toMin = (t?: string) => { const m = /^(\d{1,2}):?(\d{2})/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };

export interface Officer { name: string; post: string; phone: string; email: string; cas_no: string }
export const loadOfficer = (): Officer => {
  try { return { name: '', post: '', phone: '', email: '', cas_no: '', ...JSON.parse(localStorage.getItem('kb_form_officer') || '{}') }; }
  catch { return { name: '', post: '', phone: '', email: '', cas_no: '' }; }
};
export const saveOfficer = (o: Officer) => localStorage.setItem('kb_form_officer', JSON.stringify(o));

/** 工作天（不計週六日；公眾假期請自行留意） */
export function workingDaysBefore(target: Date, today = new Date()) {
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  let n = 0;
  for (let d = new Date(t0.getTime() + 864e5); d < target; d = new Date(d.getTime() + 864e5)) if (d.getDay() % 6 !== 0) n++;
  return n;
}

export const parkingRegs = (regs: Registration[]) => regs.filter((r) => r.parking === 'Y' && ['confirmed', 'pending'].includes(r.status));
export const overnightRegs = (regs: Registration[]) => regs.filter((r) => r.overnight === 'Y' && ['confirmed', 'pending'].includes(r.status) && r.overnight_status !== 'rejected');

/** 泊車規則檢查 Rule checks */
export function parkingWarnings(op: Operation, r?: Registration, today = new Date()) {
  const w: string[] = [];
  const d = parseD(op.date);
  if (isNaN(d.getTime())) return w;
  const wd = workingDaysBefore(d, today);
  if (wd < 3) w.push(`距停泊日期只有 ${wd} 個工作天（須最少 3 個工作天前遞交；緊急行動除外）`);
  if (d.getTime() - today.getTime() > 31 * 864e5) w.push('距停泊日期多於一個月，未可遞交');
  const a = toMin(r?.park_from || op.muster_time), b = toMin(r?.park_to || op.dismiss_time);
  if (a !== null && b !== null) {
    const day = d.getDay();
    if (b <= a) w.push('泊車時段跨夜：總部不接受通宵泊車');
    else if (a < 7 * 60 || b > 23 * 60) w.push('泊車時段涉及 2300–0700（凌晨時段），一般不獲考慮');
    if (day >= 1 && day <= 5 && a < 18 * 60 && b > 9 * 60) w.push('涉及辦公時間（星期一至五 0900–1800）：須首席行動及訓練主任(1) 特別批准');
    if (day === 2 && b > 18 * 60 && (!r || (r.vehicle_type || '私家車') === '私家車')) w.push('星期二晚上不設私家車泊位（只有約 10 個電單車位）');
  }
  return w;
}

async function render(path: string, data: Record<string, unknown>) {
  const [{ default: PizZip }, { default: Docxtemplater }] = await Promise.all([import('pizzip'), import('docxtemplater')]);
  const buf = await (await fetch(`${import.meta.env.BASE_URL}templates/${path}`)).arrayBuffer();
  const doc = new Docxtemplater(new PizZip(buf), { paragraphLoop: true, linebreaks: true, nullGetter: () => '' });
  doc.render(data);
  return doc.getZip().generate({ type: 'uint8array' }) as Uint8Array;
}

function download(name: string, data: Uint8Array, type: string) {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

async function saveFiles(files: { name: string; data: Uint8Array }[], zipName: string) {
  if (files.length === 1) return download(files[0].name, files[0].data, DOCX);
  const { default: PizZip } = await import('pizzip');
  const z = new PizZip();
  files.forEach((f) => z.file(f.name, f.data));
  download(zipName, z.generate({ type: 'uint8array' }) as Uint8Array, 'application/zip');
}

export function parkingData(op: Operation, r: Registration, o: Officer, reason: string) {
  const d = parseD(op.date);
  const vt = r.vehicle_type || '私家車';
  const support = r.park_status !== 'no_support';
  return {
    name: r.name, cas_no: r.cas_no, unit: `${UNIT} (${r.platoon})`, email: '', phone: r.contact_phone || '',
    vehicle_no: r.vehicle_no, is_car: vt === '私家車', is_moto: vt === '電單車', is_other: !['私家車', '電單車'].includes(vt),
    vehicle_other: ['私家車', '電單車'].includes(vt) ? '' : vt.replace(/^其他[:：]?\s*/, ''),
    purpose: `出席中隊行動：${op.title}`, date: dmy(d), weekday: wk(d),
    time: `${hhmm(r.park_from || op.muster_time)}-${hhmm(r.park_to || op.dismiss_time)}`,
    support, no_support: !support, support_reason: reason,
    officer_name: o.name, officer_post: o.post, officer_phone: o.phone, officer_email: o.email,
  };
}

export async function makeParking(op: Operation, regs: Registration[], o: Officer, reason: string) {
  const files = [];
  for (const r of regs) files.push({ name: `泊車申請_${op.date}_${r.cas_no}_${r.vehicle_no}.docx`, data: await render('parking.docx', parkingData(op, r, o, reason)) });
  await saveFiles(files, `泊車申請_${op.date}_${op.id}.zip`);
}

export function overnightPeriod(op: Operation) {
  const d = parseD(op.date);
  const a = toMin(op.overnight_from), b = toMin(op.overnight_to);
  const cross = a !== null && b !== null && b <= a;
  const d2 = new Date(d.getTime() + 864e5);
  return {
    date: cross ? `${dmy(d)} 至 ${dmy(d2)}` : `${dmy(d)} (${wk(d)})`,
    period: op.overnight_from && op.overnight_to ? `${hhmm(op.overnight_from)}-${hhmm(op.overnight_to)}` : '',
  };
}

export async function makeOvernight(op: Operation, regs: Registration[], o: Officer, reason: string) {
  const files = [];
  const pages = Math.max(1, Math.ceil(regs.length / 20));
  for (let pg = 0; pg < pages; pg++) {
    const data: Record<string, string> = {
      applicant_name: o.name, phone: o.phone, cas_post: [o.cas_no, o.post].filter(Boolean).join(' / '), unit: UNIT,
      reason, ...overnightPeriod(op),
    };
    regs.slice(pg * 20, pg * 20 + 20).forEach((r, i) => { data[`n${i + 1}`] = r.name; data[`c${i + 1}`] = r.cas_no; });
    files.push({ name: `夜間逗留申請_${op.date}_${op.id}${pages > 1 ? `_${pg + 1}` : ''}.docx`, data: await render('overnight.docx', data) });
  }
  await saveFiles(files, `夜間逗留申請_${op.date}_${op.id}.zip`);
}

export function mailto(subject: string, body: string) {
  return `mailto:${GO5_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
