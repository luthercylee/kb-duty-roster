import { useState } from 'react';
import { type Operation, type Registration, type User } from './api';
import { PARKING_HQ_HINT, OVERNIGHT_HQ_HINT } from './quotaSuggest';
import { GO5_EMAIL, loadOfficer, makeOvernight, makeParking, overnightPeriod, overnightRegs, parkingRegs, parkingWarnings, saveOfficer, type Officer } from './forms';
import { ErrorBox, Modal, Tabs } from './ui';
import { tr, translateText } from './i18n';

export function FormsPanel({ op, regs, user, onClose }: { op: Operation; regs: Registration[]; user: User; onClose: () => void }) {
  const [tab, setTab] = useState<'park' | 'ovn'>('park');
  const [o, setO] = useState<Officer>(() => {
    const saved = loadOfficer();
    return { ...saved, name: saved.name || user.name, post: saved.post || user.title, cas_no: saved.cas_no || user.cas_no };
  });
  const [parkReason, setParkReason] = useState(`成員須駕車往返九龍區總部出席中隊行動「${op.title}」`);
  const [ovReason, setOvReason] = useState(`出席中隊行動「${op.title}」，結束時間較晚／翌晨須早起出勤，須在總部暫歇`);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [hqAlert, setHqAlert] = useState('');

  const set = (k: keyof Officer, v: string) => setO((p) => { const n = { ...p, [k]: v }; saveOfficer(n); return n; });
  const pk = parkingRegs(regs);
  const ov = overnightRegs(regs);
  const opWarn = parkingWarnings(op);
  const per = overnightPeriod(op);

  const gen = async (fn: () => Promise<void>, hint: string) => {
    setErr('');
    if (!o.name.trim() || !o.phone.trim()) return setErr('請填寫長官姓名及聯絡電話');
    setBusy('gen');
    setHqAlert(hint);
    try { await fn(); } catch (e) { setErr((e as Error).message); } finally { setBusy(''); }
  };

  const mailto = `mailto:${GO5_EMAIL}?subject=${encodeURIComponent(`臨時泊車證申請 — ${op.date} ${op.title}（民安隊九龍區B中隊）`)}`;

  return (
    <Modal title={tr("總部申請表 HQ Application Forms")} onClose={onClose} wide>
      <div className="space-y-4 text-sm">
        <Tabs value={tab} onChange={setTab} items={[
          { id: 'park', label: tr`臨時泊車證（${pk.length}）` },
          { id: 'ovn', label: tr`夜間逗留（${ov.length}）` },
        ]} />
        {err && <ErrorBox msg={err} />}
        {hqAlert && (
          <div className="rounded-md border border-navy-300 bg-navy-50 px-3 py-2 text-xs text-navy-900" data-testid="hq-rule-alert">
            <div className="flex items-start justify-between gap-2">
              <div><p className="font-semibold">{tr("總部申請規則提示")}</p><p className="mt-1">{hqAlert}</p></div>
              <button className="btn-ghost px-1.5 py-0.5 text-xs" onClick={() => setHqAlert('')}>{tr("關閉")}</button>
            </div>
          </div>
        )}

        <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
          <p className="mb-2 text-xs font-semibold text-navy-800">{tr("提交／支持長官資料（自動記住於此瀏覽器）")}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <div><label className="label">{tr("姓名 *")}</label><input className="input" value={o.name} onChange={(e) => set('name', e.target.value)} data-testid="input-officer-name" /></div>
            <div><label className="label">{tr("職位")}</label><input className="input" value={o.post} onChange={(e) => set('post', e.target.value)} placeholder={tr("例：DC1/KB")} /></div>
            <div><label className="label">{tr("聯絡電話 *")}</label><input className="input" value={o.phone} onChange={(e) => set('phone', e.target.value)} data-testid="input-officer-phone" /></div>
            <div><label className="label">{tab === 'park' ? tr('電郵') : 'CAS No.'}</label>
              {tab === 'park'
                ? <input className="input" value={o.email} onChange={(e) => set('email', e.target.value)} placeholder={tr("例：name@cas.gov.hk")} />
                : <input className="input" value={o.cas_no} onChange={(e) => set('cas_no', e.target.value)} />}
            </div>
          </div>
          <div className="mt-2">
            <label className="label">{tab === 'park' ? tr('支持原因') : tr('逗留原因')}</label>
            <input className="input" value={tab === 'park' ? parkReason : ovReason} onChange={(e) => tab === 'park' ? setParkReason(e.target.value) : setOvReason(e.target.value)} />
          </div>
        </div>

        {tab === 'park' ? (
          <>
            {opWarn.length > 0 && (
              <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <p className="font-semibold">{tr("總部泊車規則提示：")}</p>
                <ul className="mt-1 list-disc pl-4">{opWarn.map((w, i) => <li key={i}>{translateText(w)}</li>)}</ul>
              </div>
            )}
            {pk.length === 0 ? <p className="text-slate-500">{tr("沒有已確認正選隊員申請泊車。")}</p> : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs" data-testid="table-parking">
                  <thead><tr>{[tr('隊員'), tr('車牌'), tr('車種'), tr('時段'), tr('電話')].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                  <tbody>{pk.map((r) => {
                    const rw = parkingWarnings(op, r);
                    return (
                      <tr key={r.id}>
                        <td className="td">{r.platoon} {r.name}<div className="text-slate-400">{r.cas_no}</div></td>
                        <td className="td font-mono">{r.vehicle_no}</td>
                        <td className="td">{r.vehicle_type || tr('私家車')}</td>
                        <td className="td">{r.park_from || op.muster_time}–{r.park_to || op.dismiss_time}
                          {rw.filter((w) => !opWarn.includes(w)).map((w, i) => <div key={i} className="text-amber-700">⚠ {translateText(w)}</div>)}
                        </td>
                        <td className="td">{r.contact_phone || '—'}</td>
                      </tr>
                    );
                  })}</tbody>
                </table>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary flex-1" disabled={!pk.length || busy === 'gen'} onClick={() => gen(() => makeParking(op, pk, o, parkReason), PARKING_HQ_HINT)} data-testid="button-gen-parking">
                {busy === 'gen' ? tr('生成中…') : tr`生成泊車申請表 Word（${pk.length} 份${pk.length > 1 ? ' ZIP' : ''}）`}
              </button>
              <a className="btn-outline" href={mailto}>{tr("以電郵交 GO5")}</a>
            </div>
          </>
        ) : (
          <>
            <div className="grid gap-1 rounded-md bg-slate-50 p-3 text-xs sm:grid-cols-3">
              <p><span className="label">{tr("日期")}</span>{per.date}</p>
              <p><span className="label">{tr("時段")}</span>{per.period || '—'}</p>
              <p><span className="label">{tr("人數")}</span>{ov.length} {tr("人（每表 20 人）")}</p>
            </div>
            {ov.length === 0 ? <p className="text-slate-500">{tr("沒有已確認正選隊員申請夜間逗留。")}</p> : (
              <table className="w-full border-collapse text-xs" data-testid="table-overnight">
                <thead><tr>{['#', tr('隊員'), 'CAS No.'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                <tbody>{ov.map((r, i) => (
                  <tr key={r.id}>
                    <td className="td">{i + 1}</td>
                    <td className="td">{r.platoon} {r.name} {r.rank}</td>
                    <td className="td">{r.cas_no}</td>
                  </tr>
                ))}</tbody>
              </table>
            )}
            <p className="text-xs text-slate-500">{tr("總部 2300–0700 關閉。表格由高級行動及訓練主任核准後交總務室；逗留人士須在大堂「夜間逗留登記冊」登記。")}</p>
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary flex-1" disabled={!ov.length || busy === 'gen'} onClick={() => gen(() => makeOvernight(op, ov, o, ovReason), OVERNIGHT_HQ_HINT)} data-testid="button-gen-overnight">{busy === 'gen' ? tr('生成中…') : tr`生成夜間逗留申請表 Word（${ov.length} 人）`}</button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
