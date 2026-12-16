import { useMemo, useState } from 'react';
import { call, fmtDate, OVN_STATUS, PARK_STATUS, type Operation, type Registration } from './api';
import { loadOfficer, mailto, makeOvernight, makeParking, overnightPeriod, overnightRegs, parkingRegs, parkingWarnings, saveOfficer, workingDaysBefore, hhmm, type Officer } from './forms';
import { ErrorBox, Modal, Tabs } from './ui';

function OfficerBox({ o, set, kind }: { o: Officer; set: (o: Officer) => void; kind: 'park' | 'ovn' }) {
  const inp = (k: keyof Officer, label: string, ph = '') => (
    <label><span className="label">{label}</span><input className="input" value={o[k]} placeholder={ph} onChange={(e) => set({ ...o, [k]: e.target.value })} data-testid={`input-officer-${k}`} /></label>
  );
  return (
    <fieldset className="rounded-md border border-slate-200 p-3">
      <legend className="px-1 text-xs font-medium text-slate-500">{kind === 'park' ? '乙部：單位主管或直屬長官 Supporting Officer' : '申請人（帶隊長官）Applicant'}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {inp('name', '姓名 Name')}
        {inp('post', '職位 Post', '例：PC-1/KB')}
        {inp('phone', '聯絡電話 Phone')}
        {kind === 'park' ? inp('email', '回覆批核結果電郵 Email') : inp('cas_no', '隊員編號 CAS No.')}
      </div>
      <p className="mt-1 text-xs text-slate-500">資料只儲存在此瀏覽器，下次自動填入。</p>
    </fieldset>
  );
}

export default function FormsPanel({ op, regs, onClose, onSaved }: { op: Operation; regs: Registration[]; onClose: () => void; onSaved: () => void }) {
  const pk = useMemo(() => parkingRegs(regs), [regs]);
  const allOv = useMemo(() => regs.filter((r) => r.overnight === 'Y' && ['confirmed', 'pending'].includes(r.status)), [regs]);
  const ov = useMemo(() => overnightRegs(regs), [regs]);
  const [tab, setTab] = useState<'park' | 'ovn'>(pk.length || !allOv.length ? 'park' : 'ovn');
  const [o, setO] = useState<Officer>(loadOfficer);
  const [reason, setReason] = useState('隊員出席中隊行動，需要駕車前往總部集合');
  const [ovReason, setOvReason] = useState(`${op.title} 行動需要`);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const setOfficer = (x: Officer) => { setO(x); saveOfficer(x); };
  const patch = async (r: Registration, p: Record<string, string>) => {
    setBusy(r.id); setErr('');
    try { await call('admin.updateRegistration', { reg_id: r.id, patch: p }); onSaved(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(''); }
  };
  const d = new Date(op.date + 'T00:00:00');
  const opWarn = parkingWarnings(op);
  const toSubmit = pk.filter((r) => r.park_status !== 'no_support' && r.park_status !== 'rejected');
  const gen = async (fn: () => Promise<void>) => {
    if (!o.name) return setErr('請先填寫長官姓名');
    setErr(''); setBusy('gen');
    try { await fn(); } catch (e) { setErr('未能生成文件：' + (e as Error).message); } finally { setBusy(''); }
  };
  const genPark = () => gen(async () => {
    await makeParking(op, toSubmit, o, reason);
    for (const r of toSubmit) if (!r.park_status) await call('admin.updateRegistration', { reg_id: r.id, patch: { park_status: 'support' } });
    onSaved();
  });
  const per = overnightPeriod(op);
  const parkMail = mailto(`臨時泊車證申請 - ${op.title} (${fmtDate(op.date)}) - 九龍區B中隊`,
    `助理文書主任(總務5)：\n\n夾附九龍區B中隊「${op.title}」（${fmtDate(op.date)}）臨時泊車證申請表共 ${toSubmit.length} 份，敬請批核。\n\n${toSubmit.map((r, i) => `${i + 1}. ${r.name}（${r.cas_no}）${r.vehicle_no} ${hhmm(r.park_from)}-${hhmm(r.park_to)}`).join('\n')}\n\n${o.name}\n${o.post}\n${o.phone}`);
  const ovMail = mailto(`夜間逗留申請 - ${op.title} (${fmtDate(op.date)}) - 九龍區B中隊`,
    `助理文書主任(總務5)：\n\n夾附九龍區B中隊「${op.title}」夜間逗留申請表，逗留日期 ${per.date}，時段 ${per.period}，共 ${ov.length} 人，敬請安排。\n\n${o.name}\n${o.post}\n${o.phone}`);
  return (
    <Modal title="泊車／夜間逗留申請 Parking & Overnight" onClose={onClose} wide>
      <div className="space-y-3 text-sm">
        <Tabs value={tab} onChange={setTab} items={[{ id: 'park', label: `臨時泊車 Parking（${pk.length}）` }, { id: 'ovn', label: `夜間逗留 Overnight（${allOv.length}）` }]} />
        <ErrorBox msg={err} />
        {tab === 'park' ? (
          <>
            {opWarn.length > 0 && <ul className="list-disc rounded-md bg-amber-50 p-3 pl-7 text-xs text-amber-800" data-testid="list-park-warn">{opWarn.map((w) => <li key={w}>{w}</li>)}</ul>}
            <OfficerBox o={o} set={setOfficer} kind="park" />
            <label className="block"><span className="label">支持原因 Reason</span><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} data-testid="input-park-reason" /></label>
            {pk.length === 0 ? <p className="text-slate-500">沒有正選隊員申請泊車。</p> : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs" data-testid="table-parking">
                  <thead><tr>{['隊員', '車牌／車種', '電話', '時段', '提示', '狀態'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                  <tbody>{pk.map((r) => {
                    const w = parkingWarnings(op, r).filter((x) => !opWarn.includes(x));
                    return (
                      <tr key={r.id}>
                        <td className="td">{r.platoon} {r.name}<div className="text-slate-500">{r.cas_no} {r.rank}</div></td>
                        <td className="td">{r.vehicle_no}<div className="text-slate-500">{r.vehicle_type || '私家車'}</div></td>
                        <td className="td">{r.contact_phone || <span className="text-red-600">未填</span>}</td>
                        <td className="td whitespace-nowrap">{hhmm(r.park_from)}-{hhmm(r.park_to)}</td>
                        <td className="td text-amber-700">{w.join('；')}</td>
                        <td className="td"><select className="input !w-auto py-1 text-xs" value={r.park_status || ''} disabled={busy === r.id} onChange={(e) => patch(r, { park_status: e.target.value })} data-testid={`select-park-status-${r.id}`}>
                          {Object.entries(PARK_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </select></td>
                      </tr>
                    );
                  })}</tbody>
                </table>
              </div>
            )}
            <p className="text-xs text-slate-500">每位申請人一份 Annex C（多於一份會打包成 ZIP）。甲部「申請人簽署」及乙部「長官簽署」須親筆簽署後，於停泊日期前最少 3 個工作天（不多於一個月）電郵至 aco-go5@cas.gov.hk 或傳真 2576 3021。四級或以上長官可自行簽署乙部。</p>
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary flex-1" disabled={!toSubmit.length || busy === 'gen'} onClick={genPark} data-testid="button-gen-parking">{busy === 'gen' ? '生成中…' : `生成泊車申請表 Word（${toSubmit.length}）`}</button>
              <a className={`btn-outline flex-1 text-center ${!toSubmit.length ? 'pointer-events-none opacity-50' : ''}`} href={parkMail} data-testid="link-mail-parking">電郵草稿 Email Draft</a>
            </div>
          </>
        ) : (
          <>
            {op.overnight_allowed !== 'Y' && <p className="rounded-md bg-amber-50 p-3 text-xs text-amber-800">此行動未設夜間逗留，請先在「修改 → 6. 住」開啟。</p>}
            {workingDaysBefore(d) < 3 && <p className="rounded-md bg-amber-50 p-3 text-xs text-amber-800">距逗留日期少於 3 個工作天（緊急行動除外）。</p>}
            <OfficerBox o={o} set={setOfficer} kind="ovn" />
            <div className="grid gap-2 sm:grid-cols-3">
              <label className="sm:col-span-3"><span className="label">逗留原因 Reason</span><input className="input" value={ovReason} onChange={(e) => setOvReason(e.target.value)} data-testid="input-ovn-reason" /></label>
              <p><span className="label">逗留日期</span>{per.date}</p>
              <p><span className="label">逗留時段</span>{per.period || <span className="text-red-600">未設定（修改 → 6. 住）</span>}</p>
              <p><span className="label">人數</span>{ov.length} 人（每表 20 人）</p>
            </div>
            {allOv.length === 0 ? <p className="text-slate-500">沒有正選隊員申請夜間逗留。</p> : (
              <table className="w-full border-collapse text-xs" data-testid="table-overnight">
                <thead><tr>{['#', '隊員', 'CAS No.', '狀態'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                <tbody>{allOv.map((r, i) => (
                  <tr key={r.id} className={r.overnight_status === 'rejected' ? 'text-slate-400 line-through' : ''}>
                    <td className="td">{i + 1}</td><td className="td">{r.platoon} {r.name} {r.rank}</td><td className="td">{r.cas_no}</td>
                    <td className="td"><select className="input !w-auto py-1 text-xs" value={r.overnight_status || ''} disabled={busy === r.id} onChange={(e) => patch(r, { overnight_status: e.target.value })} data-testid={`select-ovn-status-${r.id}`}>
                      {Object.entries(OVN_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select></td>
                  </tr>
                ))}</tbody>
              </table>
            )}
            <p className="text-xs text-slate-500">總部 2300–0700 關閉。表格由高級行動及訓練主任核准後交總務室；逗留人士須在大堂「夜間逗留登記冊」登記。</p>
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary flex-1" disabled={!ov.length || busy === 'gen'} onClick={() => gen(() => makeOvernight(op, ov, o, ovReason))} data-testid="button-gen-overnight">{busy === 'gen' ? '生成中…' : `生成夜間逗留申請表 Word（${ov.length} 人）`}</button>
              <a className={`btn-outline flex-1 text-center ${!ov.length ? 'pointer-events-none opacity-50' : ''}`} href={ovMail} data-testid="link-mail-overnight">電郵草稿 Email Draft</a>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
