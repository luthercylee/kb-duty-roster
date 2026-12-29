import { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  call, combineDeadline, deadlineTimeOf, DRAFT_STATUS_LABEL, DRESS_EXTRA_GROUPS,
  fmtDate, fmtDateZh, fmtDT, hasQuota, hoursUntilMuster, MEAL_MODES, mealProvided,
  nominalRollRows, OP_STATUS, OP_TYPES, parkingProvided, parseOrder, PLATOONS, qKey,
  fmtRecruitStrength, joinStrength, localizeOpText, normalizeMealMode, opLocation, opTitle, splitStrength,
  QUOTA_PLATOONS, rankWeight, splitList, STATUS_LABEL, TIME_TICK_OPTIONS, TRANSPORT_MODES,
  transportProvided, UNIFORMS, zh,
  type ConfirmRosterResult, type DraftResult, type Member, type Operation, type Registration, type User,
} from './api';
import { mainQuotaTotal, OVERNIGHT_HQ_HINT, PARKING_HQ_HINT, suggestQuotas, type QuotaTeam } from './quotaSuggest';
import { OpDetails } from './Member';
import { FormsPanel } from './FormsPanel';
import { NoticesPanel } from './NoticesPanel';
import { waRecruit, waReminder, waRoster } from './whatsapp';
import { Badge, Empty, ErrorBox, exportXlsx, Modal, Spinner, Tabs, Time24 } from './ui';
import { getLang, tr, translateText } from './i18n';

const EMPTY_OP: Partial<Operation> = {
  title: '', type: OP_TYPES[0], date: '', date_end: '', muster_time: '', dismiss_time: '', assembly_point: '民安隊總部', location: '', title_en: '', location_en: '',
  dress_code: '', equipment: '', meals: '', rest_area: '', transport: '', parking: '', manpower: '', manpower_total: '', recruit_officers: '',
  qualifications: '', oic: '', oic_cas: '', deputy: '', deputy_cas: '', third_ic: '', third_ic_cas: '', contact: '', deadline: '', status: 'open',
  parking_location: '民安隊總部 CAS HQ', overnight_allowed: 'N', overnight_location: '', overnight_from: '', overnight_to: '',
  q_kb0_main: '0', q_kb1_main: '', q_kb1_reserve: '', q_kb2_main: '', q_kb2_reserve: '', q_kb3_main: '', q_kb3_reserve: '', q_kb4_main: '', q_kb4_reserve: '', reserve_order: 'KB1>KB2>KB3>KB4',
  op_start: '', uniform: '', dress_extras: '', meal_mode: '', transport_mode: '提供交通接送 Transport Provided', pickup_point: '', pickup_time: '', vehicles: '',
  home_team: 'KB1', kb_is_main: 'Y',
  allow_early_leave: '', allow_late_arrival: '', allow_self_arrive: '',
  parking_provided: 'N',
  vehicle_driver: '', vehicle_phone: '', vehicle_kind: '', vehicle_plate: '',
  early_leave_time: '',
};

/** OF-08：OIC / 2nd-IC / 3rd-IC 成員選單（SSL1–4 / PC1–4 / DC1 / DC2 / OC 或 其他＋空欄） */
function CommanderSelect({
  label,
  value,
  casValue,
  members,
  disabled,
  testId,
  onChange,
}: {
  label: string;
  value: string;
  casValue: string;
  members: Member[];
  disabled?: boolean;
  testId: string;
  onChange: (labelVal: string, cas: string) => void;
}) {
  const officers = useMemo(() => {
    const isEligible = (m: Member) =>
      m.role === 'admin' || m.role === 'pc' || m.role === 'ssl'
      || /^(OC|DC\d*|PC-\d|SSL-\d)/i.test((m.title || '').trim());
    return members.filter((m) => m.active !== 'N' && isEligible(m))
      .sort((a, b) => rankWeight(a.rank) - rankWeight(b.rank) || a.platoon.localeCompare(b.platoon) || Number(a.cas_no) - Number(b.cas_no));
  }, [members]);

  const matched = officers.find((m) => (casValue && m.cas_no === casValue) || (!casValue && value && value.startsWith(m.title)));
  const [otherMode, setOtherMode] = useState(() => Boolean(value && !matched));

  const selectVal = otherMode ? '__other__' : (matched ? matched.cas_no : '');

  return (
    <div>
      <label className="label">{translateText(label)}</label>
      <select
        className="input"
        value={selectVal}
        disabled={disabled}
        data-testid={testId}
        onChange={(e) => {
          const v = e.target.value;
          if (v === '__other__') {
            setOtherMode(true);
            onChange('', '');
          } else if (!v) {
            setOtherMode(false);
            onChange('', '');
          } else {
            setOtherMode(false);
            const m = officers.find((x) => x.cas_no === v);
            onChange(m ? `${m.title} ${m.name}`.trim() : '', v);
          }
        }}
      >
        <option value="">{tr("— 請選擇 —")}</option>
        {officers.map((m) => (
          <option key={m.cas_no} value={m.cas_no}>
            {m.title} {m.name}（{m.platoon} · {m.cas_no}）
          </option>
        ))}
        <option value="__other__">{tr("其他（手動輸入）")}</option>
      </select>
      {otherMode && (
        <input
          className="input mt-1.5"
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(e.target.value, '')}
          placeholder={tr("輸入職位及姓名")}
          data-testid={`${testId}-other`}
        />
      )}
    </div>
  );
}

/** 後備次序 Reserve priority editor */
function ReserveOrder({ f, set }: { f: Partial<Operation>; set: (v: string) => void }) {
  const order = parseOrder(f.reserve_order);
  const move = (i: number, d: number) => { const l = [...order]; const j = i + d; if (j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; set(l.join('>')); };
  return (
    <div className="sm:col-span-2">
      <span className="label">{tr("後備補位次序 Reserve Priority")}</span>
      <div className="flex flex-wrap items-center gap-1.5" data-testid="reserve-order">
        {order.map((p, i) => {
          const noRes = !Number(f[qKey(p, 'reserve')] || 0);
          return (
            <div key={p} className="flex items-center gap-1">
              {i > 0 && <span className="text-slate-400">&gt;</span>}
              <div className={`flex items-center rounded-md border ${noRes ? 'border-dashed border-slate-300 text-slate-400' : 'border-navy-200 bg-navy-50 text-navy-800'}`}>
                <button type="button" className="px-1.5 py-1 text-xs disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label={tr`${p} 上移`} data-testid={`button-order-up-${p}`}>◀</button>
                <span className="px-1 text-sm font-semibold">{p}</span>
                <button type="button" className="px-1.5 py-1 text-xs disabled:opacity-30" disabled={i === order.length - 1} onClick={() => move(i, 1)} aria-label={tr`${p} 下移`} data-testid={`button-order-down-${p}`}>▶</button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** 分隊建議名額編輯 Platoon Quota editor */
function QuotaEditor({ f, set }: { f: Partial<Operation>; set: (k: keyof Operation, v: string) => void }) {
  const kb0 = Math.floor(Number(f.q_kb0_main || 0));
  const sum = mainQuotaTotal(f as Record<string, string>, f.q_kb0_main);
  const need = Number(f.manpower || 0);
  const mismatch = (hasQuota(f) || kb0 > 0) && need > 0 && sum !== need;
  return (
    <div className="sm:col-span-2">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <div className="flex flex-col rounded-md border border-slate-200 bg-slate-50 p-2">
          <p className="mb-1 flex min-h-[3.25rem] items-start justify-center text-center text-xs font-semibold text-navy-800">{tr("KB0（長官自選）")}</p>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500">{tr("正選名額")}<input className="input !py-1 text-center" type="number" min={0} placeholder="0" value={f.q_kb0_main ?? '0'} onChange={(e) => set('q_kb0_main', e.target.value)} data-testid="input-q-kb0-main" />
            </label>
          </div>
        </div>
        {QUOTA_PLATOONS.map((p) => (
          <div key={p} className="flex flex-col rounded-md border border-slate-200 bg-slate-50 p-2">
            <p className="mb-1 flex min-h-[3.25rem] items-start justify-center text-center text-xs font-semibold text-navy-800"><span>{p}{f.home_team === p ? (getLang() === 'en' ? ' ' : '') + tr('（主隊）') : ''}</span></p>
            <div className="space-y-1">
              <label className="block text-[11px] text-slate-500">{tr("建議正選")}<input className="input !py-1 text-center" type="number" min={0} placeholder="0" value={(f[qKey(p, 'main')] as string) || ''} onChange={(e) => set(qKey(p, 'main'), e.target.value)} data-testid={`input-q-${p.toLowerCase()}-main`} />
              </label>
              <label className="block text-[11px] text-slate-500">{tr("建議後備")}<input className="input !py-1 text-center" type="number" min={0} placeholder="0" value={(f[qKey(p, 'reserve')] as string) || ''} onChange={(e) => set(qKey(p, 'reserve'), e.target.value)} data-testid={`input-q-${p.toLowerCase()}-reserve`} />
              </label>
            </div>
          </div>
        ))}
      </div>
      <p className={`mt-1.5 text-xs ${mismatch ? 'font-medium text-red-700' : 'text-slate-500'}`} data-testid="quota-summary">
        {tr("正選總和")}{' '}{sum} {tr("人（KB0=")}{kb0}{kb0 ? tr(' 已計入') : tr(' 預設 0 不計入')}{getLang() === 'en' ? ')' : '）'}{need ? tr` / 招募實力 ${need} 人` : ''}{mismatch ? tr(' — 兩者必須相等') : ''}
      </p>
    </div>
  );
}

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A3 / F6b：開始／結束時間標籤的括號說明（只改顯示字眼） */
function timeLabel(kind: 'start' | 'end', date: string) {
  const lang = getLang();
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec((date || '').slice(0, 10));
  const name = kind === 'start'
    ? (lang === 'en' ? 'Start Time' : lang === 'zh-Hans' ? '开始时间' : '開始時間')
    : (lang === 'en' ? 'End Time' : lang === 'zh-Hans' ? '结束时间' : '結束時間');
  const hm = lang === 'en' ? 'hh:mm' : lang === 'zh-Hans' ? '时及分' : '時及分';
  if (!m) return lang === 'en' ? name + ' (' + hm + ')' : name + '（' + hm + '）';
  const day = lang === 'en'
    ? String(Number(m[3])) + ' ' + MONTHS_EN[Number(m[2]) - 1]
    : String(Number(m[2])) + '月' + String(Number(m[3])) + '日';
  return lang === 'en' ? name + ' (' + day + ', ' + hm + ')' : name + '（' + day + '，' + hm + '）';
}
const DATE_HINT = 'mt-1 text-xs font-medium text-navy-700';

const H = ({ t }: { t: string }) => <h3 className="mt-2 border-b border-slate-200 pb-1 text-xs font-semibold uppercase tracking-wide text-navy-700 sm:col-span-2">{translateText(t)}</h3>;
function F({ label, children, span }: { label: string; children: React.ReactNode; span?: boolean }) {
  return <div className={span ? 'sm:col-span-2' : ''}><label className="label">{translateText(label)}</label>{children}</div>;
}

function OpForm({
  initial,
  members,
  canAssignCommanders,
  onSaved,
}: {
  initial: Partial<Operation>;
  members: Member[];
  canAssignCommanders: boolean;
  onSaved: (op: Operation) => void;
}) {
  const [f, setF] = useState<Partial<Operation>>({ ...EMPTY_OP, ...initial });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [hqPopup, setHqPopup] = useState('');

  const applySuggest = (next: Partial<Operation>) => {
    const merged = { ...f, ...next };
    const n = Math.floor(Number(merged.manpower || 0));
    const home = ((merged.home_team || 'KB1') as QuotaTeam);
    const kbMain = merged.kb_is_main !== 'N';
    if (n > 0) {
      const s = suggestQuotas(n, home, kbMain);
      setF({
        ...merged,
        q_kb0_main: merged.q_kb0_main ?? '0',
        q_kb1_main: String(s.mains.KB1 || ''), q_kb1_reserve: String(s.reserves.KB1 || ''),
        q_kb2_main: String(s.mains.KB2 || ''), q_kb2_reserve: String(s.reserves.KB2 || ''),
        q_kb3_main: String(s.mains.KB3 || ''), q_kb3_reserve: String(s.reserves.KB3 || ''),
        q_kb4_main: String(s.mains.KB4 || ''), q_kb4_reserve: String(s.reserves.KB4 || ''),
        reserve_order: s.reserveOrder,
      });
    } else {
      setF(merged);
    }
  };

  const inp = (k: keyof Operation, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input className="input" value={(f[k] as string) || ''} onChange={(e) => setF((p) => ({ ...p, [k]: e.target.value }))} {...props} />
  );

  const toggleUniform = (u: string) => {
    setF((p) => {
      const list = splitList(p.uniform);
      const next = list.includes(u) ? list.filter((x) => x !== u) : [...list, u];
      return { ...p, uniform: next.join(',') };
    });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (!f.title?.trim() || !f.date) return setErr('請填寫行動名稱及開始日期');
    if (!f.deadline?.trim()) return setErr('請填寫截止報名時間');
    if (!hasQuota(f)) return setErr('各隊正選及後備名額不可全部留空，請填寫或按「重新填入建議名額」');
    const need = Math.floor(Number(f.manpower || 0));
    const sum = mainQuotaTotal(f as Record<string, string>, f.q_kb0_main);
    if (!need || sum !== need) return setErr(`各分隊正選總和（${sum}）必須等於招募實力（${need}）`);
    setBusy(true);
    try {
      const payload = {
        ...f,
        meal_mode: normalizeMealMode(f.meal_mode),
        meals: '',
        early_leave_time: f.allow_early_leave === 'Y' ? (f.early_leave_time || '') : '',
        date_end: f.date_end || f.date,
        vehicles: [f.vehicle_driver && `司機 ${f.vehicle_driver}`, f.vehicle_phone, f.vehicle_kind, f.vehicle_plate].filter(Boolean).join(' / ') || f.vehicles || '',
      };
      const saved = await call<Operation>('admin.saveOperation', { op: payload });
      onSaved(saved);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  const dlTime = deadlineTimeOf(f.deadline || '');

  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      <ErrorBox msg={err} />
      {hqPopup && (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 sm:col-span-2" data-testid="op-hq-hint">
          <div className="flex items-start justify-between gap-2">
            <div><p className="font-semibold">{tr("總部申請規則提示")}</p><p className="mt-1">{translateText(hqPopup)}</p></div>
            <button type="button" className="btn-ghost shrink-0 whitespace-nowrap px-2.5 py-0.5 text-xs" onClick={() => setHqPopup('')}>{tr("知道了")}</button>
          </div>
        </div>
      )}

      <F label={tr("行動名稱（中文）*")}>{inp('title', { required: true, 'data-testid': 'input-op-title' } as React.InputHTMLAttributes<HTMLInputElement>)}</F>
      <F label={tr("行動名稱（英文）")}>{inp('title_en', { 'data-testid': 'input-op-title-en' } as React.InputHTMLAttributes<HTMLInputElement>)}</F>
      <p className="text-xs text-slate-500 sm:col-span-2">{tr("簡體中文由系統按中文名稱自動轉譯，無須另行輸入。")}</p>
      <F label={tr("行動性質 Type")} span>
        <select className="input" value={f.type || OP_TYPES[0]} onChange={(e) => setF((p) => ({ ...p, type: e.target.value }))} data-testid="select-op-type">
          {f.type && !OP_TYPES.includes(f.type) && <option value={f.type}>{translateText(f.type)}</option>}
          {OP_TYPES.map((t) => <option key={t} value={t}>{translateText(t)}</option>)}
        </select>
      </F>

      <H t={tr("1. 時 Time")} />
      <F label={tr("開始日期 Start Date *")}>
        {inp('date', { type: 'date', required: true, 'data-testid': 'input-op-date' } as React.InputHTMLAttributes<HTMLInputElement>)}
        {f.date && <p className={DATE_HINT}>{translateText(fmtDateZh(f.date))}</p>}
      </F>
      <F label={tr("結束日期 End Date")}>
        {inp('date_end', { type: 'date', 'data-testid': 'input-op-date-end' } as React.InputHTMLAttributes<HTMLInputElement>)}
        {f.date_end && <p className={DATE_HINT}>{translateText(fmtDateZh(f.date_end))}</p>}
      </F>
      <F label={tr("集合時間 Muster（屬開始日期，時分）")}><Time24 value={f.muster_time} onChange={(v) => setF((p) => ({ ...p, muster_time: v }))} testId="input-op-muster" label="集合時間" /></F>
      <F label={tr("截止報名時間 Deadline（必填，時分）*")}>
        <div className="space-y-2">
          <input className="input" type="date" value={(f.deadline || '').slice(0, 10) || f.date || ''}
            onChange={(e) => setF((p) => ({ ...p, deadline: combineDeadline(e.target.value, dlTime || '23:59') }))} data-testid="input-op-deadline-date" />
          {((f.deadline || '').slice(0, 10) || f.date) && <p className={DATE_HINT}>{translateText(fmtDateZh((f.deadline || '').slice(0, 10) || f.date || ''))}</p>}
          <Time24 required value={dlTime} onChange={(v) => setF((p) => ({ ...p, deadline: combineDeadline((p.deadline || '').slice(0, 10) || p.date || '', v) }))} testId="input-op-deadline-time" label="截止報名時間" />
        </div>
      </F>
      <F label={timeLabel('start', f.date || '')}>
        <Time24 value={f.op_start} onChange={(v) => setF((p) => ({ ...p, op_start: v }))} testId="input-op-start" label="開始時間" />
      </F>
      <F label={timeLabel('end', f.date_end || f.date || '')}>
        <Time24 value={f.dismiss_time} onChange={(v) => setF((p) => ({ ...p, dismiss_time: v }))} testId="input-op-dismiss" label="結束時間" />
      </F>

      <H t={tr("2. 地 Location")} />
      <F label={tr("集合地點 Assembly Point")} span>{inp('assembly_point', { placeholder: tr('例：民安隊總部'), 'data-testid': 'input-op-assembly' } as React.InputHTMLAttributes<HTMLInputElement>)}</F>
      <F label={tr("行動地點（中文）")}>{inp('location', { placeholder: tr('例：尖沙咀海濱長廊'), 'data-testid': 'input-op-location' } as React.InputHTMLAttributes<HTMLInputElement>)}</F>
      <F label={tr("行動地點（英文）")}>{inp('location_en', { 'data-testid': 'input-op-location-en' } as React.InputHTMLAttributes<HTMLInputElement>)}</F>

      <H t={tr("3. 人 Manpower")} />
      <CommanderSelect
        label={tr("行動指揮官 OIC")}
        value={f.oic || ''}
        casValue={f.oic_cas || ''}
        members={members}
        disabled={!canAssignCommanders}
        testId="select-op-oic"
        onChange={(labelVal, cas) => setF((p) => ({ ...p, oic: labelVal, oic_cas: cas }))}
      />
      <CommanderSelect
        label={tr("行動副指揮 2nd-IC")}
        value={f.deputy || ''}
        casValue={f.deputy_cas || ''}
        members={members}
        disabled={!canAssignCommanders}
        testId="select-op-deputy"
        onChange={(labelVal, cas) => setF((p) => ({ ...p, deputy: labelVal, deputy_cas: cas }))}
      />
      <CommanderSelect
        label={tr("行動副指揮 3rd-IC")}
        value={f.third_ic || ''}
        casValue={f.third_ic_cas || ''}
        members={members}
        disabled={!canAssignCommanders}
        testId="select-op-third-ic"
        onChange={(labelVal, cas) => setF((p) => ({ ...p, third_ic: labelVal, third_ic_cas: cas }))}
      />
      <div className="hidden sm:block" aria-hidden="true" />
      <F label={tr("行動總實力 Total Strength（長官 + 隊員）")}>
        <div className="flex gap-2">
          <input className="input !w-24" type="number" min={0} placeholder={tr("長官")} value={splitStrength(f.manpower_total).officers} data-testid="input-op-total-officers"
            onChange={(e) => setF((p) => ({ ...p, manpower_total: joinStrength(e.target.value, splitStrength(p.manpower_total).members) }))} />
          <span className="self-center text-slate-500">+</span>
          <input className="input" type="number" min={0} placeholder={tr("隊員數")} value={splitStrength(f.manpower_total).members} data-testid="input-op-manpower-total"
            onChange={(e) => setF((p) => ({ ...p, manpower_total: joinStrength(splitStrength(p.manpower_total).officers, e.target.value) }))} />
        </div>
      </F>
      <F label={tr("招募實力 Recruit Strength（長官 + 隊員）*")}>
        <div className="flex gap-2">
          <input className="input !w-24" type="number" min={0} placeholder={tr("長官")} value={f.recruit_officers || ''} data-testid="input-op-recruit-officers"
            onChange={(e) => setF((p) => ({ ...p, recruit_officers: e.target.value }))} />
          <span className="self-center text-slate-500">+</span>
          <input className="input" type="number" min={0} placeholder={tr("隊員數 *")} value={f.manpower || ''} data-testid="input-op-manpower"
            onChange={(e) => applySuggest({ manpower: e.target.value })} />
        </div>
        <p className="mt-1 text-xs text-slate-500">{tr("報名正選上限取隊員數；KB0 長官由中隊指揮官自選。")}</p>
      </F>
      <F label={tr("主隊 Home Team *")}>
        <select className="input" value={f.home_team || 'KB1'} data-testid="select-op-home-team" onChange={(e) => applySuggest({ home_team: e.target.value })}>
          {QUOTA_PLATOONS.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </F>
      <F label={tr("KB 是否行動主隊 *")}>
        <select className="input" value={f.kb_is_main || 'Y'} data-testid="select-op-kb-is-main" onChange={(e) => applySuggest({ kb_is_main: e.target.value })}>
          <option value="Y">{tr("是（KB 為行動主隊）")}</option>
          <option value="N">{tr("否（支援友隊）")}</option>
        </select>
      </F>
      <div className="flex items-end sm:col-span-2">
        <button type="button" className="btn-outline" data-testid="button-suggest-quota" onClick={() => applySuggest({})}>{tr("重新填入建議名額")}</button>
      </div>
      <h4 className="text-xs font-semibold text-slate-600 sm:col-span-2">{tr("各分隊正選及後備人數（建議，可改）")}</h4>
      <QuotaEditor f={f} set={(k, v) => setF((p) => ({ ...p, [k]: v }))} />
      {hasQuota(f) && <ReserveOrder f={f} set={(v) => setF((p) => ({ ...p, reserve_order: v }))} />}

      <h4 className="mt-1 text-xs font-medium text-slate-500 sm:col-span-2" data-testid="op-attendance-heading">{tr("報更時間 Attendance Options")}</h4>
      <div className="flex flex-wrap gap-3 sm:col-span-2" data-testid="op-time-ticks">
        {TIME_TICK_OPTIONS.map(({ key, label }) => (
          <label key={key} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={(f[key] as string) === 'Y'} onChange={(e) => setF((p) => ({ ...p, [key]: e.target.checked ? 'Y' : '' }))} data-testid={'checkbox-op-' + key} />
            {tr("提供「")}{translateText(label)}」
          </label>
        ))}
      </div>
      {f.allow_early_leave === 'Y' && (
        <div className="border-l-2 border-navy-200 pl-3 sm:col-span-2" data-testid="op-early-leave-time-block">
          <div className="sm:max-w-xs">
            <label className="label">{tr("早走時間")}</label>
            <Time24 value={f.early_leave_time} onChange={(v) => setF((p) => ({ ...p, early_leave_time: v }))} testId="input-op-early-leave-time" label="早走時間" />
          </div>
          <p className="mt-1 text-xs text-slate-500">{tr("此時間屬於「提供早走」。")}</p>
        </div>
      )}

      <H t={tr("4. 制服飾")} />
      <div className="sm:col-span-2" data-testid="op-uniforms">
        <span className="label">{tr("制服（可多選）Uniform *")}</span>
        <div className="mt-1 flex flex-wrap gap-2">
          {UNIFORMS.map((u) => {
            const on = splitList(f.uniform).includes(u);
            return (
              <label key={u} className={'cursor-pointer rounded-md border px-2.5 py-1.5 text-sm ' + (on ? 'border-navy-600 bg-navy-50 text-navy-800' : 'border-slate-300')}>
                <input type="checkbox" className="sr-only" checked={on} onChange={() => toggleUniform(u)} />
                {translateText(zh(u))}
              </label>
            );
          })}
        </div>
      </div>
      <div className="sm:col-span-2" data-testid="op-dress-extras">
        <span className="label">{tr("裝備（按分類選擇，可選多項）")}</span>
        <div className="mt-1 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {DRESS_EXTRA_GROUPS.map((g) => {
            const known = DRESS_EXTRA_GROUPS.flatMap((x) => x.items);
            const extras = splitList(f.dress_extras);
            const items = g.cat === '個人裝備' ? [...g.items, ...extras.filter((x) => !known.includes(x))] : g.items;
            return (
              <div key={g.cat}>
                <p className="mb-1 text-xs font-semibold text-slate-600">{translateText(g.cat)}</p>
                <div className="flex flex-wrap gap-2">
                  {items.map((x) => {
                    const on = extras.includes(x);
                    return (
                      <label key={x} className={'cursor-pointer rounded-md border px-2.5 py-1.5 text-sm ' + (on ? 'border-navy-600 bg-navy-50' : 'border-slate-300')}>
                        <input type="checkbox" className="sr-only" checked={on} onChange={() => {
                          setF((p) => { const list = splitList(p.dress_extras).filter((y) => y !== x); return { ...p, dress_extras: (on ? list : [...list, x]).join(',') }; });
                        }} />
                        {translateText(zh(x))}
                      </label>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <H t={tr("5. 食 Meals")} />
      <F label={tr("膳食安排 Meal")} span>
        <select className="input" value={normalizeMealMode(f.meal_mode)} onChange={(e) => setF((p) => ({ ...p, meal_mode: e.target.value }))} data-testid="select-op-meal">
          <option value="">{tr("— 請選擇 —")}</option>
          {MEAL_MODES.map((m) => <option key={m} value={m}>{translateText(m)}</option>)}
        </select>
      </F>

      <H t={tr("6. 住 Overnight")} />
      <F label={tr("總部夜間逗留申請")} span>
        <select className="input" value={f.overnight_allowed || 'N'} data-testid="select-op-overnight" onChange={(e) => {
          const v = e.target.value;
          setF((p) => ({ ...p, overnight_allowed: v }));
          if (v === 'Y') setHqPopup(OVERNIGHT_HQ_HINT);
        }}>
          <option value="N">{tr("不提供夜間逗留")}</option>
          <option value="Y">{tr("提供總部夜間逗留")}</option>
        </select>
      </F>
      {f.overnight_allowed === 'Y' && (
        <>
          <F label={tr("休息地方")} span>{inp('overnight_location', { placeholder: tr('例：九龍區總部休息室') })}</F>
          <div className="grid grid-cols-2 gap-2 sm:col-span-2">
            <F label={tr("由")}><Time24 value={f.overnight_from} onChange={(v) => setF((p) => ({ ...p, overnight_from: v }))} label="由" /></F>
            <F label={tr("至翌日")}><Time24 value={f.overnight_to} onChange={(v) => setF((p) => ({ ...p, overnight_to: v }))} label="至翌日" /></F>
          </div>
        </>
      )}

      <H t={tr("7. 行 Transport & Parking")} />
      <F label={tr("交通安排 Transport")} span>
        <select className="input" value={f.transport_mode || ''} onChange={(e) => setF((p) => ({ ...p, transport_mode: e.target.value }))} data-testid="select-op-transport">
          <option value="">{tr("— 請選擇 —")}</option>
          {TRANSPORT_MODES.map((m) => <option key={m} value={m}>{translateText(m)}</option>)}
        </select>
      </F>
      {transportProvided(f) && (
        <>
          <F label={tr("司機名稱")}>{inp('vehicle_driver', { placeholder: tr('例：黃志強') })}</F>
          <F label={tr("司機電話")}>{inp('vehicle_phone', { placeholder: tr('例：91234567') })}</F>
          <F label={tr("車輛類型")}>{inp('vehicle_kind', { placeholder: tr('例：16座小巴') })}</F>
          <F label={tr("車牌號碼")}>{inp('vehicle_plate', { placeholder: tr('例：AB1234') })}</F>
        </>
      )}
      <F label={tr("總部泊車申請")} span>
        <select className="input" value={f.parking_provided || 'N'} data-testid="select-op-parking" onChange={(e) => {
          const v = e.target.value;
          setF((p) => ({ ...p, parking_provided: v }));
          if (v === 'Y') setHqPopup(PARKING_HQ_HINT);
        }}>
          <option value="N">{tr("不提供總部泊車申請")}</option>
          <option value="Y">{tr("提供總部泊車申請")}</option>
        </select>
      </F>

      <div className="pt-2 sm:col-span-2">
        <button type="submit" disabled={busy} className="btn-primary w-full" data-testid="button-save-op">{busy ? tr('儲存中…') : tr('儲存行動 Save Operation')}</button>
      </div>
    </form>
  );
}

/** 長官手動為隊員報名（PS-03 / OC-05 / CC-11：不可揀正選／後備，按加入時間排次序） */
function AddReg({ op, onAdded }: { op: Operation; onAdded: () => void }) {
  const [cas, setCas] = useState('');
  const [meal, setMeal] = useState(mealProvided(op));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (!cas.trim()) return setErr('請輸入隊員編號 CAS No.');
    setBusy(true);
    try {
      await call('admin.addRegistration', { op_id: op.id, cas_no: cas.trim(), meal, meal_pref: meal ? '一般 Normal' : '' });
      onAdded();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="space-y-3 text-sm">
      <ErrorBox msg={err} />
      <p className="text-xs text-slate-500">{tr("長官手動加入報名將按加入時間自動排入報名次序（不可預先揀選正選／後備）。")}</p>
      <div>
        <label className="label">{tr("隊員編號 CAS No. *")}</label>
        <input className="input" value={cas} onChange={(e) => setCas(e.target.value)} placeholder={tr("例：90102")} data-testid="input-add-cas" />
      </div>
      {mealProvided(op) && (
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={meal} onChange={(e) => setMeal(e.target.checked)} /> {tr("需要膳食")}</label>
      )}
      <button type="submit" disabled={busy} className="btn-primary w-full" data-testid="button-submit-add-reg">{busy ? tr('加入中…') : tr('加入報名')}</button>
    </form>
  );
}

/** 長官修改隊員報名選項 Modal（PS-05 / OC-10 / CC-24：同隊員時限，完成無需 WhatsApp 提示） */
function AdminEditRegModal({ op, reg, onClose, onSaved }: { op: Operation; reg: Registration; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    meal: reg.meal === 'Y',
    meal_pref: reg.meal_pref || '一般 Normal',
    parking: reg.parking === 'Y',
    vehicle_no: reg.vehicle_no || '',
    vehicle_type: reg.vehicle_type || '私家車',
    contact_phone: reg.contact_phone || '',
    park_from: reg.park_from || op.muster_time || '',
    park_to: reg.park_to || op.dismiss_time || '',
    overnight: reg.overnight === 'Y',
    early_leave: reg.early_leave === 'Y',
    early_leave_time: reg.early_leave_time || op.early_leave_time || '',
    late_arrival: reg.late_arrival === 'Y',
    self_arrive: reg.self_arrive === 'Y',
    remarks: reg.remarks || '',
    admin_remarks: reg.admin_remarks || '',
  });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      await call('admin.updateRegistration', { reg_id: reg.id, patch: f });
      onSaved();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <Modal title={tr`修改隊員報名選項 — ${reg.platoon} ${reg.name}（${reg.cas_no}）`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 text-sm">
        <ErrorBox msg={err} />
        <div className="flex flex-wrap gap-3">
          {op.allow_early_leave === 'Y' && <label className="flex items-center gap-1.5"><input type="checkbox" checked={f.early_leave} onChange={(e) => setF((p) => ({ ...p, early_leave: e.target.checked }))} /> {tr("早走")}</label>}
          {op.allow_early_leave === 'Y' && f.early_leave && (
            <label className="flex items-center gap-1.5">{tr("早走時間")}<Time24 value={f.early_leave_time} onChange={(v) => setF((p) => ({ ...p, early_leave_time: v }))} testId="input-admin-early-leave-time" label="早走時間" /></label>
          )}
          {op.allow_late_arrival === 'Y' && <label className="flex items-center gap-1.5"><input type="checkbox" checked={f.late_arrival} onChange={(e) => setF((p) => ({ ...p, late_arrival: e.target.checked }))} /> {tr("遲到")}</label>}
          {op.allow_self_arrive === 'Y' && <label className="flex items-center gap-1.5"><input type="checkbox" checked={f.self_arrive} onChange={(e) => setF((p) => ({ ...p, self_arrive: e.target.checked }))} /> {tr("自行到場")}</label>}
        </div>
        {mealProvided(op) && (
          <div className="space-y-1.5 rounded border border-slate-200 p-2.5">
            <label className="flex items-center gap-2"><input type="checkbox" checked={f.meal} onChange={(e) => setF((p) => ({ ...p, meal: e.target.checked }))} /> {tr("需要膳食")}</label>
            {f.meal && (
              <select className="input" value={f.meal_pref} onChange={(e) => setF((p) => ({ ...p, meal_pref: e.target.value }))}>
                <option value={"一般 Normal"}>{tr("一般 Normal")}</option><option value={"素食 Vegetarian"}>{tr("素食 Vegetarian")}</option><option value={"清真 Halal"}>{tr("清真 Halal")}</option><option value={"不要牛肉 No Beef"}>{tr("不要牛肉 No Beef")}</option>
              </select>
            )}
          </div>
        )}
        {parkingProvided(op) && (
          <div className="space-y-1.5 rounded border border-slate-200 p-2.5">
            <label className="flex items-center gap-2"><input type="checkbox" checked={f.parking} onChange={(e) => setF((p) => ({ ...p, parking: e.target.checked }))} /> {tr("申請總部泊車")}</label>
            {f.parking && (
              <div className="grid grid-cols-2 gap-2">
                <input className="input" placeholder={tr("車牌 *")} value={f.vehicle_no} onChange={(e) => setF((p) => ({ ...p, vehicle_no: e.target.value }))} />
                <input className="input" placeholder={tr("8位電話 *")} value={f.contact_phone} onChange={(e) => setF((p) => ({ ...p, contact_phone: e.target.value }))} />
              </div>
            )}
          </div>
        )}
        {op.overnight_allowed === 'Y' && (
          <label className="flex items-center gap-2"><input type="checkbox" checked={f.overnight} onChange={(e) => setF((p) => ({ ...p, overnight: e.target.checked }))} /> {tr("申請總部夜間逗留")}</label>
        )}
        <div><label className="label">{tr("隊員備註")}</label><input className="input" value={f.remarks} onChange={(e) => setF((p) => ({ ...p, remarks: e.target.value }))} /></div>
        <div><label className="label">{tr("後台備註")}</label><input className="input" value={f.admin_remarks} onChange={(e) => setF((p) => ({ ...p, admin_remarks: e.target.value }))} /></div>
        <button type="submit" disabled={busy} className="btn-primary w-full" data-testid="button-save-admin-reg">{busy ? tr('儲存中…') : tr('儲存修改')}</button>
      </form>
    </Modal>
  );
}

/** 第 5 期：中隊指揮官修改及確認最終名單 Modal（CC-06 / CC-07 / CC-08 / CC-09 / PS-02 / v3.4） */
function RosterDraftModal({
  op,
  regs,
  onClose,
  onDone,
}: {
  op: Operation;
  regs: Registration[];
  onClose: () => void;
  onDone: () => void;
}) {
  const activeRegs = useMemo(
    () => regs.filter((r) => r.status !== 'withdrawn' && r.status !== 'cancelled'),
    [regs],
  );
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(activeRegs.map((r) => [r.id, r.draft_status || (r.status === 'confirmed' || r.status === 'waitlist' ? r.status : 'rejected')])),
  );
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [supportAlert, setSupportAlert] = useState('');

  const isConfirmed = !!op.confirmed_at;
  const locked48h = isConfirmed && hoursUntilMuster(op) <= 48;
  const cap = Math.floor(Number(op.manpower || 0));
  const reserveCap = Math.floor(cap * 0.1);
  const kb0Quota = Math.floor(Number(op.q_kb0_main || 0));

  const kb0List = activeRegs.filter((r) => r.platoon === 'KB0');
  const memberList = activeRegs.filter((r) => r.platoon !== 'KB0');

  const counts = useMemo(() => {
    let mMain = 0, mRes = 0, mRej = 0, k0Main = 0;
    activeRegs.forEach((r) => {
      const ds = draft[r.id] || 'rejected';
      if (r.platoon === 'KB0') {
        if (ds === 'confirmed') k0Main++;
      } else {
        if (ds === 'confirmed') mMain++;
        else if (ds === 'waitlist') mRes++;
        else mRej++;
      }
    });
    return { mMain, mRes, mRej, k0Main };
  }, [activeRegs, draft]);

  const regenerate = async () => {
    setBusy('regen');
    setErr('');
    try {
      await call<DraftResult>('admin.generateDraft', { op_id: op.id });
      onDone();
      onClose();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(''); }
  };

  const confirm = async () => {
    setBusy('confirm');
    setErr('');
    try {
      await call('admin.updateDraft', { op_id: op.id, changes: draft });
      const res = await call<ConfirmRosterResult>('admin.confirmRoster', { op_id: op.id });
      onDone();
      if (res.need_support_alert) {
        setSupportAlert(res.alert_message);
      } else {
        onClose();
      }
    } catch (e) { setErr((e as Error).message); } finally { setBusy(''); }
  };

  const renderRow = (r: Registration) => {
    const ds = draft[r.id] || 'rejected';
    return (
      <tr key={r.id} className={r.not_recommended === 'Y' ? 'bg-red-50/50' : ''}>
        <td className="td text-xs">{r.platoon}</td>
        <td className="td text-xs">{r.rank}</td>
        <td className="td font-mono text-xs">{r.cas_no}</td>
        <td className="td text-xs font-medium">
          {r.name} <span className="text-slate-400">{r.title}</span>
          {r.not_recommended === 'Y' && (
            <span className="ml-1.5 inline-block rounded bg-red-100 px-1.5 py-0.5 text-[11px] font-semibold text-red-700" data-testid={`tag-not-rec-${r.id}`}>
              {tr("不建議參與")}{r.not_recommended_by ? `（${r.not_recommended_by}）` : ''}
            </span>
          )}
        </td>
        <td className="td text-xs text-slate-500">{r.platoon === 'KB0' ? tr('KB0 長官') : r.reg_tier === 'main' ? tr('報名正選') : tr('報名後備')}</td>
        <td className="td">
          <select
            className="input !w-auto py-1 text-xs"
            value={ds}
            disabled={locked48h || !!busy}
            onChange={(e) => setDraft((p) => ({ ...p, [r.id]: e.target.value }))}
            data-testid={`select-draft-${r.id}`}
          >
            {Object.entries(DRAFT_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{translateText(v.zh)}</option>)}
          </select>
        </td>
      </tr>
    );
  };

  return (
    <Modal title={tr`修改及確認最終名單 — ${opTitle(op)}`} onClose={onClose} wide>
      <div className="space-y-4 text-sm">
        <ErrorBox msg={err} />
        {supportAlert && (
          <div className="rounded-md border-2 border-red-400 bg-red-50 p-3 text-sm text-red-900" data-testid="support-alert-banner">
            <p className="font-semibold">{tr("⚠ 請求友隊支援通知")}</p>
            <p className="mt-1">{translateText(supportAlert)}</p>
            <button className="btn-primary mt-2 py-1 text-xs" onClick={onClose}>{tr("知道了並關閉")}</button>
          </div>
        )}
        {locked48h && (
          <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {tr("距離集合時間不足 48 小時，名單確認後不可再在系統調整。")}</div>
        )}
        <div className="flex flex-wrap gap-2 rounded-md bg-slate-50 p-3 text-xs">
          <Badge cls="bg-emerald-50 text-emerald-700 ring-emerald-200">{tr("隊員正選：")}{counts.mMain} / {cap || tr('不限')}</Badge>
          <Badge cls="bg-amber-50 text-amber-800 ring-amber-200">{tr("隊員後備：")}{counts.mRes}{tr("（建議上限")}{' '}{reserveCap}）</Badge>
          <Badge cls="bg-red-50 text-red-700 ring-red-200">{tr("未能入選：")}{counts.mRej}</Badge>
          <Badge cls="bg-navy-50 text-navy-700 ring-navy-200">{tr("KB0 長官自選：")}{counts.k0Main}{tr("（名額")}{' '}{kb0Quota}）</Badge>
        </div>

        {kb0List.length > 0 && (
          <div>
            <h4 className="mb-1 text-xs font-semibold text-navy-800">{tr("KB0 長官（由中隊指揮官自選，計入 KB0 名額）")}</h4>
            <div className="overflow-x-auto rounded border border-slate-200">
              <table className="w-full border-collapse">
                <thead><tr>{[tr('分隊'), tr('職級'), 'CAS No.', tr('姓名'), tr('類別'), tr('名單安排')].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                <tbody>{kb0List.map(renderRow)}</tbody>
              </table>
            </div>
          </div>
        )}

        <div>
          <h4 className="mb-1 text-xs font-semibold text-navy-800">{tr("KB1–KB4 隊員名單草稿（「不建議參與」標記只作提示，不影響自動排序）")}</h4>
          {memberList.length === 0 ? <p className="text-xs text-slate-500">{tr("暫無隊員報名。")}</p> : (
            <div className="overflow-x-auto rounded border border-slate-200">
              <table className="w-full border-collapse">
                <thead><tr>{[tr('分隊'), tr('職級'), 'CAS No.', tr('姓名'), tr('報名次序類別'), tr('名單安排')].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                <tbody>{memberList.map(renderRow)}</tbody>
              </table>
            </div>
          )}
        </div>

        <div className="flex flex-wrap justify-between gap-2 pt-2">
          <button type="button" className="btn-outline text-xs" disabled={locked48h || !!busy} onClick={regenerate} data-testid="button-regen-draft">
            {busy === 'regen' ? tr('重排中…') : tr('重新按補位規則生成草稿')}
          </button>
          <div className="flex gap-2">
            <button type="button" className="btn-ghost text-xs" onClick={onClose}>{tr("取消")}</button>
            <button type="button" className="btn-primary" disabled={locked48h || !!busy} onClick={confirm} data-testid="button-confirm-roster">
              {busy === 'confirm' ? tr('確認中…') : tr('確認最終名單 Confirm Roster')}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function WhatsAppPanel({ op, regs, onClose }: { op: Operation; regs: Registration[]; onClose: () => void }) {
  const [tab, setTab] = useState<'roster' | 'recruit' | 'remind'>('roster');
  const [copied, setCopied] = useState(false);
  const text = translateText(localizeOpText(op, tab === 'roster' ? waRoster(op, regs) : tab === 'recruit' ? waRecruit(op) : waReminder(op, regs)));
  const copy = () => { navigator.clipboard?.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1800); };
  return (
    <Modal title={tr("WhatsApp 訊息範本")} onClose={onClose} wide>
      <div className="space-y-3">
        <Tabs value={tab} onChange={setTab} items={[{ id: 'roster', label: '最終名單' }, { id: 'recruit', label: '招募通告' }, { id: 'remind', label: '集合提示' }]} />
        <textarea className="input font-mono text-xs" rows={14} readOnly value={text} />
        <button className="btn-primary w-full" onClick={copy}>{copied ? tr('已複製 ✓') : tr('複製訊息 Copy')}</button>
      </div>
    </Modal>
  );
}

function OpManage({ op, user, onBack, onEdit, onChanged }: { op: Operation; user: User; onBack: () => void; onEdit: () => void; onChanged: () => void }) {
  const [regs, setRegs] = useState<Registration[] | null>(null);
  const [err, setErr] = useState('');
  const [sortBy, setSortBy] = useState<'order' | 'platoon' | 'rank' | 'cas'>('order');
  const [filterSt, setFilterSt] = useState<'active' | 'all' | 'withdrawn' | 'cancelled'>('active');
  const [addOpen, setAddOpen] = useState(false);
  const [editReg, setEditReg] = useState<Registration | null>(null);
  const [draftOpen, setDraftOpen] = useState(false);
  const [earlyDraftAsk, setEarlyDraftAsk] = useState(false);
  const [cancelAsk, setCancelAsk] = useState(false);
  const [waOpen, setWaOpen] = useState(false);
  const [noticesOpen, setNoticesOpen] = useState(false);
  const [formsOpen, setFormsOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [alertMsg, setAlertMsg] = useState('');
  const [busy, setBusy] = useState('');

  const loadRegs = useCallback(() => {
    setErr('');
    call<Registration[]>('admin.listRegistrations', { op_id: op.id }).then(setRegs).catch((e) => setErr(e.message));
  }, [op.id]);
  useEffect(() => { loadRegs(); }, [loadRegs]);

  const isCommander = user.role === 'admin';
  const isOpCmd = !!op.is_op_commander;
  const isCancelled = op.status === 'cancelled';
  const isConfirmed = !!op.confirmed_at;
  const canEditOp = !isCancelled && (isCommander || isOpCmd);
  const canManualAdd = !isCancelled && op.status === 'open' && !op.draft_at && !op.confirmed_at;
  const canForms = isCommander || isOpCmd;

  const sortedRegs = useMemo(() => {
    const base = (regs || []).filter((r) => {
      if (filterSt === 'active') return r.status !== 'withdrawn' && r.status !== 'cancelled';
      if (filterSt === 'withdrawn') return r.status === 'withdrawn';
      if (filterSt === 'cancelled') return r.status === 'cancelled';
      return true;
    });
    const list = [...base];
    if (sortBy === 'platoon') list.sort((a, b) => a.platoon.localeCompare(b.platoon) || rankWeight(a.rank) - rankWeight(b.rank) || Number(a.cas_no) - Number(b.cas_no));
    else if (sortBy === 'rank') list.sort((a, b) => rankWeight(a.rank) - rankWeight(b.rank) || a.platoon.localeCompare(b.platoon) || Number(a.cas_no) - Number(b.cas_no));
    else if (sortBy === 'cas') list.sort((a, b) => Number(a.cas_no) - Number(b.cas_no));
    return list;
  }, [regs, sortBy, filterSt]);

  const handleEditOpClick = () => {
    if (!isCommander && isOpCmd && hoursUntilMuster(op) <= 24) {
      setAlertMsg('距離集合時間不足 24 小時，不可在系統修改行動資料，請直接修改文件或以 WhatsApp 通知相關人員。');
      return;
    }
    onEdit();
  };

  const doEarlyDraft = async () => {
    setBusy('draft');
    setErr('');
    try {
      await call<DraftResult>('admin.generateDraft', { op_id: op.id });
      setEarlyDraftAsk(false);
      onChanged();
      loadRegs();
      setDraftOpen(true);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(''); }
  };

  const doCancelOp = async () => {
    setBusy('cancel');
    setErr('');
    try {
      await call('admin.cancelOperation', { op_id: op.id });
      setCancelAsk(false);
      onChanged();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(''); }
  };

  const toggleNotRec = async (r: Registration) => {
    setErr('');
    try {
      await call('admin.setNotRecommended', { reg_id: r.id, flag: r.not_recommended !== 'Y' });
      loadRegs();
    } catch (e) { setErr((e as Error).message); }
  };

  const proxyCancelOrWithdraw = async (r: Registration) => {
    setErr('');
    try {
      await call(isConfirmed ? 'admin.withdrawRegistration' : 'admin.cancelRegistration', { reg_id: r.id });
      loadRegs();
      onChanged();
    } catch (e) {
      const msg = (e as Error).message;
      if (msg.includes('WhatsApp')) setAlertMsg(msg);
      else setErr(msg);
    }
  };

  const exportRoll = () => {
    if (!regs) return;
    exportXlsx(`NominalRoll_${op.date}_${op.id}.xlsx`, [{ name: 'NominalRoll', rows: nominalRollRows(op, regs).map((row) => row.map((c) => (typeof c === 'string' ? translateText(c) : c))) }]);
  };

  return (
    <div className="space-y-4">
      {alertMsg && (
        <Modal title={tr("系統提示")} onClose={() => setAlertMsg('')}>
          <div className="space-y-3 text-sm">
            <p className="text-amber-950">{translateText(alertMsg)}</p>
            <button className="btn-primary w-full" onClick={() => setAlertMsg('')}>{tr("知道了")}</button>
          </div>
        </Modal>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-start" data-testid="op-manage-actions">
        <button className="btn-ghost self-start" onClick={onBack}>{tr("← 返回列表")}</button>
        <div className="hidden flex-1 sm:block" />
        <div className="flex flex-wrap items-center gap-2" data-group="view">
          <button className="btn-outline" onClick={() => setDetailOpen(true)}>{tr("行動詳情")}</button>
          {canEditOp && <button className="btn-outline" onClick={handleEditOpClick} data-testid="button-edit-op">{tr("修改行動")}</button>}
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:border-l sm:border-slate-200 sm:pl-2" data-group="output">
          <button className="btn-outline" onClick={exportRoll} disabled={!regs} data-testid="button-export-roll">{tr("匯出名單")}</button>
          <button className="btn-outline" onClick={() => setNoticesOpen(true)} data-testid="button-notices">{tr("通知同報告")}</button>
          <button className="btn-outline" onClick={() => setWaOpen(true)} disabled={!regs} data-testid="button-whatsapp">{tr("WhatsApp 範本")}</button>
          {canForms && !isCancelled && <button className="btn-outline" onClick={() => setFormsOpen(true)} disabled={!regs} data-testid="button-forms">{tr("泊車／夜間逗留申請")}</button>}
        </div>
        {isCommander && !isCancelled && ((op.status === 'open' && !op.draft_at && !op.confirmed_at) || op.draft_at || op.confirmed_at) && (
          <div className="flex flex-wrap items-center gap-2 sm:border-l sm:border-slate-200 sm:pl-2" data-group="roster">
            {op.status === 'open' && !op.draft_at && !op.confirmed_at && (
              <button className="btn-accent" onClick={() => setEarlyDraftAsk(true)} data-testid="button-early-draft">{tr("提早輸出名單草稿")}</button>
            )}
            {(op.draft_at || op.confirmed_at) && (
              <button className="btn-primary" onClick={() => setDraftOpen(true)} data-testid="button-open-draft">{tr("修改及確認最終名單")}</button>
            )}
          </div>
        )}
        {isCommander && !isCancelled && (
          <div className="flex flex-wrap items-center gap-2 sm:border-l sm:border-slate-200 sm:pl-2" data-group="cancel">
            <button className="rounded-md border border-red-300 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50" onClick={() => setCancelAsk(true)} data-testid="button-cancel-op">{tr("取消行動")}</button>
          </div>
        )}
      </div>

      {isCancelled && (
        <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800" data-testid="cancelled-op-banner">
          <b>{tr("此行動已取消：")}</b>{tr("所有報名、修改及名單操作已停止；已取消紀錄保留於後台並對隊員隱藏，請由中隊指揮官自行通知隊員。")}</div>
      )}

      <div className="card p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-xs font-medium text-ember-700">{translateText(zh(op.type))}</p>
            <h2 className="text-lg font-semibold text-navy-800">{opTitle(op)}</h2>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Badge cls={OP_STATUS[op.status]?.cls}>{OP_STATUS[op.status]?.zh}</Badge>
            {op.roster_stage === 'draft' && <Badge cls="bg-amber-50 text-amber-800 ring-amber-200">{tr("名單草稿待確認")}</Badge>}
            {op.roster_stage === 'confirmed' && <Badge cls="bg-emerald-50 text-emerald-700 ring-emerald-200">{tr("最終名單已確認")}{' '}{fmtDT(op.confirmed_at || '')}</Badge>}
          </div>
        </div>
        <p className="mt-1 text-sm text-slate-600">
          {translateText(fmtDate(op.date))} {tr("· 集合")}{' '}{op.muster_time} · {translateText(op.assembly_point || opLocation(op))} {tr("· 招募實力")}{' '}{fmtRecruitStrength(op) || tr('不限')} {tr("人 · 主隊")}{' '}{op.home_team || 'KB1'}（{op.kb_is_main === 'N' ? tr('支援友隊') : tr('KB 為主隊')}）
        </p>
        <p className="mt-0.5 text-xs text-slate-500">
          OIC：{op.oic || '—'} · 2nd-IC：{op.deputy || '—'} · 3rd-IC：{op.third_ic || '—'} {tr("· 截止：")}{fmtDT(op.deadline)}
        </p>
      </div>

      <ErrorBox msg={err} />

      <div className="flex flex-wrap items-center gap-2">
        <select className="input !w-auto text-xs" value={sortBy} onChange={(e) => setSortBy(e.target.value as 'order' | 'platoon' | 'rank' | 'cas')} data-testid="select-sort-regs">
          <option value="order">{tr("排序：報名次序")}</option>
          <option value="platoon">{tr("排序：分隊 Platoon")}</option>
          <option value="rank">{tr("排序：職級 Rank")}</option>
          <option value="cas">{tr("排序：CAS No.")}</option>
        </select>
        <select className="input !w-auto text-xs" value={filterSt} onChange={(e) => setFilterSt(e.target.value as 'active' | 'all' | 'withdrawn' | 'cancelled')} data-testid="select-filter-regs">
          <option value="active">{tr("顯示：有效報名")}</option>
          <option value="all">{tr("顯示：全部紀錄")}</option>
          <option value="withdrawn">{tr("顯示：已退出")}</option>
          <option value="cancelled">{tr("顯示：已取消報名")}</option>
        </select>
        <div className="flex-1" />
        {canManualAdd && <button className="btn-outline text-xs" onClick={() => setAddOpen(true)} data-testid="button-manual-add">{tr("＋ 手動為隊員報名")}</button>}
      </div>

      {!regs ? <Spinner /> : sortedRegs.length === 0 ? <Empty title={tr("暫無符合條件的報名紀錄。")} /> : (
        <>
        <div className="space-y-2 sm:hidden" data-testid="reg-cards">
          {sortedRegs.map((r, i) => {
            const st = STATUS_LABEL[r.status] || { zh: r.status, cls: 'bg-slate-100 text-slate-600 ring-slate-200' };
            const active = r.status !== 'withdrawn' && r.status !== 'cancelled';
            const ticks = [r.early_leave === 'Y' && (tr('早走') + (r.early_leave_time ? ' ' + r.early_leave_time : '')), r.late_arrival === 'Y' && tr('遲到'), r.self_arrive === 'Y' && tr('自行到場')].filter(Boolean).join('、');
            const extras = [r.meal === 'Y' && tr`膳:${r.meal_pref || 'Y'}`, r.parking === 'Y' && tr`泊:${r.vehicle_no}`, r.overnight === 'Y' && tr('夜宿')].filter(Boolean).join(' · ') || '—';
            return (
              <div key={r.id} className="card p-3 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium text-navy-800"><span className="mr-1 text-xs text-slate-400">{i + 1}.</span>{r.name}</p>
                    <p className="text-xs text-slate-500">{r.title} · {r.platoon} · {r.rank} · <span className="font-mono">{r.cas_no}</span></p>
                  </div>
                  <div className="shrink-0 text-right">
                    <Badge cls={st.cls}>{st.zh}</Badge>
                    {!isConfirmed && active && r.platoon !== 'KB0' && (
                      <div className="mt-0.5 whitespace-nowrap text-[10px] text-slate-400">{r.reg_tier === 'main' ? tr('報名正選') : tr('報名後備')}</div>
                    )}
                  </div>
                </div>
                <dl className="mt-2 grid grid-cols-[7.5rem_1fr] gap-x-2 gap-y-1 text-xs">
                  <dt className="text-slate-500">{tr('時間備註')}</dt><dd>{ticks || '—'}</dd>
                  <dt className="text-slate-500">{tr('膳食 / 泊車 / 逗留')}</dt><dd>{extras}</dd>
                </dl>
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                  {!isCancelled && active ? (
                    <>
                      <button className="text-navy-700 underline" onClick={() => setEditReg(r)}>{tr("修改選項")}</button>
                      <button className={r.not_recommended === 'Y' ? 'text-red-700 underline' : 'text-slate-600 underline'} onClick={() => toggleNotRec(r)}>
                        {r.not_recommended === 'Y' ? tr('取消不建議') : tr('不建議參與')}
                      </button>
                      <button className="text-red-700 underline" onClick={() => proxyCancelOrWithdraw(r)}>
                        {isConfirmed ? tr('代退出') : tr('代取消')}
                      </button>
                    </>
                  ) : <span className="text-slate-400">—</span>}
                </div>
              </div>
            );
          })}
        </div>
        <div className="card hidden overflow-x-auto sm:block">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr>
                {['#', tr('分隊'), tr('職級'), 'CAS No.', tr('姓名 / 職位'), tr('狀態'), tr('時間備註'), tr('膳食 / 泊車 / 逗留'), tr('操作')].map((h) => <th key={h} className="th">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {sortedRegs.map((r, i) => {
                const st = STATUS_LABEL[r.status] || { zh: r.status, cls: 'bg-slate-100 text-slate-600 ring-slate-200' };
                const active = r.status !== 'withdrawn' && r.status !== 'cancelled';
                const ticks = [r.early_leave === 'Y' && (tr('早走') + (r.early_leave_time ? ' ' + r.early_leave_time : '')), r.late_arrival === 'Y' && tr('遲到'), r.self_arrive === 'Y' && tr('自行到場')].filter(Boolean).join('、');
                return (
                  <tr key={r.id} data-testid={`row-reg-${r.id}`}>
                    <td className="td text-slate-400">{i + 1}</td>
                    <td className="td">{r.platoon}</td>
                    <td className="td">{r.rank}</td>
                    <td className="td font-mono">{r.cas_no}</td>
                    <td className="td font-medium">
                      {r.name} <span className="text-slate-400">{r.title}</span>
                    </td>
                    <td className="td">
                      <Badge cls={st.cls}>{st.zh}</Badge>
                      {!isConfirmed && active && r.platoon !== 'KB0' && (
                        <div className="mt-0.5 whitespace-nowrap text-[10px] text-slate-400">{r.reg_tier === 'main' ? tr('報名正選') : tr('報名後備')}</div>
                      )}
                    </td>
                    <td className="td">{ticks || '—'}</td>
                    <td className="td">
                      {[r.meal === 'Y' && tr`膳:${r.meal_pref || 'Y'}`, r.parking === 'Y' && tr`泊:${r.vehicle_no}`, r.overnight === 'Y' && tr('夜宿')].filter(Boolean).join(' · ') || '—'}
                    </td>
                    <td className="td whitespace-nowrap">
                      {!isCancelled && active ? (
                        <div className="flex flex-wrap gap-1.5">
                          <button className="text-navy-700 underline" onClick={() => setEditReg(r)} data-testid={`button-admin-edit-${r.id}`}>{tr("修改選項")}</button>
                          <button className={r.not_recommended === 'Y' ? 'text-red-700 underline' : 'text-slate-600 underline'} onClick={() => toggleNotRec(r)} data-testid={`button-not-rec-${r.id}`}>
                            {r.not_recommended === 'Y' ? tr('取消不建議') : tr('不建議參與')}
                          </button>
                          <button className="text-red-700 underline" onClick={() => proxyCancelOrWithdraw(r)} data-testid={`button-proxy-remove-${r.id}`}>
                            {isConfirmed ? tr('代退出') : tr('代取消')}
                          </button>
                        </div>
                      ) : <span className="text-slate-400">—</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      )}

      {detailOpen && <Modal title={opTitle(op)} onClose={() => setDetailOpen(false)}><OpDetails op={op} /></Modal>}
      {addOpen && (
        <Modal title={tr("手動為隊員報名")} onClose={() => setAddOpen(false)}>
          <AddReg op={op} onAdded={() => { setAddOpen(false); loadRegs(); onChanged(); }} />
        </Modal>
      )}
      {editReg && (
        <AdminEditRegModal op={op} reg={editReg} onClose={() => setEditReg(null)} onSaved={() => { setEditReg(null); loadRegs(); }} />
      )}
      {draftOpen && regs && (
        <RosterDraftModal op={op} regs={regs} onClose={() => setDraftOpen(false)} onDone={() => { loadRegs(); onChanged(); }} />
      )}
      {earlyDraftAsk && (
        <Modal title={tr("確認提早輸出名單草稿")} onClose={() => setEarlyDraftAsk(false)}>
          <div className="space-y-3 text-sm">
            <p>{tr("提早輸出名單草稿後，")}<b>{tr("報名將即時停止")}</b>{tr("（隊員及長官均不可再新增報名），系統會按補位規則生成名單草稿供中隊指揮官修改及確認。")}</p>
            <div className="flex justify-end gap-2">
              <button className="btn-ghost" onClick={() => setEarlyDraftAsk(false)}>{tr("取消")}</button>
              <button className="btn-primary" disabled={busy === 'draft'} onClick={doEarlyDraft} data-testid="button-confirm-early-draft">{busy === 'draft' ? tr('輸出中…') : tr('確定提早輸出')}</button>
            </div>
          </div>
        </Modal>
      )}
      {cancelAsk && (
        <Modal title={tr("確認取消行動")} onClose={() => setCancelAsk(false)}>
          <div className="space-y-3 text-sm">
            <p>{tr("確定要取消「")}<b>{opTitle(op)}</b>」？</p>
            <p className="text-xs text-slate-600">{tr("取消後：系統會保留行動及報名紀錄；已取消更份及報名紀錄只對隊員隱藏（包括以報名登入嘅長官）；所有操作即時停止；取消通知由中隊指揮官自行發出。")}</p>
            <div className="flex justify-end gap-2">
              <button className="btn-ghost" onClick={() => setCancelAsk(false)}>{tr("返回")}</button>
              <button className="btn-danger" disabled={busy === 'cancel'} onClick={doCancelOp} data-testid="button-confirm-cancel-op">{busy === 'cancel' ? tr('處理中…') : tr('確定取消行動')}</button>
            </div>
          </div>
        </Modal>
      )}
      {noticesOpen && <NoticesPanel op={op} regs={regs || []} user={user} onClose={() => setNoticesOpen(false)} />}
      {waOpen && regs && <WhatsAppPanel op={op} regs={regs} onClose={() => setWaOpen(false)} />}
      {formsOpen && regs && <FormsPanel op={op} regs={regs} user={user} onClose={() => setFormsOpen(false)} />}
    </div>
  );
}

function OpsAdmin({ user }: { user: User }) {
  const [ops, setOps] = useState<Operation[] | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [err, setErr] = useState('');
  const [edit, setEdit] = useState<Partial<Operation> | null>(null);
  const [sel, setSel] = useState<Operation | null>(null);
  const [q, setQ] = useState('');
  const [st, setSt] = useState('');

  const load = useCallback(() => {
    call<Operation[]>('admin.listOperations')
      .then((o) => { setOps(o); setSel((s) => (s ? o.find((x) => x.id === s.id) || null : null)); })
      .catch((e) => setErr(e.message));
  }, []);
  useEffect(() => {
    load();
    call<Member[]>('admin.listMembers').then(setMembers).catch(() => {});
  }, [load]);

  const isAdmin = user.role === 'admin';
  const list = (ops || []).filter((o) => (!st || o.status === st) && (!q || (o.title + (o.title_en || '') + o.location + (o.location_en || '') + o.type).toLowerCase().includes(q.toLowerCase())));

  const modal = edit && (
    <Modal title={edit.id ? tr('修改行動 Edit Operation') : tr('新增行動 New Operation')} onClose={() => setEdit(null)} wide>
      <OpForm initial={edit} members={members} canAssignCommanders={isAdmin} onSaved={() => { setEdit(null); load(); }} />
    </Modal>
  );

  if (sel) return <>{<OpManage op={sel} user={user} onBack={() => { setSel(null); load(); }} onEdit={() => setEdit(sel)} onChanged={load} />}{modal}</>;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input className="input w-full sm:!w-64" placeholder={tr("搜尋行動 Search…")} value={q} onChange={(e) => setQ(e.target.value)} data-testid="input-search-op" />
        <select className="input !w-auto" value={st} onChange={(e) => setSt(e.target.value)} data-testid="select-op-filter">
          <option value="">{tr("全部狀態（含已取消）")}</option>
          {Object.entries(OP_STATUS).map(([k, v]) => <option key={k} value={k}>{translateText(v.zh)}</option>)}
        </select>
        <div className="flex-1" />
        {isAdmin && <button className="btn-accent" onClick={() => setEdit({})} data-testid="button-new-op">{tr("＋ 新增行動")}</button>}
      </div>
      <ErrorBox msg={err} />
      {!ops ? <Spinner /> : list.length === 0 ? <Empty title={tr("未有行動")} hint={isAdmin ? tr('按「新增行動」建立第一個行動。') : ''} /> : (
        <>
        <div className="space-y-2 sm:hidden" data-testid="ops-admin-cards">
          {list.map((o) => {
            const c = o.counts || { registered: 0, confirmed: 0, waitlist: 0, rejected: 0, total: 0 };
            return (
              <button type="button" key={o.id} className="card block w-full p-3 text-left" onClick={() => setSel(o)}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs text-slate-500">{translateText(fmtDate(o.date))} · {o.muster_time}–{o.dismiss_time}</p>
                    <p className="font-medium text-navy-800">{opTitle(o)}</p>
                    <p className="text-xs text-slate-500">{translateText(zh(o.type))}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <Badge cls={OP_STATUS[o.status]?.cls}>{OP_STATUS[o.status]?.zh}</Badge>
                    {o.roster_stage === 'draft' && o.status !== 'cancelled' && <div className="mt-0.5 text-[11px] text-amber-700">{tr("草稿待確認")}</div>}
                  </div>
                </div>
                <dl className="mt-2 grid grid-cols-[6.5rem_1fr] gap-x-2 gap-y-1 text-sm">
                  <dt className="text-xs text-slate-500">{tr('集合點')}</dt><dd>{translateText(o.assembly_point) || '—'}</dd>
                  <dt className="text-xs text-slate-500">{tr('報名／確認人數')}</dt>
                  <dd>
                    {o.confirmed_at ? (
                      <><b>{tr("正選")}{' '}{c.confirmed}</b>{o.manpower ? ' / ' + o.manpower : ''}{c.waitlist ? <span className="ml-1 text-xs text-amber-700">{tr("後備")}{' '}{c.waitlist}</span> : null}</>
                    ) : (
                      <><b>{tr("已報名")}{' '}{c.registered}</b>{o.manpower ? tr` / 招募 ${o.manpower}` : ''}</>
                    )}
                  </dd>
                  <dt className="text-xs text-slate-500">{tr('截止')}</dt><dd className="text-xs">{fmtDT(o.deadline) || '—'}</dd>
                </dl>
              </button>
            );
          })}
        </div>
        <div className="card hidden overflow-x-auto sm:block">
          <table className="w-full border-collapse">
            <thead><tr>{[tr('日期'), tr('行動'), tr('集合點'), tr('報名／確認人數'), tr('截止'), tr('狀態')].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>
              {list.map((o) => {
                const c = o.counts || { registered: 0, confirmed: 0, waitlist: 0, rejected: 0, total: 0 };
                return (
                  <tr key={o.id} className="cursor-pointer hover:bg-navy-50/50" onClick={() => setSel(o)} data-testid={`row-op-${o.id}`}>
                    <td className="td whitespace-nowrap">{translateText(fmtDate(o.date))}<div className="text-xs text-slate-500">{o.muster_time}–{o.dismiss_time}</div></td>
                    <td className="td">
                      <div className="font-medium text-navy-800">{opTitle(o)}</div>
                      <div className="text-xs text-slate-500">{translateText(zh(o.type))}</div>
                    </td>
                    <td className="td text-sm">{translateText(o.assembly_point)}</td>
                    <td className="td whitespace-nowrap text-sm">
                      {o.confirmed_at ? (
                        <><b>{tr("正選")}{' '}{c.confirmed}</b>{o.manpower ? ` / ${o.manpower}` : ''}{c.waitlist ? <div className="text-xs text-amber-700">{tr("後備")}{' '}{c.waitlist}</div> : null}</>
                      ) : (
                        <><b>{tr("已報名")}{' '}{c.registered}</b>{o.manpower ? tr` / 招募 ${o.manpower}` : ''}</>
                      )}
                    </td>
                    <td className="td whitespace-nowrap text-xs">{fmtDT(o.deadline)}</td>
                    <td className="td">
                      <Badge cls={OP_STATUS[o.status]?.cls}>{OP_STATUS[o.status]?.zh}</Badge>
                      {o.roster_stage === 'draft' && o.status !== 'cancelled' && <div className="mt-0.5 text-[11px] text-amber-700">{tr("草稿待確認")}</div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      )}
      {modal}
    </div>
  );
}

const pick = (row: Record<string, unknown>, keys: string[]) => {
  const k = Object.keys(row).find((x) => keys.some((y) => x.replace(/\s|\n/g, '').toLowerCase() === y.toLowerCase()));
  return k ? String(row[k] ?? '').trim() : '';
};

function Members({ user }: { user: User }) {
  const [rows, setRows] = useState<Member[] | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [q, setQ] = useState('');
  const [pf, setPf] = useState('');
  const [resetCas, setResetCas] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmBatch, setConfirmBatch] = useState(false);
  const isCommander = user.role === 'admin';
  const load = useCallback(() => { call<Member[]>('admin.listMembers').then(setRows).catch((e) => setErr(e.message)); }, []);
  useEffect(load, [load]);

  const resetPin = async (cas: string) => {
    setErr(''); setMsg('');
    try {
      await call('admin.resetPin', { cas_no: cas });
      setMsg(`已重設 ${cas} 的秘碼，該人員下次可用隊員編號 + 職位 Title 登入並重新設定 6 位秘碼。`);
      setResetCas('');
      load();
    } catch (e) { setErr((e as Error).message); }
  };
  const resetSelected = async () => {
    setErr(''); setMsg('');
    const cas_nos = [...selected];
    if (!cas_nos.length) return;
    try {
      const r = await call<{ reset: number; missing?: string[] }>('admin.resetPin', { cas_nos });
      setMsg(`已重設 ${r.reset} 人的秘碼（下次用隊員編號 + Title 登入）。${r.missing?.length ? `找不到：${r.missing.join(', ')}` : ''}`);
      setSelected(new Set());
      setConfirmBatch(false);
      load();
    } catch (e) { setErr((e as Error).message); }
  };
  const onFile = async (file: File) => {
    setErr(''); setMsg('');
    try {
      const wb = XLSX.read(await file.arrayBuffer());
      const data = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]], { defval: '' });
      const members = data.map((r) => ({
        cas_no: pick(r, ['cas_no', 'CASNo.', 'CASNo', 'Number', '編號']),
        name: pick(r, ['name', 'Name', '姓名']),
        rank: pick(r, ['rank', 'Rank', '職級']),
        title: pick(r, ['title', 'Title', '職位']),
        platoon: pick(r, ['platoon', 'Platoon', '分隊']),
        gender: pick(r, ['gender', 'Gender', '性別']),
        qualifications: pick(r, ['qualifications', '資格']),
      })).filter((m) => m.cas_no && m.name);
      if (!members.length) throw new Error('檔案內找不到 CAS No. 及姓名欄位');
      const r = await call<{ added: number; updated: number; cleared?: number }>('admin.importMembers', { members });
      setMsg(`已匯入：新增 ${r.added} 人，更新 ${r.updated} 人${r.cleared ? `，${r.cleared} 位舊職位持有人已清空職位` : ''}`);
      load();
    } catch (e) { setErr((e as Error).message); }
  };
  const list = (rows || []).filter((m) => (!pf || m.platoon === pf) && (!q || (m.name + m.cas_no + m.title).includes(q)));
  const allCas = list.map((m) => m.cas_no);
  const allSelected = allCas.length > 0 && allCas.every((c) => selected.has(c));
  const toggleAll = () => { if (allSelected) setSelected(new Set()); else setSelected(new Set(allCas)); };
  const toggleOne = (cas: string) => {
    setSelected((prev) => { const n = new Set(prev); if (n.has(cas)) n.delete(cas); else n.add(cas); return n; });
  };
  const roleLabel = (role: string) => {
    if (role === 'admin') return '中隊指揮官';
    if (role === 'pc') return 'PC';
    if (role === 'ssl') return 'SSL';
    return '隊員';
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input className="input w-full sm:!w-56" placeholder={tr("搜尋姓名 / CAS No.")} value={q} onChange={(e) => setQ(e.target.value)} data-testid="input-search-member" />
        <select className="input !w-auto" value={pf} onChange={(e) => setPf(e.target.value)}>
          <option value="">{tr("全部分隊")}</option>{PLATOONS.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <div className="flex-1" />
        {isCommander && (
          <label className="btn-outline cursor-pointer">
            {tr("匯入 Excel")}<input type="file" accept=".xlsx,.xls,.csv" className="sr-only" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} data-testid="input-import-members" />
          </label>
        )}
      </div>
      <details className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600" data-testid="member-excel-help">
        <summary className="cursor-pointer font-medium text-navy-700">{tr("Excel 匯入及登入說明")}</summary>
        <div className="mt-1.5 space-y-1 leading-relaxed">
          <p>{tr("Excel 欄位：Rank、CAS No.、Name、Title、Gender（Platoon 可省略，會按職位推斷）。")}</p>
          <p>{tr("登入 ID 為隊員編號；首次密碼為職位 Title；登入後須自設 6 位秘碼。")}</p>
          <p>{tr("重設密碼只限中隊指揮官（可一人、多人或全選，包括長官同自己）。")}</p>
        </div>
      </details>
      {isCommander && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
          <span className="text-slate-600">{tr("已選")}{' '}{selected.size} {tr("人")}</span>
          <button type="button" className="btn-outline !py-1 !text-xs" onClick={toggleAll} data-testid="button-select-all-reset">
            {allSelected ? tr('取消全選') : tr('全選（目前列表）')}
          </button>
          {!confirmBatch ? (
            <button type="button" className="btn-outline !py-1 !text-xs text-red-700" disabled={!selected.size} onClick={() => setConfirmBatch(true)} data-testid="button-batch-reset-pin">
              {tr("批量重設秘碼")}</button>
          ) : (
            <span className="space-x-2">
              <button type="button" className="font-medium text-red-700 underline" onClick={resetSelected} data-testid="button-confirm-batch-reset-pin">{tr("確定重設已選")}</button>
              <button type="button" className="text-slate-500 underline" onClick={() => setConfirmBatch(false)}>{tr("取消")}</button>
            </span>
          )}
        </div>
      )}
      {msg && <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{translateText(msg)}</div>}
      <ErrorBox msg={err} />
      {!rows ? <Spinner /> : (
        <>
        <div className="space-y-2 sm:hidden" data-testid="member-cards">
          {list.map((m) => (
            <div key={m.cas_no} className="card p-3 text-sm">
              <div className="flex items-start gap-2">
                {isCommander && (
                  <input type="checkbox" className="mt-1" checked={selected.has(m.cas_no)} onChange={() => toggleOne(m.cas_no)} aria-label={tr`選取 ${m.cas_no}`} />
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-navy-800">{m.name}</p>
                  <dl className="mt-1 grid grid-cols-[4.5rem_1fr] gap-x-2 gap-y-1 text-xs">
                    <dt className="text-slate-500">{tr('分隊')}</dt><dd>{m.platoon}</dd>
                    <dt className="text-slate-500">{tr('職級')}</dt><dd>{m.rank}</dd>
                    <dt className="text-slate-500">CAS No.</dt><dd className="font-mono">{m.cas_no}</dd>
                    <dt className="text-slate-500">{tr('職位')}</dt><dd>{m.title}</dd>
                    <dt className="text-slate-500">{tr('姓名')}</dt><dd>{m.name}</dd>
                    <dt className="text-slate-500">{tr('性別')}</dt><dd>{m.gender}</dd>
                    <dt className="text-slate-500">{tr('權限')}</dt><dd>{translateText(roleLabel(m.role))}</dd>
                    <dt className="text-slate-500">{tr('秘碼')}</dt>
                    <dd>
                      {m.pin_set ? <span className="text-emerald-700">{tr("已設定")}</span> : <span className="text-slate-500">{tr("未設定（用 Title 首次登入）")}</span>}
                      {isCommander && m.pin_set && (resetCas === m.cas_no
                        ? <span className="ml-2"><button className="font-medium text-red-700 underline" onClick={() => resetPin(m.cas_no)}>{tr("確定重設")}</button>{' '}<button className="text-slate-500 underline" onClick={() => setResetCas('')}>{tr("取消")}</button></span>
                        : <button className="ml-2 text-navy-700 underline" onClick={() => setResetCas(m.cas_no)}>{tr("重設")}</button>)}
                    </dd>
                  </dl>
                </div>
              </div>
            </div>
          ))}
          <p className="px-1 py-1 text-xs text-slate-500">{getLang() === 'en' ? 'Total: ' + list.length : <>{tr("共")}{' '}{list.length} {tr("人")}</>}</p>
        </div>
        <div className="card hidden overflow-x-auto sm:block">
          <table className="w-full border-collapse">
            <thead><tr>
              {isCommander && <th className="th w-8"><span className="sr-only">{tr("選取")}</span></th>}
              {[tr('分隊'), tr('職級'), 'CAS No.', tr('職位'), tr('姓名'), tr('性別'), tr('權限'), tr('秘碼')].map((h) => <th key={h} className="th">{h}</th>)}
            </tr></thead>
            <tbody>
              {list.map((m) => (
                <tr key={m.cas_no}>
                  {isCommander && (
                    <td className="td">
                      <input type="checkbox" checked={selected.has(m.cas_no)} onChange={() => toggleOne(m.cas_no)} data-testid={`checkbox-reset-${m.cas_no}`} aria-label={tr`選取 ${m.cas_no}`} />
                    </td>
                  )}
                  <td className="td">{m.platoon}</td><td className="td">{m.rank}</td><td className="td font-mono">{m.cas_no}</td>
                  <td className="td">{m.title}</td><td className="td font-medium">{m.name}</td><td className="td">{m.gender}</td>
                  <td className="td text-xs">{translateText(roleLabel(m.role))}</td>
                  <td className="td whitespace-nowrap text-xs">
                    {m.pin_set ? <span className="text-emerald-700">{tr("已設定")}</span> : <span className="text-slate-500">{tr("未設定（用 Title 首次登入）")}</span>}
                    {isCommander && m.pin_set && (resetCas === m.cas_no
                      ? <span className="ml-2"><button className="font-medium text-red-700 underline" onClick={() => resetPin(m.cas_no)} data-testid={`button-confirm-reset-pin-${m.cas_no}`}>{tr("確定重設")}</button> <button className="text-slate-500 underline" onClick={() => setResetCas('')}>{tr("取消")}</button></span>
                      : <button className="ml-2 text-navy-700 underline" onClick={() => setResetCas(m.cas_no)} data-testid={`button-reset-pin-${m.cas_no}`}>{tr("重設")}</button>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-3 py-2 text-xs text-slate-500">{getLang() === 'en' ? 'Total: ' + list.length : <>{tr("共")}{' '}{list.length} {tr("人")}</>}</p>
        </div>
        </>
      )}
    </div>
  );
}

export default function AdminHome({ user }: { user: User }) {
  const [tab, setTab] = useState<'ops' | 'members'>('ops');
  return (
    <div className="space-y-4">
      <Tabs value={tab} onChange={setTab} items={[{ id: 'ops', label: '行動管理 Operations' }, { id: 'members', label: '隊員名單 Members' }]} />
      {tab === 'ops' ? <OpsAdmin user={user} /> : <Members user={user} />}
    </div>
  );
}
