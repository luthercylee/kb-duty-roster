import { useCallback, useEffect, useState } from 'react';
import { PinForm } from './PinForm';
import { call, fmtDate, fmtDT, mealProvided, splitList, transportProvided, parkingProvided, zh, STATUS_LABEL, OP_STATUS, PARK_STATUS, OVN_STATUS, type MyQuota, type Operation, type Registration, type User } from './api';
import { PARKING_HQ_HINT, OVERNIGHT_HQ_HINT } from './quotaSuggest';
import { Badge, Empty, ErrorBox, Info, Modal, Spinner, Tabs } from './ui';

function Sec({ t, children }: { t: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-1 border-b border-slate-100 pb-0.5 text-xs font-semibold uppercase tracking-wide text-navy-600">{t}</h3>
      <dl>{children}</dl>
    </section>
  );
}

export function OpDetails({ op }: { op: Partial<Operation> }) {
  const dress = [op.uniform, splitList(op.dress_extras).map(zh).join('、') && `另備：${splitList(op.dress_extras).map(zh).join('、')}`, op.dress_code].filter(Boolean).join('\n');
  const meal = [op.meal_mode && zh(op.meal_mode), op.meals].filter(Boolean).join('：');
  const tr = transportProvided(op)
    ? [`提供交通接送`, op.pickup_time && `去車時間：${op.pickup_time}`, op.vehicles && `車輛：\n${op.vehicles}`].filter(Boolean).join('\n')
    : [op.transport_mode && zh(op.transport_mode)].filter(Boolean).join('：');
  return (
    <div className="space-y-3">
      <Sec t="時 Time">
        <Info label="日期 Date" value={fmtDate(op.date || '')} />
        <Info label="集合時間" value={op.muster_time} />
        <Info label="行動時間" value={[op.op_start, op.dismiss_time].filter(Boolean).join(' – ')} />
      </Sec>
      <Sec t="地 Location">
        <Info label="集合地點" value={op.assembly_point} />
        <Info label="行動地點" value={op.location} />
        
      </Sec>
      <Sec t="人 Manpower">
        <Info label="帶隊長官" value={op.oic} />
        <Info label="帶隊副官" value={op.deputy} />
        <Info label="招募人數" value={op.manpower && op.manpower !== '0' ? `${op.manpower} 人` : ''} />
      </Sec>
      <Sec t="衣 Dress">
        <Info label="制服" value={dress} />
      </Sec>
      <Sec t="食 Meals">
        <Info label="膳食" value={meal} />
      </Sec>
      <Sec t="住 Overnight">
        <Info label="夜間逗留" value={op.overnight_allowed === 'Y' ? `可申請：${op.overnight_location || ''}${op.overnight_from ? `（${op.overnight_from} 至翌日 ${op.overnight_to}）` : ''}` : '不設'} />
      </Sec>
      <Sec t="行 Transport">
        <Info label="交通" value={tr} />
        <Info label="自駕泊車" value={op.parking_location ? `可申請臨時泊車：${op.parking_location}（須經審批）` : ''} />
      </Sec>
      <Sec t="報名 Registration">
        <Info label="截止報名" value={fmtDT(op.deadline || '')} />
        <Info label="備註 Remarks" value={op.remarks} />
      </Sec>
    </div>
  );
}

function RegisterForm({ op, onDone }: { op: Operation; onDone: (r: Registration) => void }) {
  const hasMeal = mealProvided(op), hasTr = transportProvided(op);
  const [f, setF] = useState({ shift: '', meal: hasMeal, meal_pref: '一般 Normal', parking: false, vehicle_no: '', vehicle_type: '私家車', vehicle_other: '', contact_phone: '', park_from: op.muster_time || '', park_to: op.dismiss_time || '', overnight: false, remarks: '', early_leave: false, late_arrival: false, self_arrive: false });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: unknown) => setF((p) => ({ ...p, [k]: v }));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (f.parking && !f.vehicle_no.trim()) return setErr('請填寫車牌號碼 Vehicle No.');
    if (f.parking && !/^[2-9]\d{7}$/.test(f.contact_phone.replace(/\s/g, ''))) return setErr('泊車申請須填寫 8 位聯絡電話 Contact Phone');
    if (f.parking && f.vehicle_type === '其他' && !f.vehicle_other.trim()) return setErr('請說明車種 Vehicle Type');
    setBusy(true);
    const { vehicle_other, early_leave, late_arrival, self_arrive, ...rest } = f;
    const vehicle_type = f.vehicle_type === '其他' ? `其他：${vehicle_other.trim()}` : f.vehicle_type;
    try {
      onDone(await call<Registration>('register', {
        op_id: op.id, ...rest, vehicle_type, shift: '',
        early_leave: early_leave ? 'Y' : '',
        late_arrival: late_arrival ? 'Y' : '',
        self_arrive: self_arrive ? 'Y' : '',
      }));
    }
    catch (x) { setErr((x as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      {(op.allow_early_leave === 'Y' || op.allow_late_arrival === 'Y' || op.allow_self_arrive === 'Y') && (
        <fieldset data-testid="reg-time-ticks">
          <legend className="label">報更時間 Attendance</legend>
          <div className="flex flex-wrap gap-3">
            {op.allow_early_leave === 'Y' && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={f.early_leave} onChange={(e) => set('early_leave', e.target.checked)} data-testid="checkbox-early-leave" /> 早走 Early Leave
              </label>
            )}
            {op.allow_late_arrival === 'Y' && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={f.late_arrival} onChange={(e) => set('late_arrival', e.target.checked)} data-testid="checkbox-late-arrival" /> 遲到 Late Arrival
              </label>
            )}
            {op.allow_self_arrive === 'Y' && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={f.self_arrive} onChange={(e) => set('self_arrive', e.target.checked)} data-testid="checkbox-self-arrive" /> 自行到場 Self Arrive
              </label>
            )}
          </div>
        </fieldset>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {hasMeal ? <div>
          <span className="label">膳食 Meal（{zh(op.meal_mode)}）</span>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={f.meal} onChange={(e) => set('meal', e.target.checked)} data-testid="checkbox-meal" /> 需要膳食
          </label>
          {f.meal && (
            <select className="input mt-2" value={f.meal_pref} onChange={(e) => set('meal_pref', e.target.value)} data-testid="select-meal-pref">
              {['一般 Normal', '素食 Vegetarian', '不吃牛 No Beef', '清真 Halal', '其他（見備註）Others'].map((x) => <option key={x}>{x}</option>)}
            </select>
          )}
        </div> : <div><span className="label">膳食 Meal</span><p className="text-sm text-slate-600">{op.meal_mode ? zh(op.meal_mode) : '—'}</p></div>}
        <div data-testid="text-hq-transport">
          <span className="label">總部去車 HQ Transport</span>
          {hasTr ? (
            <p className="whitespace-pre-line text-sm text-slate-700">{[op.pickup_time && `去車時間：${op.pickup_time}`, op.vehicles && `車輛：${op.vehicles}`].filter(Boolean).join('\n') || '提供接送'}</p>
          ) : <p className="text-sm text-slate-600">不設總部去車</p>}
        </div>
        {parkingProvided(op) && <div className="sm:col-span-2">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={f.parking} onChange={(e) => { const on = e.target.checked; if (on) window.alert(PARKING_HQ_HINT); set('parking', on); }} data-testid="checkbox-parking" /> 申請總部泊車 HQ Temporary Parking
          </label>
          {f.parking && (
            <div className="mt-2 grid grid-cols-2 gap-2">
              <input className="input col-span-2 uppercase" placeholder="車牌號碼 Vehicle No.（例：AB1234）" value={f.vehicle_no} onChange={(e) => set('vehicle_no', e.target.value)} data-testid="input-vehicle" />
              <label><span className="label">車種 Vehicle Type</span>
                <select className="input" value={f.vehicle_type} onChange={(e) => set('vehicle_type', e.target.value)} data-testid="select-vehicle-type">
                  {['私家車', '電單車', '其他'].map((x) => <option key={x}>{x}</option>)}
                </select></label>
              <label><span className="label">聯絡電話 Contact Phone *</span>
                <input className="input" inputMode="numeric" maxLength={9} placeholder="8 位數字" value={f.contact_phone} onChange={(e) => set('contact_phone', e.target.value)} data-testid="input-contact-phone" /></label>
              {f.vehicle_type === '其他' && <input className="input col-span-2" placeholder="請說明車種（例：客貨車）" value={f.vehicle_other} onChange={(e) => set('vehicle_other', e.target.value)} data-testid="input-vehicle-other" />}
              <label><span className="label">泊車由 From</span><input type="time" className="input" value={f.park_from} onChange={(e) => set('park_from', e.target.value)} data-testid="input-park-from" /></label>
              <label><span className="label">至 To</span><input type="time" className="input" value={f.park_to} onChange={(e) => set('park_to', e.target.value)} data-testid="input-park-to" /></label>
              <p className="col-span-2 text-xs text-slate-500">泊車須經直屬長官審核及總部批准，未獲批准前不可駛入或停泊。須持有有效車輛牌照及第三者保險；總部不設通宵泊車。電話只用作是次泊車申請（個人資料（私隱）條例 PDPO）。</p>
            </div>
          )}
        </div>}
        {op.overnight_allowed === 'Y' && (
          <div className="sm:col-span-2">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={f.overnight} onChange={(e) => { const on = e.target.checked; if (on) window.alert(OVERNIGHT_HQ_HINT); set('overnight', on); }} data-testid="checkbox-overnight" /> 需要夜間逗留 Overnight Stay（{op.overnight_location || '指定地點'}）
            </label>
          </div>
        )}
        <div className="sm:col-span-2">
          <label className="label" htmlFor="remarks">備註 Remarks</label>
          <textarea id="remarks" rows={2} maxLength={300} className="input" value={f.remarks} onChange={(e) => set('remarks', e.target.value)} placeholder="例如：遲到時間、特別需要" data-testid="input-remarks" />
        </div>
      </div>
      <ErrorBox msg={err} />
      <button className="btn-accent w-full py-2.5" disabled={busy} data-testid="button-submit-register">{busy ? '提交中…' : '確認報名 Submit'}</button>
    </form>
  );
}

function QuotaLine({ q }: { q: MyQuota }) {
  if (!q.main && !q.reserve) return <span className="text-slate-500">未有分配名額予 {q.platoon}</span>;
  return (
    <span data-testid="text-my-quota">
      {q.platoon} 正選尚餘 <b className="text-slate-800">{Math.max(0, q.main - q.main_used)}</b> / {q.main}
      {q.reserve ? <> · 後備尚餘 <b className="text-slate-800">{Math.max(0, q.reserve - q.reserve_used)}</b> / {q.reserve}</> : null}
    </span>
  );
}

function OpCard({ op, onOpen }: { op: Operation; onOpen: () => void }) {
  const c = op.counts!;
  const cap = Number(op.manpower || 0);
  const left = cap ? Math.max(0, cap - c.confirmed - c.pending) : null;
  return (
    <button onClick={onOpen} className="card block w-full p-4 text-left transition hover:border-navy-200 hover:shadow-sm" data-testid={`card-op-${op.id}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-ember-700">{op.type}</p>
          <h3 className="mt-0.5 font-semibold text-navy-800">{op.title}</h3>
        </div>
        {op.my ? <Badge cls={STATUS_LABEL[op.my.status]?.cls}>{STATUS_LABEL[op.my.status]?.zh}</Badge> : <Badge cls={OP_STATUS[op.status]?.cls}>{OP_STATUS[op.status]?.zh}</Badge>}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm text-slate-600 sm:grid-cols-4">
        <span>{fmtDate(op.date)}</span>
        <span>{op.muster_time}–{op.dismiss_time}</span>
        <span className="col-span-2 truncate">地點 {op.assembly_point || op.location}</span>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-slate-500">
        <span>{op.my_quota ? <QuotaLine q={op.my_quota} /> : cap ? <>名額 <b className="text-slate-800">{left}</b> / {cap}{c.waitlist ? `（後備 ${c.waitlist}）` : ''}</> : `已報名 ${c.total}`}</span>
        {op.deadline && <span>截止 {fmtDT(op.deadline)}</span>}
      </div>
    </button>
  );
}

function OpsList({ onChanged }: { onChanged: () => void }) {
  const [ops, setOps] = useState<Operation[] | null>(null);
  const [err, setErr] = useState('');
  const [sel, setSel] = useState<Operation | null>(null);
  const [mode, setMode] = useState<'view' | 'form' | 'done'>('view');
  const [done, setDone] = useState<Registration | null>(null);
  const load = useCallback(() => { call<Operation[]>('listOperations').then(setOps).catch((e) => setErr(e.message)); }, []);
  useEffect(load, [load]);
  if (err) return <ErrorBox msg={err} />;
  if (!ops) return <Spinner />;
  const close = () => { setSel(null); setMode('view'); setDone(null); };
  return (
    <div className="space-y-3">
      {ops.length === 0 ? <Empty title="暫時沒有行動招募" hint="No open operations. 有新行動時會在此顯示。" /> : ops.map((op) => (
        <OpCard key={op.id} op={op} onOpen={() => { setSel(op); setMode('view'); }} />
      ))}
      {sel && (
        <Modal title={sel.title} onClose={close}>
          {mode === 'done' && done ? (
            <div className="space-y-3 text-center">
              <p className="text-4xl">✓</p>
              <p className="font-semibold text-navy-800">已收到報名 Registration received</p>
              <p className="text-sm text-slate-600">確認編號 Confirmation No.</p>
              <p className="font-mono text-2xl font-bold tracking-wider text-ember-700" data-testid="text-confirmation">{done.id}</p>
              <Badge cls={STATUS_LABEL[done.status].cls}>{STATUS_LABEL[done.status].zh} {STATUS_LABEL[done.status].en}</Badge>
              {done.status === 'waitlist' && <p className="text-xs text-slate-500">正選名額已滿，你已列入後備。同分隊正選有人退出時，會按報名先後自動補上。</p>}
              {done.status === 'pending' && <p className="text-xs text-slate-500">此行動需要 PC 批核，請留意「我的報更」狀態。</p>}
              <button className="btn-primary w-full" onClick={close} data-testid="button-done">完成</button>
            </div>
          ) : mode === 'form' ? (
            <RegisterForm op={sel} onDone={(r) => { setDone(r); setMode('done'); load(); onChanged(); }} />
          ) : (
            <div className="space-y-4">
              <OpDetails op={sel} />
              {sel.my ? (
                <div className="rounded-md bg-navy-50 p-3 text-sm text-navy-800">
                  你已報名（{sel.my.shift || '—'}），狀態：<b>{STATUS_LABEL[sel.my.status]?.zh}</b>。如需退出，請到「我的報更」。
                </div>
              ) : sel.can_register ? (
                <button className="btn-accent w-full py-2.5" onClick={() => setMode('form')} data-testid="button-register">報名此行動 Register</button>
              ) : (
                <div className="rounded-md bg-slate-100 p-3 text-center text-sm text-slate-600">
                  {sel.my_quota && sel.status === 'open' && (!sel.deadline || new Date() <= new Date(sel.deadline))
                    ? (!sel.my_quota.main && !sel.my_quota.reserve ? `此行動未有分配名額予 ${sel.my_quota.platoon} No quota for your platoon` : `${sel.my_quota.platoon} 正選及後備名額已滿 Platoon quota full`)
                    : '此行動已截止報名 Closed'}
                </div>
              )}
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}

function MyDuties({ refreshKey }: { refreshKey: number }) {
  const [rows, setRows] = useState<Registration[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [confirmId, setConfirmId] = useState('');
  const load = useCallback(() => { call<Registration[]>('myRegistrations').then(setRows).catch((e) => setErr(e.message)); }, []);
  useEffect(load, [load, refreshKey]);
  const withdraw = async (id: string) => {
    setBusy(id); setErr('');
    try { await call('withdraw', { reg_id: id }); setConfirmId(''); load(); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(''); }
  };
  if (!rows) return err ? <ErrorBox msg={err} /> : <Spinner />;
  if (!rows.length) return <Empty title="未有報更紀錄" hint="No duties yet. 到「行動列表」報名。" />;
  const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
  return (
    <div className="space-y-3">
      <ErrorBox msg={err} />
      {rows.map((r) => {
        const upcoming = (r.op?.date || '') >= today;
        const active = ['confirmed', 'pending', 'waitlist'].includes(r.status);
        return (
          <div key={r.id} className="card p-4" data-testid={`row-duty-${r.id}`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-semibold text-navy-800">{r.op?.title}</h3>
                <p className="mt-1 text-sm text-slate-600">{fmtDate(r.op?.date || '')} · {r.op?.muster_time}–{r.op?.dismiss_time} · {r.shift || '—'}</p>
                <p className="text-sm text-slate-600">地點 {r.op?.assembly_point || r.op?.location}</p>
                {r.parking === 'Y' && <p className="text-sm text-slate-600" data-testid={`text-park-status-${r.id}`}>泊車 {r.vehicle_no}：<b>{PARK_STATUS[r.park_status || '']}</b>{r.park_status !== 'approved' && '（未獲批前請勿駛入總部）'}</p>}
                {r.overnight === 'Y' && <p className="text-sm text-slate-600" data-testid={`text-ovn-status-${r.id}`}>夜間逗留：<b>{OVN_STATUS[r.overnight_status || '']}</b></p>}
                <p className="mt-1 font-mono text-xs text-slate-400">#{r.id}</p>
              </div>
              <Badge cls={STATUS_LABEL[r.status]?.cls}>{STATUS_LABEL[r.status]?.zh}</Badge>
            </div>
            {upcoming && active && (
              confirmId === r.id ? (
                <div className="mt-3 flex items-center justify-end gap-2 text-sm">
                  <span className="text-slate-600">確定退出？</span>
                  <button className="btn-outline py-1.5" onClick={() => setConfirmId('')}>取消</button>
                  <button className="btn-danger py-1.5" disabled={busy === r.id} onClick={() => withdraw(r.id)} data-testid={`button-confirm-withdraw-${r.id}`}>確定退出</button>
                </div>
              ) : (
                <div className="mt-3 text-right">
                  <button className="btn-danger py-1.5" onClick={() => setConfirmId(r.id)} data-testid={`button-withdraw-${r.id}`}>退出 Withdraw</button>
                </div>
              )
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function MemberHome({ user }: { user: User }) {
  const [tab, setTab] = useState<'ops' | 'mine'>('ops');
  const [k, setK] = useState(0);
  const [pinOpen, setPinOpen] = useState(false);
  const [pinDone, setPinDone] = useState(false);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
        <span className="flex-1">你好，<b className="text-navy-800">{user.rank} {user.name}</b>（{user.platoon} · {user.title} · {user.cas_no}）</span>
        <button className="btn-ghost px-2 py-1 text-xs" onClick={() => { setPinOpen(true); setPinDone(false); }} data-testid="button-change-pin">更改 PIN</button>
      </div>
      {pinOpen && (
        <Modal title="更改 PIN Change PIN" onClose={() => setPinOpen(false)}>
          {pinDone ? <div className="space-y-3 text-sm"><p className="text-emerald-700">PIN 已更新，下次登入請使用新 PIN。</p><button className="btn-primary w-full" onClick={() => setPinOpen(false)}>關閉</button></div>
            : <PinForm onDone={() => setPinDone(true)} />}
        </Modal>
      )}
      <Tabs value={tab} onChange={setTab} items={[{ id: 'ops', label: '行動列表 Operations' }, { id: 'mine', label: '我的報更 My Duties' }]} />
      {tab === 'ops' ? <OpsList onChanged={() => setK((x) => x + 1)} /> : <MyDuties refreshKey={k} />}
    </div>
  );
}
