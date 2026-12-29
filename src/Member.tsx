import { useCallback, useEffect, useState } from 'react';
import { PinForm } from './PinForm';
import { call, fmtDate, fmtDT, fmtRecruitStrength, fmtTotalStrength, hoursUntilMuster, mealProvided, normalizeMealMode, opLocation, opTitle, splitList, transportProvided, parkingProvided, zh, STATUS_LABEL, OP_STATUS, type Operation, type Registration, type User } from './api';
import { Time24 } from './ui';
import { PARKING_HQ_HINT, OVERNIGHT_HQ_HINT } from './quotaSuggest';
import { Badge, Empty, ErrorBox, Info, Modal, Spinner, Tabs } from './ui';
import { tr, translateText } from './i18n';

function Sec({ t, children }: { t: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-1 border-b border-slate-100 pb-0.5 text-xs font-semibold uppercase tracking-wide text-navy-600">{translateText(t)}</h3>
      <dl>{children}</dl>
    </section>
  );
}

export function OpDetails({ op }: { op: Partial<Operation> }) {
  const dress = [op.uniform, splitList(op.dress_extras).map(zh).join('、') && `另備：${splitList(op.dress_extras).map(zh).join('、')}`, op.dress_code && (/^其他裝備[:：]/.test(op.dress_code) ? op.dress_code : '其他裝備：' + op.dress_code)].filter(Boolean).join('\n');
  const meal = normalizeMealMode(op.meal_mode);
  const vehicleInfo = [op.vehicle_driver && `司機：${op.vehicle_driver}`, op.vehicle_phone && `電話：${op.vehicle_phone}`, op.vehicle_kind, op.vehicle_plate].filter(Boolean).join(' / ');
  const transportText = transportProvided(op)
    ? ['提供交通接送', vehicleInfo || op.vehicles].filter(Boolean).join('\n')
    : [op.transport_mode && zh(op.transport_mode)].filter(Boolean).join('：');
  return (
    <div className="space-y-3">
      <Sec t={tr("時 Time")}>
        <Info label={tr("日期 Date")} value={op.date_end && op.date_end !== op.date ? `${fmtDate(op.date || '')} 至 ${fmtDate(op.date_end)}` : fmtDate(op.date || '')} />
        <Info label={tr("集合時間")} value={op.muster_time} />
        <Info label={tr("行動時間")} value={[op.op_start, op.dismiss_time].filter(Boolean).join(' – ')} />
        <Info label={tr("截止報名")} value={fmtDT(op.deadline || '')} />
      </Sec>
      <Sec t={tr("地 Location")}>
        <Info label={tr("集合地點")} value={op.assembly_point} />
        <Info label={tr("行動地點")} value={opLocation(op)} />
      </Sec>
      <Sec t={tr("人 Manpower")}>
        <Info label="OIC" value={op.oic} />
        <Info label="2nd-IC" value={op.deputy} />
        <Info label="3rd-IC" value={op.third_ic} />
        <Info label={tr("行動總實力")} value={fmtTotalStrength(op.manpower_total)} />
        <Info label={tr("招募實力")} value={fmtRecruitStrength(op)} />
      </Sec>
      <Sec t={tr("制服飾")}>
        <Info label={tr("制服")} value={dress} />
      </Sec>
      <Sec t={tr("食 Meals")}>
        <Info label={tr("膳食")} value={meal} />
      </Sec>
      <Sec t={tr("住 Overnight")}>
        <Info label={tr("夜間逗留")} value={op.overnight_allowed === 'Y' ? `可申請：${op.overnight_location || ''}${op.overnight_from ? `（${op.overnight_from} 至翌日 ${op.overnight_to}）` : ''}` : '不設'} />
      </Sec>
      <Sec t={tr("行 Transport")}>
        <Info label={tr("交通")} value={transportText} />
        <Info label={tr("總部泊車")} value={parkingProvided(op) ? '可申請總部臨時泊車' : '不提供泊車申請'} />
      </Sec>
    </div>
  );
}

/** 隊員報名／修改報名選項表單（共用） */
function RegOptionsForm({
  op,
  initial,
  submitLabel,
  onSubmit,
}: {
  op: Partial<Operation>;
  initial?: Partial<Registration>;
  submitLabel: string;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const hasMeal = mealProvided(op), hasTr = transportProvided(op);
  const initVt = initial?.vehicle_type || '私家車';
  const isCustomVt = !['私家車', '電單車'].includes(initVt);
  const [f, setF] = useState({
    meal: initial ? initial.meal === 'Y' : hasMeal,
    meal_pref: initial?.meal_pref || '一般 Normal',
    parking: initial ? initial.parking === 'Y' : false,
    vehicle_no: initial?.vehicle_no || '',
    vehicle_type: isCustomVt ? '其他' : initVt,
    vehicle_other: isCustomVt ? initVt.replace(/^其他[:：]?\s*/, '') : '',
    contact_phone: initial?.contact_phone || '',
    park_from: initial?.park_from || op.muster_time || '',
    park_to: initial?.park_to || op.dismiss_time || '',
    overnight: initial ? initial.overnight === 'Y' : false,
    transport: initial?.transport || '',
    remarks: initial?.remarks || '',
    early_leave: initial ? initial.early_leave === 'Y' : false,
    early_leave_time: initial?.early_leave_time || op.early_leave_time || '',
    late_arrival: initial ? initial.late_arrival === 'Y' : false,
    self_arrive: initial ? initial.self_arrive === 'Y' : false,
  });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [hintPopup, setHintPopup] = useState<{ title: string; body: string } | null>(null);
  const set = (k: string, v: unknown) => setF((p) => ({ ...p, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (f.parking && !f.vehicle_no.trim()) return setErr('請填寫車牌號碼 Vehicle No.');
    if (f.parking && !/^[2-9]\d{7}$/.test(f.contact_phone.replace(/\s/g, ''))) return setErr('泊車申請須填寫 8 位聯絡電話 Contact Phone');
    setBusy(true);
    try {
      const vt = f.vehicle_type === '其他' ? `其他：${f.vehicle_other.trim() || '其他'}` : f.vehicle_type;
      await onSubmit({ ...f, vehicle_type: vt });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const hasTimeTicks = op.allow_early_leave === 'Y' || op.allow_late_arrival === 'Y' || op.allow_self_arrive === 'Y';

  return (
    <form onSubmit={submit} className="space-y-4">
      {err && <ErrorBox msg={err} />}
      {hintPopup && (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950" data-testid="member-hq-hint">
          <div className="flex items-start justify-between gap-2">
            <div><p className="font-semibold">{translateText(hintPopup.title)}</p><p className="mt-1">{translateText(hintPopup.body)}</p></div>
            <button type="button" className="btn-ghost shrink-0 whitespace-nowrap px-2.5 py-0.5 text-xs" onClick={() => setHintPopup(null)}>{tr("知道了")}</button>
          </div>
        </div>
      )}

      {hasTimeTicks && (
        <div>
          <span className="label">{tr("報更時間選項（如有需要請剔選）")}</span>
          <div className="mt-1.5 flex flex-wrap gap-3">
            {op.allow_early_leave === 'Y' && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={f.early_leave} onChange={(e) => set('early_leave', e.target.checked)} data-testid="checkbox-early-leave" /> {tr("早走")}</label>
            )}
            {op.allow_early_leave === 'Y' && f.early_leave && (
              <label className="flex items-center gap-2 text-sm">{tr("早走時間")}
                <Time24 value={f.early_leave_time} onChange={(v) => set('early_leave_time', v)} testId="input-early-leave-time" label="早走時間" />
              </label>
            )}
            {op.allow_late_arrival === 'Y' && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={f.late_arrival} onChange={(e) => set('late_arrival', e.target.checked)} data-testid="checkbox-late-arrival" /> {tr("遲到")}</label>
            )}
            {op.allow_self_arrive === 'Y' && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={f.self_arrive} onChange={(e) => set('self_arrive', e.target.checked)} data-testid="checkbox-self-arrive" /> {tr("自行到場")}</label>
            )}
          </div>
        </div>
      )}

      {hasMeal && (
        <div className="space-y-2 rounded-md border border-slate-200 p-3">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={f.meal} onChange={(e) => set('meal', e.target.checked)} data-testid="checkbox-meal" />
            {tr("需要膳食（")}{translateText(normalizeMealMode(op.meal_mode))}）
          </label>
          {f.meal && (
            <select className="input" value={f.meal_pref} onChange={(e) => set('meal_pref', e.target.value)} data-testid="select-meal-pref">
              <option value={"一般 Normal"}>{tr("一般 Normal")}</option><option value={"素食 Vegetarian"}>{tr("素食 Vegetarian")}</option><option value={"清真 Halal"}>{tr("清真 Halal")}</option><option value={"不要牛肉 No Beef"}>{tr("不要牛肉 No Beef")}</option>
            </select>
          )}
        </div>
      )}

      {hasTr && (
        <div>
          <label className="label">{tr("交通安排 Transport")}</label>
          <select className="input" value={f.transport} onChange={(e) => set('transport', e.target.value)}>
            <option value="">{tr("乘坐中隊接送車")}</option>
            <option value="自行前往">{tr("自行前往")}</option>
          </select>
        </div>
      )}

      {parkingProvided(op) && (
        <div className="space-y-2 rounded-md border border-slate-200 p-3">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={f.parking}
              onChange={(e) => {
                set('parking', e.target.checked);
                if (e.target.checked) setHintPopup({ title: '總部泊車規則提示', body: PARKING_HQ_HINT });
              }}
              data-testid="checkbox-parking"
            />
            {tr("申請總部臨時泊車 HQ Temporary Parking")}</label>
          {f.parking && (
            <div className="grid gap-2 pt-1 sm:grid-cols-2">
              <div><label className="label">{tr("車牌號碼 *")}</label><input className="input" value={f.vehicle_no} onChange={(e) => set('vehicle_no', e.target.value)} placeholder={tr("例：AB1234")} data-testid="input-vehicle-no" /></div>
              <div><label className="label">{tr("聯絡電話（8 位）*")}</label><input className="input" value={f.contact_phone} onChange={(e) => set('contact_phone', e.target.value)} placeholder={tr("例：91234567")} data-testid="input-contact-phone" /></div>
              <div>
                <label className="label">{tr("車輛類型")}</label>
                <select className="input" value={f.vehicle_type} onChange={(e) => set('vehicle_type', e.target.value)}>
                  <option value={"私家車"}>{tr("私家車")}</option><option value={"電單車"}>{tr("電單車")}</option><option value={"其他"}>{tr("其他")}</option>
                </select>
              </div>
              {f.vehicle_type === '其他' && (
                <div><label className="label">{tr("註明車種")}</label><input className="input" value={f.vehicle_other} onChange={(e) => set('vehicle_other', e.target.value)} /></div>
              )}
              <div><label className="label">{tr("泊車開始")}</label><Time24 value={f.park_from} onChange={(v) => set('park_from', v)} label="泊車開始" /></div>
              <div><label className="label">{tr("泊車結束")}</label><Time24 value={f.park_to} onChange={(v) => set('park_to', v)} label="泊車結束" /></div>
            </div>
          )}
        </div>
      )}

      {op.overnight_allowed === 'Y' && (
        <div className="rounded-md border border-slate-200 p-3">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={f.overnight}
              onChange={(e) => {
                set('overnight', e.target.checked);
                if (e.target.checked) setHintPopup({ title: '總部夜間逗留規則提示', body: OVERNIGHT_HQ_HINT });
              }}
              data-testid="checkbox-overnight"
            />
            {tr("申請總部夜間逗留（")}{op.overnight_location || tr('總部休息室')}）
          </label>
        </div>
      )}

      <div>
        <label className="label">{tr("備註 Remarks（選填）")}</label>
        <textarea className="input" rows={2} value={f.remarks} onChange={(e) => set('remarks', e.target.value)} placeholder={tr("如有特別需要可填寫")} />
      </div>

      <button type="submit" disabled={busy} className="btn-primary w-full" data-testid="button-submit-reg">
        {busy ? tr('處理中…') : submitLabel}
      </button>
    </form>
  );
}

function OpsList({ onChanged }: { onChanged: () => void }) {
  const [ops, setOps] = useState<Operation[] | null>(null);
  const [err, setErr] = useState('');
  const [detail, setDetail] = useState<Operation | null>(null);
  const [regOp, setRegOp] = useState<Operation | null>(null);
  const [editItem, setEditItem] = useState<{ op: Operation; reg: Registration } | null>(null);
  const [waAlert, setWaAlert] = useState('');

  const load = useCallback(() => {
    setErr('');
    call<Operation[]>('listOperations').then(setOps).catch((e) => setErr(e.message));
  }, []);
  useEffect(() => { load(); }, [load]);

  if (err) return <ErrorBox msg={err} />;
  if (!ops) return <Spinner />;
  if (!ops.length) return <Empty title={tr("暫時沒有開放或即將進行的行動。")} />;

  return (
    <div className="space-y-3">
      {waAlert && (
        <Modal title={tr("請通知行動指揮官")} onClose={() => setWaAlert('')}>
          <div className="space-y-3 text-sm">
            <p className="text-amber-900">{translateText(waAlert)}</p>
            <button className="btn-primary w-full" onClick={() => setWaAlert('')}>{tr("知道了")}</button>
          </div>
        </Modal>
      )}

      {ops.map((op) => {
        const my = op.my;
        const st = my ? STATUS_LABEL[my.status] : null;
        const opSt = OP_STATUS[op.status] || { zh: op.status, cls: 'bg-slate-100 text-slate-600 ring-slate-200' };
        const isConfirmed = !!op.confirmed_at;
        const locked48h = isConfirmed && hoursUntilMuster(op) <= 48;
        return (
          <div key={op.id} className="card p-4" data-testid={`op-card-${op.id}`}>
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 text-xs font-medium text-ember-700">{translateText(zh(op.type))}</p>
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                <Badge cls={opSt.cls}>{opSt.zh}</Badge>
                {st && <Badge cls={st.cls}>{st.zh}</Badge>}
              </div>
            </div>
            <h3 className="mt-0.5 text-base font-semibold text-navy-800">{opTitle(op)}</h3>
            <div className="mt-1.5 text-sm text-slate-600">
              <p className="sm:inline">{translateText(fmtDate(op.date))}</p>
              <p className="sm:inline"><span className="hidden sm:inline"> {tr("· ")}</span>{tr("集合")}{' '}{op.muster_time}</p>
              <p className="sm:inline"><span className="hidden sm:inline"> · </span>{translateText(op.assembly_point || opLocation(op))}</p>
            </div>
            {op.deadline && <p className="mt-0.5 text-xs text-slate-600">{tr("截止報名：")}{fmtDT(op.deadline)}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              <button className="btn-outline py-1.5 text-xs" onClick={() => setDetail(op)}>{tr("檢視詳情")}</button>
              {!my && op.can_register && (
                <button className="btn-primary py-1.5 text-xs" onClick={() => setRegOp(op)} data-testid={`button-register-${op.id}`}>{tr("報名 Register")}</button>
              )}
              {my && (
                <button
                  className="btn-outline py-1.5 text-xs"
                  onClick={() => locked48h ? setWaAlert('距離集合時間不足 48 小時，不可修改報名選項，請用 WhatsApp 通知行動指揮官。') : setEditItem({ op, reg: my })}
                  data-testid={`button-edit-reg-${op.id}`}
                >
                  {tr("修改報名選項")}</button>
              )}
            </div>
          </div>
        );
      })}

      {detail && (
        <Modal title={detail.title} onClose={() => setDetail(null)}>
          <OpDetails op={detail} />
        </Modal>
      )}

      {regOp && (
        <Modal title={tr`報名 — ${regOp.title}`} onClose={() => setRegOp(null)}>
          <p className="mb-3 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600" data-testid="register-summary">
            {translateText(fmtDate(regOp.date || ''))}{' · '}{tr("集合")}{' '}{regOp.muster_time || '—'}{' · '}{translateText(regOp.assembly_point || opLocation(regOp))}
          </p>
          <RegOptionsForm
            op={regOp}
            submitLabel={tr("確認報名 Submit Registration")}
            onSubmit={async (payload) => {
              await call('register', { op_id: regOp.id, ...payload });
              setRegOp(null);
              load();
              onChanged();
            }}
          />
        </Modal>
      )}

      {editItem && (
        <Modal title={tr`修改報名選項 — ${opTitle(editItem.op)}`} onClose={() => setEditItem(null)}>
          <RegOptionsForm
            op={editItem.op}
            initial={editItem.reg}
            submitLabel={tr("儲存修改 Save Changes")}
            onSubmit={async (payload) => {
              const res = await call<{ reg: Registration; whatsapp_prompt: boolean; message: string }>('updateRegistration', { reg_id: editItem.reg.id, patch: payload });
              setEditItem(null);
              if (res.whatsapp_prompt) setWaAlert(res.message);
              load();
              onChanged();
            }}
          />
        </Modal>
      )}
    </div>
  );
}

function MyDuties({ refreshKey }: { refreshKey: number }) {
  const [list, setList] = useState<Registration[] | null>(null);
  const [err, setErr] = useState('');
  const [confirmId, setConfirmId] = useState('');
  const [busy, setBusy] = useState('');
  const [editReg, setEditReg] = useState<Registration | null>(null);
  const [waAlert, setWaAlert] = useState('');

  const load = useCallback(() => {
    setErr('');
    call<Registration[]>('myRegistrations').then(setList).catch((e) => setErr(e.message));
  }, []);
  useEffect(() => { load(); }, [load, refreshKey]);

  const doCancelOrWithdraw = async (r: Registration) => {
    setBusy(r.id);
    setErr('');
    const isConfirmed = !!r.op?.confirmed_at;
    try {
      await call(isConfirmed ? 'withdraw' : 'cancelRegistration', { reg_id: r.id });
      setConfirmId('');
      load();
    } catch (e) {
      const msg = (e as Error).message;
      if (msg.includes('WhatsApp')) setWaAlert(msg);
      else setErr(msg);
    } finally {
      setBusy('');
    }
  };

  if (err) return <ErrorBox msg={err} />;
  if (!list) return <Spinner />;
  if (!list.length) return <Empty title={tr("你暫時未有任何報名紀錄。")} />;

  return (
    <div className="space-y-3">
      {waAlert && (
        <Modal title={tr("請以 WhatsApp 通知行動指揮官")} onClose={() => setWaAlert('')}>
          <div className="space-y-3 text-sm">
            <p className="text-amber-900">{translateText(waAlert)}</p>
            <button className="btn-primary w-full" onClick={() => setWaAlert('')}>{tr("知道了")}</button>
          </div>
        </Modal>
      )}

      {list.map((r) => {
        const op = r.op || {};
        const st = STATUS_LABEL[r.status] || { zh: r.status, cls: 'bg-slate-100 text-slate-600 ring-slate-200' };
        const isActive = r.status !== 'withdrawn' && r.status !== 'cancelled';
        const isConfirmed = !!op.confirmed_at;
        const locked48h = isConfirmed && hoursUntilMuster(op) <= 48;
        const ticks = [r.early_leave === 'Y' && (tr('早走') + (r.early_leave_time ? ' ' + r.early_leave_time : '')), r.late_arrival === 'Y' && tr('遲到'), r.self_arrive === 'Y' && tr('自行到場')].filter(Boolean).join('、');

        return (
          <div key={r.id} className="card p-4" data-testid={`my-reg-${r.id}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-navy-800">{opTitle(op) || r.op_id}</h3>
                <p className="text-xs text-slate-500">{translateText(fmtDate(op.date || ''))} {tr("· 集合")}{' '}{op.muster_time} · {translateText(op.assembly_point || opLocation(op))}</p>
              </div>
              <Badge cls={st.cls}>{st.zh}</Badge>
            </div>

            {r.notice && (
              <div className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950" data-testid={`reg-notice-${r.id}`}>
                <b>{tr("系統通知：")}</b>{translateText(r.notice)}
              </div>
            )}

            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
              {ticks && <span>{tr("時間備註：")}{ticks}</span>}
              {r.meal === 'Y' && <span>{tr("膳食：")}{r.meal_pref ? translateText(r.meal_pref) : tr('需要')}</span>}
              {r.parking === 'Y' && <span>{tr("泊車：")}{r.vehicle_no}（{r.park_from}–{r.park_to}）</span>}
              {r.overnight === 'Y' && <span>{tr("夜間逗留：已申請")}</span>}
              {r.remarks && <span>{tr("備註：")}{r.remarks}</span>}
            </div>

            {isActive && (
              <div className="mt-3 flex flex-wrap justify-end gap-2">
                <button
                  className="btn-outline py-1.5 text-xs"
                  onClick={() => locked48h ? setWaAlert('距離集合時間不足 48 小時，不可修改報名選項，請用 WhatsApp 通知行動指揮官。') : setEditReg(r)}
                  data-testid={`button-my-edit-${r.id}`}
                >
                  {tr("修改選項")}</button>
                {confirmId === r.id ? (
                  <>
                    <button className="btn-ghost py-1.5 text-xs" onClick={() => setConfirmId('')}>{tr("返回")}</button>
                    <button
                      className="btn-danger py-1.5 text-xs"
                      disabled={busy === r.id}
                      onClick={() => doCancelOrWithdraw(r)}
                      data-testid={`button-confirm-withdraw-${r.id}`}
                    >
                      {busy === r.id ? tr('處理中…') : isConfirmed ? tr('確定退出') : tr('確定取消報名')}
                    </button>
                  </>
                ) : (
                  <button
                    className="btn-danger py-1.5 text-xs"
                    onClick={() => locked48h ? setWaAlert('距離集合時間不足 48 小時，不可在系統退出，請用 WhatsApp 通知行動指揮官。') : setConfirmId(r.id)}
                    data-testid={`button-withdraw-${r.id}`}
                  >
                    {isConfirmed ? tr('退出 Withdraw') : tr('取消報名 Cancel')}
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}

      {editReg && (
        <Modal title={tr`修改報名選項 — ${editReg.op?.title || ''}`} onClose={() => setEditReg(null)}>
          <RegOptionsForm
            op={editReg.op || {}}
            initial={editReg}
            submitLabel={tr("儲存修改 Save Changes")}
            onSubmit={async (payload) => {
              const res = await call<{ reg: Registration; whatsapp_prompt: boolean; message: string }>('updateRegistration', { reg_id: editReg.id, patch: payload });
              setEditReg(null);
              if (res.whatsapp_prompt) setWaAlert(res.message);
              load();
            }}
          />
        </Modal>
      )}
    </div>
  );
}

export default function MemberHome({ user }: { user: User }) {
  const [tab, setTab] = useState<'ops' | 'mine'>('ops');
  const [k, setK] = useState(0);
  const [pinOpen, setPinOpen] = useState(false);
  const [pinDone, setPinDone] = useState(false);
  const [notices, setNotices] = useState<Registration[]>([]);

  useEffect(() => {
    call<Registration[]>('myRegistrations')
      .then((list) => setNotices(list.filter((r) => !!r.notice)))
      .catch(() => {});
  }, [k]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
        <span className="flex-1">{tr("你好，")}<b className="text-navy-800">{user.rank} {user.name}</b>（{user.platoon} · {user.title} · {user.cas_no}）</span>
        <button className="btn-ghost px-2 py-1 text-xs" onClick={() => { setPinOpen(true); setPinDone(false); }} data-testid="button-change-pin">{tr("更改 PIN")}</button>
      </div>

      {notices.length > 0 && (
        <div className="space-y-1.5 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950" data-testid="member-notices-banner">
          <p className="font-semibold">{tr("系統通知（長官代辦紀錄）")}</p>
          {notices.map((n) => (
            <p key={n.id}>• {translateText(n.notice)}</p>
          ))}
        </div>
      )}

      {pinOpen && (
        <Modal title={tr("更改 PIN Change PIN")} onClose={() => setPinOpen(false)}>
          {pinDone ? <div className="space-y-3 text-sm"><p className="text-emerald-700">{tr("PIN 已更新，下次登入請使用新 PIN。")}</p><button className="btn-primary w-full" onClick={() => setPinOpen(false)}>{tr("關閉")}</button></div>
            : <PinForm onDone={() => setPinDone(true)} />}
        </Modal>
      )}
      <Tabs value={tab} onChange={setTab} items={[{ id: 'ops', label: '行動列表 Operations' }, { id: 'mine', label: '我的報更 My Duties' }]} />
      {tab === 'ops' ? <OpsList onChanged={() => setK((x) => x + 1)} /> : <MyDuties refreshKey={k} />}
    </div>
  );
}
