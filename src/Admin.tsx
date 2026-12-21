import { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { call, DRESS_EXTRAS, fmtDate, fmtDateZh, fmtDT, dayNum, deadlineTimeOf, combineDeadline, hasQuota, MEAL_MODES, parseOrder, splitList, TRANSPORT_MODES, transportProvided, parkingProvided, UNIFORMS, TIME_TICK_OPTIONS, zh, type FinalizeResult, OP_STATUS, OP_TYPES, PLATOONS, qKey, QUOTA_PLATOONS, splitShifts, STATUS_LABEL, type Member, type Operation, type Registration, type User } from './api';
import { suggestQuotas, mainQuotaTotal, PARKING_HQ_HINT, OVERNIGHT_HQ_HINT, type QuotaTeam } from './quotaSuggest';
import { OpDetails } from './Member';
import FormsPanel from './FormsPanel';
import Reports, { nominalRollRows } from './Reports';
import { waRecruit, waReminder, waRoster } from './whatsapp';
import { Badge, ConfirmDelete, Empty, ErrorBox, Modal, Spinner, Tabs, exportXlsx } from './ui';

const EMPTY_OP: Partial<Operation> = {
  title: '', type: OP_TYPES[0], date: '', date_end: '', muster_time: '', dismiss_time: '', assembly_point: '', location: '', map_url: '',
  dress_code: '', equipment: '', meals: '', rest_area: '', transport: '', parking: '', manpower: '', manpower_total: '', recruit_officers: '',
  shifts: '', qualifications: '', oic: '', contact: '', deadline: '', approval: 'auto', status: 'open', remarks: '',
  parking_location: '民安隊總部 CAS HQ', overnight_allowed: 'N', overnight_location: '', overnight_from: '', overnight_to: '',
  q_kb0_main: '0', q_kb1_main: '', q_kb1_reserve: '', q_kb2_main: '', q_kb2_reserve: '', q_kb3_main: '', q_kb3_reserve: '', q_kb4_main: '', q_kb4_reserve: '', reserve_order: 'KB1>KB2>KB3>KB4',
  op_start: '', deputy: '', third_ic: '', uniform: '', dress_extras: '', meal_mode: '', transport_mode: '', pickup_point: '', pickup_time: '', vehicles: '', stand_down: '',
  home_team: 'KB1', kb_is_main: 'Y',
  allow_early_leave: '', allow_late_arrival: '', allow_self_arrive: '',
  parking_provided: 'N',
  vehicle_driver: '', vehicle_phone: '', vehicle_kind: '', vehicle_plate: '',
};

/** 後備次序 Reserve priority editor */
function ReserveOrder({ f, set }: { f: Partial<Operation>; set: (v: string) => void }) {
  const order = parseOrder(f.reserve_order);
  const move = (i: number, d: number) => { const l = [...order]; const j = i + d; if (j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; set(l.join('>')); };
  return (
    <div className="sm:col-span-2">
      <span className="label">後備補位次序 Reserve Priority</span>
      <div className="flex flex-wrap items-center gap-1.5" data-testid="reserve-order">
        {order.map((p, i) => {
          const noRes = !Number(f[qKey(p, 'reserve')] || 0);
          return (
            <div key={p} className="flex items-center gap-1">
              {i > 0 && <span className="text-slate-400">&gt;</span>}
              <div className={`flex items-center rounded-md border ${noRes ? 'border-dashed border-slate-300 text-slate-400' : 'border-navy-200 bg-navy-50 text-navy-800'}`}>
                <button type="button" className="px-1.5 py-1 text-xs disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`${p} 上移`} data-testid={`button-order-up-${p}`}>◀</button>
                <span className="px-1 text-sm font-semibold">{p}</span>
                <button type="button" className="px-1.5 py-1 text-xs disabled:opacity-30" disabled={i === order.length - 1} onClick={() => move(i, 1)} aria-label={`${p} 下移`} data-testid={`button-order-down-${p}`}>▶</button>
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-1 text-xs text-slate-500">正式輸出人手時，如某分隊正選有空位，先由同分隊後備補上；仍有空位時，按此次序由其他分隊後備補上（同分隊按報名先後）。虛線表示該分隊沒有後備位置（例如行動主隊）。</p>
    </div>
  );
}

/** 分隊名額設定 Platoon quota editor */
/** 分隊名額設定 Platoon quota editor（含 KB0） */
function QuotaEditor({ f, set }: { f: Partial<Operation>; set: (k: keyof Operation, v: string) => void }) {
  const need = Math.floor(Number(f.manpower || 0));
  const kb0 = Math.floor(Number(f.q_kb0_main || 0));
  const sumPlatoon = (kind: 'main' | 'reserve') => QUOTA_PLATOONS.reduce((a, p) => a + Number(f[qKey(p, kind)] || 0), 0);
  const mainTotal = mainQuotaTotal(f as Record<string, string>, f.q_kb0_main);
  return (
    <div className="sm:col-span-2">
      <div className="overflow-hidden rounded-md border border-slate-200">
        <table className="w-full border-collapse text-sm">
          <thead className="bg-slate-50"><tr><th className="th">分隊 Platoon</th><th className="th">正選 Main</th><th className="th">後備 Reserve</th></tr></thead>
          <tbody>
            <tr>
              <td className="td font-medium text-navy-800">KB0</td>
              <td className="td">
                <input type="number" min={0} step={1} inputMode="numeric" className="input !w-24 py-1" placeholder="0"
                  value={f.q_kb0_main ?? '0'} onChange={(e) => set('q_kb0_main', e.target.value)} data-testid="input-quota-KB0-main" />
              </td>
              <td className="td text-slate-400">—</td>
            </tr>
            {QUOTA_PLATOONS.map((p) => (
              <tr key={p}>
                <td className="td font-medium text-navy-800">{p}</td>
                {(['main', 'reserve'] as const).map((kind) => (
                  <td key={kind} className="td">
                    <input type="number" min={0} step={1} inputMode="numeric" className="input !w-24 py-1" placeholder="0"
                      value={(f[qKey(p, kind)] as string) || ''} onChange={(e) => set(qKey(p, kind), e.target.value)} data-testid={`input-quota-${p}-${kind}`} />
                  </td>
                ))}
              </tr>
            ))}
            <tr className="bg-slate-50 font-semibold">
              <td className="td">合計 Total{kb0 ? '（含 KB0）' : '（KB1–4）'}</td>
              <td className="td" data-testid="text-quota-main-total">{mainTotal} / {need || '—'}</td>
              <td className="td">{sumPlatoon('reserve')}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {hasQuota(f) && (
        mainTotal === need && need > 0
          ? <p className="mt-1 text-xs font-medium text-emerald-700" data-testid="text-quota-check">正選總和 {mainTotal} 人，等於招募實力（隊員）{need} 人。</p>
          : <p className="mt-1 text-xs font-medium text-red-600" data-testid="text-quota-check">{need ? `正選總和 ${mainTotal} 人，與招募實力 ${need} 人不符（${mainTotal > need ? '多' : '差'} ${Math.abs(mainTotal - need)} 人）。` : '請先填寫招募實力。'}</p>
      )}
      <p className="mt-1 text-xs text-slate-500">
        揀主隊後會預先填建議名額（可改）。KB0 預設 0；唔係 0 先計入正選總和。正選總和須等於招募實力（隊員數）。全部留空唔可以儲存（請至少用建議名額）。
      </p>
    </div>
  );
}

function F({ label, children, span }: { label: string; children: React.ReactNode; span?: boolean }) {
  return <label className={`block ${span ? 'sm:col-span-2' : ''}`}><span className="label">{label}</span>{children}</label>;
}
function OpForm({ initial, onSaved }: { initial: Partial<Operation>; onSaved: (op: Operation) => void }) {
  const [f, setF] = useState<Partial<Operation>>({ ...EMPTY_OP, ...initial });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [deadlineTime, setDeadlineTime] = useState(() => deadlineTimeOf(initial.deadline || ''));
  const inp = (k: keyof Operation, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input className="input" value={(f[k] as string) || ''} onChange={(e) => setF((p) => ({ ...p, [k]: e.target.value }))} data-testid={`input-op-${k}`} {...props} />
  );
  const area = (k: keyof Operation, ph = '') => (
    <textarea rows={2} className="input" placeholder={ph} value={(f[k] as string) || ''} onChange={(e) => setF((p) => ({ ...p, [k]: e.target.value }))} data-testid={`input-op-${k}`} />
  );

  const applySuggest = (next: Partial<Operation>) => {
    const merged = { ...f, ...next };
    const members = Math.floor(Number(merged.manpower || 0));
    const home = (merged.home_team || 'KB1') as QuotaTeam;
    if (!members || !home) { setF(merged); return; }
    const kbIsMain = (merged.kb_is_main || 'Y') === 'Y';
    const s = suggestQuotas(members, home, kbIsMain);
    const patch: Partial<Operation> = {
      ...merged,
      reserve_order: s.reserveOrder,
      q_kb0_main: merged.q_kb0_main && merged.q_kb0_main !== '' ? merged.q_kb0_main : '0',
    };
    (['KB1', 'KB2', 'KB3', 'KB4'] as QuotaTeam[]).forEach((t) => {
      patch[qKey(t, 'main')] = String(s.mains[t]);
      patch[qKey(t, 'reserve')] = String(s.reserves[t]);
    });
    setF(patch);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    if (!f.title || !f.date || !f.muster_time) return setErr('請填寫行動名稱、開始日期及集合時間');
    if (!f.date_end) return setErr('請填寫結束日期');
    if (!deadlineTime) return setErr('請填寫截止報名時間');
    const deadline = combineDeadline(f.date || '', deadlineTime);
    const uniforms = splitList(f.uniform);
    if (!uniforms.length) return setErr('請至少選擇一項制服');
    const members = Math.floor(Number(f.manpower || 0));
    if (!members) return setErr('請填寫招募實力（隊員數）');
    if (!f.home_team) return setErr('請選擇主隊');
    if (!hasQuota(f)) return setErr('各隊名額唔可以全部留空，請使用建議名額或自行填寫');
    const total = mainQuotaTotal(f as Record<string, string>, f.q_kb0_main);
    if (total !== members) return setErr('各分隊正選總和（' + total + '）必須等於招募實力（' + members + '）');
    const payload: Partial<Operation> = {
      ...f,
      deadline,
      date_end: f.date_end || f.date,
      status: f.status || 'open',
      approval: f.approval || 'auto',
      map_url: '', pickup_point: '', stand_down: '', remarks: '', transport: '', shifts: '',
    };
    if (f.vehicle_driver || f.vehicle_phone || f.vehicle_kind || f.vehicle_plate) {
      payload.vehicles = [
        f.vehicle_plate && ('車牌：' + f.vehicle_plate),
        f.vehicle_kind && ('類型：' + f.vehicle_kind),
        f.vehicle_driver && ('司機：' + f.vehicle_driver),
        f.vehicle_phone && ('電話：' + f.vehicle_phone),
      ].filter(Boolean).join(' / ');
    }
    setBusy(true);
    try { onSaved(await call<Operation>('admin.saveOperation', { op: payload })); }
    catch (x) { setErr((x as Error).message); }
    finally { setBusy(false); }
  };

  const H = ({ t }: { t: string }) => <h3 className="border-b border-slate-200 pb-1 text-sm font-semibold text-navy-700 sm:col-span-2">{t}</h3>;
  const crossDay = !!(f.date && f.date_end && f.date.slice(0, 10) !== f.date_end.slice(0, 10));
  const startDay = dayNum(f.date || '');
  const endDay = dayNum(f.date_end || f.date || '');
  const toggleUniform = (u: string) => {
    setF((p) => {
      const cur = splitList(p.uniform);
      const on = cur.includes(u);
      const next = cur.filter((x) => x !== u);
      return { ...p, uniform: (on ? next : [...next, u]).join(',') };
    });
  };
  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2" data-testid="form-op">
      <H t="行動名稱 Operation" />
      <F label="行動名稱 Operation Title *" span>{inp('title', { placeholder: '例：維園年宵市場人群管理' })}</F>

      <H t="1. 時 Time" />
      <F label="開始日期 Start Date *">
        <input className="input" type="date" value={f.date || ''} data-testid="input-op-date"
          onChange={(e) => { const date = e.target.value; setF((p) => ({ ...p, date, date_end: p.date_end || date })); }} />
        {f.date && <p className="mt-1 text-xs text-slate-500" data-testid="text-date-start-zh">{fmtDateZh(f.date)}</p>}
      </F>
      <F label="結束日期 End Date *">
        <input className="input" type="date" value={f.date_end || ''} data-testid="input-op-date_end"
          onChange={(e) => setF((p) => ({ ...p, date_end: e.target.value }))} />
        {f.date_end && <p className="mt-1 text-xs text-slate-500" data-testid="text-date-end-zh">{fmtDateZh(f.date_end)}</p>}
      </F>
      <F label={'開始時間 Start Time' + (crossDay && startDay ? '（' + startDay + '）' : '')}>{inp('op_start', { type: 'time' })}</F>
      <F label={'結束時間 End Time' + (crossDay && endDay ? '（' + endDay + '）' : '')}>{inp('dismiss_time', { type: 'time' })}</F>
      <F label="集合時間 Muster Time *（屬開始日期）">{inp('muster_time', { type: 'time' })}</F>
      <div className="hidden sm:block" />

      <H t="2. 地 Location" />
      <F label="行動地點 Operation Location">{inp('location')}</F>
      <F label="集合地點 Assembly Point">{inp('assembly_point')}</F>

      <H t="3. 人 Manpower" />
      <F label="行動性質 Type">
        <select className="input" value={f.type} onChange={(e) => setF((p) => ({ ...p, type: e.target.value }))} data-testid="select-op-type">
          {OP_TYPES.map((t) => <option key={t}>{t}</option>)}
        </select>
      </F>
      <F label="行動總實力 Total Strength" span>{inp('manpower_total', { placeholder: '例：3+67（成個行動總人數）' })}</F>
      <F label="帶隊長官 OIC">{inp('oic', { placeholder: '例：DC1/KB 陳大文' })}</F>
      <F label="帶隊副官 2nd-IC">{inp('deputy', { placeholder: '例：PC-2 李小明' })}</F>
      <F label="3rd-IC">{inp('third_ic', { placeholder: '選填' })}</F>
      <F label="招募實力 Recruit Strength *">
        <div className="flex gap-2">
          <input className="input w-20" type="number" min={0} placeholder="長官" value={f.recruit_officers || ''} data-testid="input-op-recruit_officers"
            onChange={(e) => { const officers = e.target.value; setF((p) => { const members = p.manpower || '0'; return { ...p, recruit_officers: officers, manpower_total: (officers || '0') + '+' + (members || '0') }; }); }} />
          <span className="self-center text-slate-500">+</span>
          <input className="input" type="number" min={0} placeholder="隊員數 *" value={f.manpower || ''} data-testid="input-op-manpower"
            onChange={(e) => { const manpower = e.target.value; const officers = f.recruit_officers || '0'; applySuggest({ manpower, manpower_total: officers + '+' + (manpower || '0') }); }} />
        </div>
        <p className="mt-1 text-xs text-slate-500">格式「長官＋隊員」；報名正選上限取隊員數。</p>
      </F>
      <F label="主隊 Home Team *">
        <select className="input" value={f.home_team || 'KB1'} data-testid="select-op-home-team" onChange={(e) => applySuggest({ home_team: e.target.value })}>
          {QUOTA_PLATOONS.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </F>
      <F label="KB 是否行動主隊 *">
        <select className="input" value={f.kb_is_main || 'Y'} data-testid="select-op-kb-is-main" onChange={(e) => applySuggest({ kb_is_main: e.target.value })}>
          <option value="Y">是（KB 為行動主隊）</option>
          <option value="N">否（支援友隊）</option>
        </select>
      </F>
      <div className="flex items-end sm:col-span-2">
        <button type="button" className="btn-outline" data-testid="button-suggest-quota" onClick={() => applySuggest({})}>重新填入建議名額</button>
      </div>
      <h4 className="text-xs font-semibold text-slate-600 sm:col-span-2">各分隊正選及後備人數（建議，可改）</h4>
      <QuotaEditor f={f} set={(k, v) => setF((p) => ({ ...p, [k]: v }))} />
      {hasQuota(f) && <ReserveOrder f={f} set={(v) => setF((p) => ({ ...p, reserve_order: v }))} />}

      <H t="報更時間 Attendance Options" />
      <div className="flex flex-wrap gap-3 sm:col-span-2" data-testid="op-time-ticks">
        {TIME_TICK_OPTIONS.map(({ key, label }) => (
          <label key={key} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={(f[key] as string) === 'Y'} onChange={(e) => setF((p) => ({ ...p, [key]: e.target.checked ? 'Y' : '' }))} data-testid={'checkbox-op-' + key} />
            提供「{label}」
          </label>
        ))}
      </div>
      <H t="4. 衣 Dress" />
      <div className="sm:col-span-2" data-testid="op-uniforms">
        <span className="label">制服（可多選）Uniform *</span>
        <div className="mt-1 flex flex-wrap gap-2">
          {UNIFORMS.map((u) => {
            const on = splitList(f.uniform).includes(u);
            return (
              <label key={u} className={'cursor-pointer rounded-md border px-2.5 py-1.5 text-sm ' + (on ? 'border-navy-600 bg-navy-50 text-navy-800' : 'border-slate-300')}>
                <input type="checkbox" className="sr-only" checked={on} onChange={() => toggleUniform(u)} />
                {zh(u)}
              </label>
            );
          })}
        </div>
      </div>
      <div className="sm:col-span-2">
        <span className="label">其他裝備 Extras（可多選）</span>
        <div className="mt-1 flex flex-wrap gap-2">
          {DRESS_EXTRAS.map((x) => {
            const on = splitList(f.dress_extras).includes(x);
            return (
              <label key={x} className={'cursor-pointer rounded-md border px-2.5 py-1.5 text-sm ' + (on ? 'border-navy-600 bg-navy-50' : 'border-slate-300')}>
                <input type="checkbox" className="sr-only" checked={on} onChange={() => {
                  setF((p) => { const list = splitList(p.dress_extras).filter((y) => y !== x); return { ...p, dress_extras: (on ? list : [...list, x]).join(',') }; });
                }} />
                {zh(x)}
              </label>
            );
          })}
        </div>
      </div>
      <F label="其他裝備／備註 Other Items" span>{area('dress_code', '例：雨具')}</F>

      <H t="5. 食 Meals" />
      <F label="膳食安排 Meal">
        <select className="input" value={f.meal_mode || ''} onChange={(e) => setF((p) => ({ ...p, meal_mode: e.target.value }))} data-testid="select-op-meal">
          <option value="">— 請選擇 —</option>
          {MEAL_MODES.map((m) => <option key={m}>{m}</option>)}
        </select>
      </F>
      <F label="膳食資料 Meal Details">{inp('meals', { placeholder: '例：19:00 派飯盒' })}</F>

      <H t="6. 住 Overnight" />
      <F label="總部夜間逗留 Overnight">
        <select className="input" value={f.overnight_allowed} data-testid="select-op-overnight"
          onChange={(e) => { const overnight_allowed = e.target.value; if (overnight_allowed === 'Y') window.alert(OVERNIGHT_HQ_HINT); setF((p) => ({ ...p, overnight_allowed })); }}>
          <option value="N">不提供 Not Provided</option>
          <option value="Y">提供 Provided</option>
        </select>
      </F>
      {f.overnight_allowed === 'Y' ? <>
        <F label="逗留地點 Overnight Location">{inp('overnight_location', { placeholder: '例：九龍區總部休息室' })}</F>
        <F label="逗留由 From">{inp('overnight_from', { type: 'time' })}</F>
        <F label="至翌日 To">{inp('overnight_to', { type: 'time' })}</F>
      </> : <div className="hidden sm:block" />}

      <H t="7. 行 Transport" />
      <F label="交通安排 Transport">
        <select className="input" value={f.transport_mode || ''} onChange={(e) => setF((p) => ({ ...p, transport_mode: e.target.value }))} data-testid="select-op-transport">
          <option value="">— 請選擇 —</option>
          {TRANSPORT_MODES.map((m) => <option key={m}>{m}</option>)}
        </select>
      </F>
      {transportProvided(f) ? <>
        <F label="去車時間 Departure Time">{inp('pickup_time', { type: 'time' })}</F>
        <F label="司機名稱 Driver">{inp('vehicle_driver', { placeholder: '姓名' })}</F>
        <F label="司機電話 Phone">{inp('vehicle_phone', { placeholder: '8 位電話' })}</F>
        <F label="車輛類型 Vehicle Type">{inp('vehicle_kind', { placeholder: '例：小巴／私家車' })}</F>
        <F label="車牌 Plate">{inp('vehicle_plate', { placeholder: '例：AB1234' })}</F>
      </> : null}
      <F label="總部泊車申請 Parking">
        <select className="input" value={f.parking_provided || 'N'} data-testid="select-op-parking-provided"
          onChange={(e) => { const parking_provided = e.target.value; if (parking_provided === 'Y') window.alert(PARKING_HQ_HINT); setF((p) => ({ ...p, parking_provided })); }}>
          <option value="N">不提供 Not Provided</option>
          <option value="Y">提供 Provided</option>
        </select>
      </F>
      {parkingProvided(f) ? (
        <F label="隊員自駕泊車地點 Parking Location">{inp('parking_location', { placeholder: '民安隊總部 CAS HQ' })}</F>
      ) : <div className="hidden sm:block" />}

      <H t="截止報名 Registration Deadline" />
      <F label="截止報名時間 *（時分）">
        <input className="input" type="time" value={deadlineTime} data-testid="input-op-deadline" onChange={(e) => setDeadlineTime(e.target.value)} />
        <p className="mt-1 text-xs text-slate-500">必填；按開始日期組合儲存。現值：{deadlineTime && f.date ? combineDeadline(f.date, deadlineTime) : '—'}</p>
      </F>

      <div className="space-y-2 sm:col-span-2">
        <ErrorBox msg={err} />
        <button className="btn-accent w-full py-2.5" disabled={busy} data-testid="button-save-op">{busy ? '儲存中…' : '儲存行動 Save'}</button>
      </div>
    </form>
  );
}
function AddReg({ op, onAdded }: { op: Operation; onAdded: () => void }) {
  const [cas, setCas] = useState('');
  const [err, setErr] = useState('');
  const shifts = splitShifts(op.shifts);
  const [shift, setShift] = useState(shifts[0] || '');
  const add = async () => {
    setErr('');
    try { await call('admin.addRegistration', { op_id: op.id, cas_no: cas, shift, meal: true }); setCas(''); onAdded(); }
    catch (e) { setErr((e as Error).message); }
  };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <label className="w-40"><span className="label">手動加人 CAS No.</span><input className="input" value={cas} onChange={(e) => setCas(e.target.value)} inputMode="numeric" data-testid="input-add-cas" /></label>
        {shifts.length > 0 && (
          <label className="w-40"><span className="label">更次</span>
            <select className="input" value={shift} onChange={(e) => setShift(e.target.value)}>{shifts.map((s) => <option key={s}>{s}</option>)}</select>
          </label>
        )}
        <button className="btn-outline" onClick={add} disabled={!cas} data-testid="button-add-reg">加入</button>
      </div>
      <ErrorBox msg={err} />
    </div>
  );
}

function RegRow({ r, onSaved, canEdit, canDelete }: { r: Registration; onSaved: () => void; canEdit: boolean; canDelete: boolean }) {
  const [del, setDel] = useState(false);
  const [p, setP] = useState({ status: r.status, attendance: r.attendance, admin_remarks: r.admin_remarks });
  const [state, setState] = useState<'' | 'saving' | 'saved' | string>('');
  const dirty = p.status !== r.status || p.attendance !== r.attendance || p.admin_remarks !== r.admin_remarks;
  const save = async () => {
    setState('saving');
    try { await call('admin.updateRegistration', { reg_id: r.id, patch: p }); setState('saved'); onSaved(); }
    catch (e) { setState((e as Error).message); }
  };
  return (
    <tr data-testid={`row-reg-${r.id}`}>
      <td className="td whitespace-nowrap">{r.platoon}</td>
      <td className="td whitespace-nowrap">{r.rank}</td>
      <td className="td whitespace-nowrap font-mono">{r.cas_no}</td>
      <td className="td whitespace-nowrap font-medium">{r.name}<div className="text-xs font-normal text-slate-500">{r.title}</div></td>
      <td className="td whitespace-nowrap">{r.shift}</td>
      <td className="td whitespace-nowrap text-xs">{r.meal === 'Y' ? r.meal_pref || '需要' : '—'}</td>
      <td className="td whitespace-nowrap text-xs">{r.parking === 'Y' ? <>{r.vehicle_no}{r.vehicle_type && r.vehicle_type !== '私家車' ? `（${r.vehicle_type}）` : ''}<div className="text-slate-500">{r.park_from}–{r.park_to}</div></> : '—'}{r.overnight === 'Y' && <div className="font-medium text-navy-700">夜間逗留</div>}</td>
      <td className="td min-w-[8rem] text-xs text-slate-600">{r.remarks}</td>
      <td className="td">
        <select className="input !w-28 py-1" value={p.status} disabled={!canEdit} onChange={(e) => setP({ ...p, status: e.target.value })} data-testid={`select-status-${r.id}`}>
          {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v.zh}</option>)}
        </select>
      </td>
      <td className="td">
        <select className="input !w-24 py-1" value={p.attendance} disabled={!canEdit} onChange={(e) => setP({ ...p, attendance: e.target.value })} data-testid={`select-att-${r.id}`}>
          <option value="">—</option><option value="present">出席</option><option value="absent">缺席</option>
        </select>
      </td>
      <td className="td"><input className="input !w-36 py-1" value={p.admin_remarks} disabled={!canEdit} onChange={(e) => setP({ ...p, admin_remarks: e.target.value })} /></td>
      <td className="td whitespace-nowrap">
        {canEdit && <button className="btn-primary px-2.5 py-1" disabled={!dirty || state === 'saving'} onClick={save} data-testid={`button-save-reg-${r.id}`}>{state === 'saving' ? '…' : '儲存'}</button>}
        {state === 'saved' && !dirty && <span className="ml-1 text-xs text-emerald-600">✓</span>}
        {canDelete && <button className="ml-1 rounded px-2 py-1 text-xs text-red-600 hover:bg-red-50" onClick={() => setDel(true)} data-testid={`button-delete-reg-${r.id}`}>刪除</button>}
        {state && !['saving', 'saved'].includes(state) && <div className="text-xs text-red-600">{state}</div>}
        {del && (
          <ConfirmDelete title="刪除報名 Delete Registration" onClose={() => setDel(false)}
            detail={<>將刪除 {r.platoon} {r.rank} {r.name}（{r.cas_no}）{r.shift ? `「${r.shift}」` : ''}的報名紀錄。如只是隊員不出席，建議改用「狀態」或「出席」，保留紀錄作報表。</>}
            onConfirm={async (c) => { await call('admin.deleteRegistration', { reg_id: r.id, confirm: c }); setDel(false); onSaved(); }} />
        )}
      </td>
    </tr>
  );
}

function WhatsAppPanel({ op, regs, onClose }: { op: Operation; regs: Registration[]; onClose: () => void }) {
  const [kind, setKind] = useState<'recruit' | 'roster' | 'reminder'>(op.finalized_at ? 'roster' : 'recruit');
  const text = kind === 'recruit' ? waRecruit(op) : kind === 'roster' ? waRoster(op, regs) : waReminder(op, regs);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); } catch { const t = document.getElementById('wa-text') as HTMLTextAreaElement; t.select(); document.execCommand('copy'); }
    setCopied(true); setTimeout(() => setCopied(false), 1500);
  };
  return (
    <Modal title="WhatsApp 提示 Message" onClose={onClose} wide>
      <div className="space-y-3">
        <Tabs value={kind} onChange={(k) => { setKind(k); setCopied(false); }} items={[
          { id: 'recruit', label: '招募通告 Recruit' }, { id: 'roster', label: '正式名單 Roster' }, { id: 'reminder', label: '行動前提示 Reminder' },
        ]} />
        {kind === 'roster' && !op.finalized_at && <p className="text-xs text-amber-700">此行動未正式輸出人手，名單或有變動。</p>}
        <textarea id="wa-text" readOnly rows={16} className="input font-mono text-xs leading-relaxed" value={text} data-testid="text-whatsapp" />
        <div className="flex gap-2">
          <button className="btn-primary flex-1" onClick={copy} data-testid="button-copy-wa">{copied ? '已複製 Copied' : '複製文字 Copy'}</button>
          <a className="btn-accent flex-1 text-center" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" data-testid="link-send-wa">以 WhatsApp 傳送</a>
        </div>
      </div>
    </Modal>
  );
}

function PlatoonQuotaTable({ op, regs }: { op: Operation; regs: Registration[] }) {
  const used = (p: string, st: string[]) => regs.filter((r) => r.platoon === p && st.includes(r.status)).length;
  const cell = (u: number, q: number) => <span className={q && u >= q ? 'font-semibold text-ember-700' : ''}>{u} / {q}</span>;
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full max-w-md border-collapse text-sm" data-testid="table-platoon-quota">
        <thead><tr><th className="th">分隊</th><th className="th">正選 已編／名額</th><th className="th">後備 已編／名額</th></tr></thead>
        <tbody>
          {QUOTA_PLATOONS.map((p) => {
            const qm = Number(op[qKey(p, 'main')] || 0), qr = Number(op[qKey(p, 'reserve')] || 0);
            return (
              <tr key={p} className={!qm && !qr ? 'text-slate-400' : ''}>
                <td className="td font-medium">{p}</td>
                <td className="td">{!qm && !qr ? '不開放' : cell(used(p, ['confirmed', 'pending']), qm)}</td>
                <td className="td">{!qm && !qr ? '—' : cell(used(p, ['waitlist']), qr)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function OpManage({ op, user, onBack, onEdit, onChanged }: { op: Operation; user: User; onBack: () => void; onEdit: () => void; onChanged: () => void }) {
  const [regs, setRegs] = useState<Registration[] | null>(null);
  const [err, setErr] = useState('');
  const [filter, setFilter] = useState('active');
  const [showInfo, setShowInfo] = useState(false);
  const [del, setDel] = useState(false);
  const [wa, setWa] = useState(false);
  const [forms, setForms] = useState(false);
  const [fin, setFin] = useState<'' | 'ask' | 'busy' | FinalizeResult>('');
  const [finErr, setFinErr] = useState('');
  const doFinalize = async () => {
    setFin('busy'); setFinErr('');
    try { const r = await call<FinalizeResult>('admin.finalizeOperation', { op_id: op.id }); setFin(r); load(); onChanged(); }
    catch (e) { setFinErr((e as Error).message); setFin('ask'); }
  };
  const load = useCallback(() => { call<Registration[]>('admin.listRegistrations', { op_id: op.id }).then(setRegs).catch((e) => setErr(e.message)); }, [op.id]);
  useEffect(load, [load]);
  const list = useMemo(() => (regs || []).filter((r) => filter === 'all' || (filter === 'active' ? ['confirmed', 'pending', 'waitlist'].includes(r.status) : r.status === filter))
    .sort((a, b) => a.platoon.localeCompare(b.platoon) || a.cas_no.localeCompare(b.cas_no)), [regs, filter]);
  const stat = useMemo(() => {
    const s: Record<string, number> = {};
    (regs || []).forEach((r) => { s[r.status] = (s[r.status] || 0) + 1; });
    return s;
  }, [regs]);
  const isAdmin = user.role === 'admin';
  const exportRoll = () => regs && exportXlsx(`NominalRoll_${op.date}_${op.id}.xlsx`, [{ name: 'Nominal Roll', rows: nominalRollRows(op, regs) }]);
  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center gap-2">
        <button className="btn-ghost px-2" onClick={onBack} data-testid="button-back">← 返回</button>
        <div className="flex-1" />
        <button className="btn-outline" onClick={() => setShowInfo(true)}>行動資料</button>
        {isAdmin && <button className="btn-outline" onClick={onEdit} data-testid="button-edit-op">修改</button>}
        <button className="btn-outline" onClick={exportRoll} disabled={!regs} data-testid="button-export-roll">匯出 Nominal Roll</button>
        <button className="btn-outline" onClick={() => setWa(true)} disabled={!regs} data-testid="button-whatsapp">WhatsApp 提示</button>
        <button className="btn-outline" onClick={() => setForms(true)} disabled={!regs} data-testid="button-forms">泊車／夜間逗留申請</button>
        {isAdmin && op.status !== 'cancelled' && <button className="btn-accent" onClick={() => setFin('ask')} data-testid="button-finalize">{op.finalized_at ? '重新正式輸出' : '正式輸出人手'}</button>}
        {isAdmin && <button className="rounded-md border border-red-300 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50" onClick={() => setDel(true)} data-testid="button-delete-op">刪除更份</button>}
      </div>
      <div className="card p-4">
        <p className="text-xs font-medium text-ember-700">{op.type}</p>
        <h2 className="text-lg font-semibold text-navy-800">{op.title}</h2>
        {op.finalized_at
          ? <p className="mt-1"><Badge cls="bg-navy-50 text-navy-700 ring-navy-200">已正式輸出 Finalized {fmtDT(op.finalized_at)}{op.finalized_by === 'system' ? '（截止自動）' : ''}</Badge></p>
          : op.deadline ? <p className="mt-1 text-xs text-slate-500">報名截止 {fmtDT(op.deadline)} 時會自動正式輸出人手</p> : null}
        <p className="mt-1 text-sm text-slate-600">{fmtDate(op.date)} · {op.muster_time}–{op.dismiss_time} · {op.assembly_point || op.location} · 需要 {op.manpower || '不限'} 人 · {op.approval === 'manual' ? 'PC 批核' : '自動確認'}</p>
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          {Object.entries(STATUS_LABEL).map(([k, v]) => <Badge key={k} cls={v.cls}>{v.zh} {stat[k] || 0}</Badge>)}
        </div>
        {hasQuota(op) && <PlatoonQuotaTable op={op} regs={regs || []} />}
      </div>
      {isAdmin || user.role === 'pc' ? <div className="no-print card p-4"><AddReg op={op} onAdded={load} /></div> : null}
      <div className="no-print flex items-center gap-2 text-sm">
        <span className="text-slate-500">顯示</span>
        <select className="input !w-auto py-1" value={filter} onChange={(e) => setFilter(e.target.value)} data-testid="select-reg-filter">
          <option value="active">有效報名</option><option value="all">全部</option>
          {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v.zh}</option>)}
        </select>
      </div>
      <ErrorBox msg={err} />
      {!regs ? <Spinner /> : list.length === 0 ? <Empty title="沒有報名紀錄" /> : (
        <div className="card overflow-x-auto">
          <table className="w-full border-collapse">
            <thead><tr>{['分隊', '職級', 'CAS No.', '姓名', '更次', '膳食', '泊車/逗留', '備註', '狀態', '出席', '後台備註', ''].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>{list.map((r) => <RegRow key={r.id + r.updated_at} r={r} onSaved={load} canEdit canDelete={isAdmin} />)}</tbody>
          </table>
        </div>
      )}
      {forms && regs && <FormsPanel op={op} regs={regs} onClose={() => setForms(false)} onSaved={load} />}
      {wa && regs && <WhatsAppPanel op={op} regs={regs} onClose={() => setWa(false)} />}
      {fin && (
        <Modal title="正式輸出人手 Finalize Manpower" onClose={() => fin !== 'busy' && setFin('')}>
          {typeof fin === 'object' ? (
            <div className="space-y-3 text-sm" data-testid="finalize-result">
              <p className="font-semibold text-navy-800">已正式輸出，報名已截止。</p>
              <p>正選 <b>{fin.confirmed}</b>{fin.manpower ? ` / ${fin.manpower}` : ''} 人{fin.pending ? `，待批核 ${fin.pending} 人` : ''}，餘下後備 {fin.reserve_left} 人。</p>
              {fin.manpower > 0 && fin.confirmed + fin.pending < fin.manpower && <p className="font-medium text-red-600">仍欠 {fin.manpower - fin.confirmed - fin.pending} 人，後備已用完，請手動加人。</p>}
              {fin.filled.length > 0 ? (
                <div><p className="font-medium">跨分隊後備補位：</p>
                  <ul className="mt-1 list-disc pl-5">{fin.filled.map((x) => <li key={x.reg_id}>{x.from} {x.name}（{x.cas_no}）→ 補 {x.to} 空缺</li>)}</ul>
                </div>
              ) : <p className="text-slate-500">{fin.manpower > 0 && fin.confirmed + fin.pending < fin.manpower ? '沒有可用後備作跨分隊補位。' : '無需跨分隊補位。'}</p>}
              <div className="flex gap-2">
                <button className="btn-primary flex-1" onClick={exportRoll} disabled={!regs} data-testid="button-finalize-export">匯出 Nominal Roll</button>
                <button className="btn-outline flex-1" onClick={() => { setFin(''); setWa(true); }} data-testid="button-finalize-wa">WhatsApp 名單</button>
                <button className="btn-outline flex-1" onClick={() => setFin('')}>關閉</button>
              </div>
            </div>
          ) : (
            <div className="space-y-3 text-sm">
              <p>系統會：</p>
              <ol className="list-decimal space-y-1 pl-5 text-slate-700">
                <li>由同分隊後備補上該分隊正選空位；</li>
                <li>仍有空位時，按後備次序 <b>{parseOrder(op.reserve_order).join(' > ')}</b> 由其他分隊後備補上；</li>
                <li>停止報名，正選名單即為最終報名名單 Nominal Roll。</li>
              </ol>
              <ErrorBox msg={finErr} />
              <div className="flex gap-2">
                <button className="btn-outline flex-1" onClick={() => setFin('')} disabled={fin === 'busy'}>取消</button>
                <button className="btn-accent flex-1" onClick={doFinalize} disabled={fin === 'busy'} data-testid="button-confirm-finalize">{fin === 'busy' ? '處理中…' : '確認正式輸出'}</button>
              </div>
            </div>
          )}
        </Modal>
      )}
      {del && (
        <ConfirmDelete title="刪除更份 Delete Operation" onClose={() => setDel(false)}
          detail={<>將刪除「{op.title}」（{fmtDate(op.date)}，{op.id}）及其全部 <b>{regs ? regs.length : '…'}</b> 個報名紀錄。如行動取消，建議將狀態改為「已取消」，保留紀錄。</>}
          onConfirm={async (c) => { await call('admin.deleteOperation', { op_id: op.id, confirm: c }); setDel(false); onBack(); }} />
      )}
      {showInfo && <Modal title={op.title} onClose={() => setShowInfo(false)}><OpDetails op={op} /></Modal>}
    </div>
  );
}

function OpsAdmin({ user }: { user: User }) {
  const [ops, setOps] = useState<Operation[] | null>(null);
  const [err, setErr] = useState('');
  const [edit, setEdit] = useState<Partial<Operation> | null>(null);
  const [sel, setSel] = useState<Operation | null>(null);
  const [q, setQ] = useState('');
  const [st, setSt] = useState('');
  const load = useCallback(() => { call<Operation[]>('admin.listOperations').then((o) => { setOps(o); setSel((s) => (s ? o.find((x) => x.id === s.id) || null : null)); }).catch((e) => setErr(e.message)); }, []);
  useEffect(load, [load]);
  const isAdmin = user.role === 'admin';
  const list = (ops || []).filter((o) => (!st || o.status === st) && (!q || (o.title + o.location + o.type).toLowerCase().includes(q.toLowerCase())));
  const modal = edit && (
    <Modal title={edit.id ? '修改行動 Edit Operation' : '新增行動 New Operation'} onClose={() => setEdit(null)} wide>
      <OpForm initial={edit} onSaved={() => { setEdit(null); load(); }} />
    </Modal>
  );
  if (sel) return <>{<OpManage op={sel} user={user} onBack={() => { setSel(null); load(); }} onEdit={() => setEdit(sel)} onChanged={load} />}{modal}</>;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input className="input w-full sm:!w-64" placeholder="搜尋行動 Search…" value={q} onChange={(e) => setQ(e.target.value)} data-testid="input-search-op" />
        <select className="input !w-auto" value={st} onChange={(e) => setSt(e.target.value)} data-testid="select-op-filter">
          <option value="">全部狀態</option>
          {Object.entries(OP_STATUS).map(([k, v]) => <option key={k} value={k}>{v.zh}</option>)}
        </select>
        <div className="flex-1" />
        {isAdmin && <button className="btn-accent" onClick={() => setEdit({})} data-testid="button-new-op">＋ 新增行動</button>}
      </div>
      <ErrorBox msg={err} />
      {!ops ? <Spinner /> : list.length === 0 ? <Empty title="未有行動" hint={isAdmin ? '按「新增行動」建立第一個行動。' : ''} /> : (
        <div className="card overflow-x-auto">
          <table className="w-full border-collapse">
            <thead><tr>{['日期', '行動', '集合點', '人手', '截止', '狀態'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>
              {list.map((o) => {
                const c = o.counts!;
                return (
                  <tr key={o.id} className="cursor-pointer hover:bg-navy-50/50" onClick={() => setSel(o)} data-testid={`row-op-${o.id}`}>
                    <td className="td whitespace-nowrap">{fmtDate(o.date)}<div className="text-xs text-slate-500">{o.muster_time}–{o.dismiss_time}</div></td>
                    <td className="td"><div className="font-medium text-navy-800">{o.title}</div><div className="text-xs text-slate-500">{o.type}</div></td>
                    <td className="td text-sm">{o.assembly_point}</td>
                    <td className="td whitespace-nowrap text-sm"><b>{c.confirmed}</b>{o.manpower ? ` / ${o.manpower}` : ''}{c.pending ? <div className="text-xs text-amber-700">待批 {c.pending}</div> : null}{c.waitlist ? <div className="text-xs text-sky-700">後備 {c.waitlist}</div> : null}</td>
                    <td className="td whitespace-nowrap text-xs">{fmtDT(o.deadline)}</td>
                    <td className="td"><Badge cls={OP_STATUS[o.status]?.cls}>{OP_STATUS[o.status]?.zh}</Badge></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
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
  const load = useCallback(() => { call<Member[]>('admin.listMembers').then(setRows).catch((e) => setErr(e.message)); }, []);
  useEffect(load, [load]);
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
  const toggleAll = () => {
    if (allSelected) setSelected(new Set());
    else setSelected(new Set(allCas));
  };
  const toggleOne = (cas: string) => {
    setSelected((prev) => {
      const n = new Set(prev);
      if (n.has(cas)) n.delete(cas); else n.add(cas);
      return n;
    });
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
        <input className="input w-full sm:!w-56" placeholder="搜尋姓名 / CAS No." value={q} onChange={(e) => setQ(e.target.value)} data-testid="input-search-member" />
        <select className="input !w-auto" value={pf} onChange={(e) => setPf(e.target.value)}>
          <option value="">全部分隊</option>{PLATOONS.map((p) => <option key={p}>{p}</option>)}
        </select>
        <div className="flex-1" />
        {isCommander && (
          <label className="btn-outline cursor-pointer">
            匯入 Excel
            <input type="file" accept=".xlsx,.xls,.csv" className="sr-only" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} data-testid="input-import-members" />
          </label>
        )}
      </div>
      <p className="text-xs text-slate-500">Excel 欄位：Rank、CAS No.、Name、Title、Gender（Platoon 可省略，會按職位推斷）。登入 ID 為隊員編號；首次密碼為職位 Title；登入後須自設 6 位秘碼。重設密碼只限中隊指揮官（可一人、多人或全選，包括長官同自己）。</p>
      {isCommander && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
          <span className="text-slate-600">已選 {selected.size} 人</span>
          <button type="button" className="btn-outline !py-1 !text-xs" onClick={toggleAll} data-testid="button-select-all-reset">
            {allSelected ? '取消全選' : '全選（目前列表）'}
          </button>
          {!confirmBatch ? (
            <button type="button" className="btn-outline !py-1 !text-xs text-red-700" disabled={!selected.size} onClick={() => setConfirmBatch(true)} data-testid="button-batch-reset-pin">
              批量重設秘碼
            </button>
          ) : (
            <span className="space-x-2">
              <button type="button" className="font-medium text-red-700 underline" onClick={resetSelected} data-testid="button-confirm-batch-reset-pin">確定重設已選</button>
              <button type="button" className="text-slate-500 underline" onClick={() => setConfirmBatch(false)}>取消</button>
            </span>
          )}
        </div>
      )}
      {msg && <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{msg}</div>}
      <ErrorBox msg={err} />
      {!rows ? <Spinner /> : (
        <div className="card overflow-x-auto">
          <table className="w-full border-collapse">
            <thead><tr>
              {isCommander && <th className="th w-8"><span className="sr-only">選取</span></th>}
              {['分隊', '職級', 'CAS No.', '職位', '姓名', '性別', '權限', '秘碼'].map((h) => <th key={h} className="th">{h}</th>)}
            </tr></thead>
            <tbody>
              {list.map((m) => (
                <tr key={m.cas_no}>
                  {isCommander && (
                    <td className="td">
                      <input type="checkbox" checked={selected.has(m.cas_no)} onChange={() => toggleOne(m.cas_no)} data-testid={`checkbox-reset-${m.cas_no}`} aria-label={`選取 ${m.cas_no}`} />
                    </td>
                  )}
                  <td className="td">{m.platoon}</td><td className="td">{m.rank}</td><td className="td font-mono">{m.cas_no}</td>
                  <td className="td">{m.title}</td><td className="td font-medium">{m.name}</td><td className="td">{m.gender}</td>
                  <td className="td text-xs">{roleLabel(m.role)}</td>
                  <td className="td whitespace-nowrap text-xs">
                    {m.pin_set ? <span className="text-emerald-700">已設定</span> : <span className="text-slate-500">未設定（用 Title 首次登入）</span>}
                    {isCommander && m.pin_set && (resetCas === m.cas_no
                      ? <span className="ml-2"><button className="font-medium text-red-700 underline" onClick={() => resetPin(m.cas_no)} data-testid={`button-confirm-reset-pin-${m.cas_no}`}>確定重設</button> <button className="text-slate-500 underline" onClick={() => setResetCas('')}>取消</button></span>
                      : <button className="ml-2 text-navy-700 underline" onClick={() => setResetCas(m.cas_no)} data-testid={`button-reset-pin-${m.cas_no}`}>重設</button>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-3 py-2 text-xs text-slate-500">共 {list.length} 人</p>
        </div>
      )}
    </div>
  );
}

export default function AdminHome({ user }: { user: User }) {
  const [tab, setTab] = useState<'ops' | 'reports' | 'members'>('ops');
  return (
    <div className="space-y-4">
      <Tabs value={tab} onChange={setTab} items={[{ id: 'ops', label: '行動管理 Operations' }, { id: 'reports', label: '報表 Reports' }, { id: 'members', label: '隊員名單 Members' }]} />
      {tab === 'ops' ? <OpsAdmin user={user} /> : tab === 'reports' ? <Reports /> : <Members user={user} />}
    </div>
  );
}
