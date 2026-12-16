import { useEffect, useMemo, useState } from 'react';
import { call, fmtDate, hoursOf, PLATOONS, STATUS_LABEL, type Member, type Operation, type Registration } from './api';
import { Empty, ErrorBox, Spinner, exportXlsx } from './ui';

type Data = { operations: Operation[]; registrations: Registration[]; members: Member[] };
type Cell = string | number;

const sortReg = (a: Registration, b: Registration) => a.platoon.localeCompare(b.platoon) || a.cas_no.localeCompare(b.cas_no);

export function nominalRollRows(_op: Partial<Operation>, regs: Registration[]): Cell[][] {
  const list = regs.filter((r) => r.status === 'confirmed').sort(sortReg);
  return [
    ['序號 No.', '分隊 Platoon', '職級 Rank', 'CAS No.', '職位 Title', '姓名 Name', '更次 Shift', '膳食 Meal', '車牌 Vehicle', '交通 Transport', '簽到 In', '簽退 Out', '簽名 Signature'],
    ...list.map((r, i) => [i + 1, r.platoon, r.rank, r.cas_no, r.title, r.name, r.shift, r.meal === 'Y' ? r.meal_pref || 'Y' : '', r.parking === 'Y' ? r.vehicle_no : '', r.transport, r.check_in, r.check_out, '']),
  ];
}

function useReport(d: Data, type: string, opId: string) {
  return useMemo(() => {
    const ops = Object.fromEntries(d.operations.map((o) => [o.id, o]));
    const op = ops[opId];
    const regs = d.registrations;
    if (type === 'roll') {
      if (!op) return null;
      return { title: `行動人手表 Nominal Roll — ${op.title}`, sub: `${fmtDate(op.date)} ${op.muster_time}–${op.dismiss_time} · ${op.assembly_point}`, rows: nominalRollRows(op, regs.filter((r) => r.op_id === opId)) };
    }
    if (type === 'meal') {
      if (!op) return null;
      const list = regs.filter((r) => r.op_id === opId && r.status === 'confirmed');
      const prefs: Record<string, number> = {};
      list.filter((r) => r.meal === 'Y').forEach((r) => { const k = r.meal_pref || '一般 Normal'; prefs[k] = (prefs[k] || 0) + 1; });
      const rows: Cell[][] = [['項目 Item', '數量 / 資料', '備註']];
      rows.push(['確認人數 Confirmed', list.length, '']);
      rows.push(['需要膳食 Meals', list.filter((r) => r.meal === 'Y').length, '']);
      Object.entries(prefs).forEach(([k, v]) => rows.push([`  · ${k}`, v, '']));
      const park = list.filter((r) => r.parking === 'Y').sort(sortReg);
      rows.push(['申請泊車 Parking', park.length, '']);
      park.forEach((r) => rows.push([`  · ${r.vehicle_no}`, `${r.platoon} ${r.rank} ${r.name}`, r.cas_no]));
      const pick = list.filter((r) => r.transport.includes('接載'));
      rows.push(['需要接載 Pick-up', pick.length, pick.map((r) => r.name).join('、')]);
      return { title: `膳食及泊車統計 Meal / Parking Summary — ${op.title}`, sub: `${fmtDate(op.date)} · ${op.assembly_point}`, rows };
    }
    if (type === 'platoon') {
      const rows: Cell[][] = [['分隊 Platoon', '隊員人數 Strength', '報名人次 Registrations', '確認 Confirmed', '出席 Present', '缺席 Absent', '退出 Withdrawn', '行動時數 Hours', '出勤率 Turn-out %']];
      let tot = [0, 0, 0, 0, 0, 0, 0];
      PLATOONS.forEach((p) => {
        const rs = regs.filter((r) => r.platoon === p);
        const strength = d.members.filter((m) => m.platoon === p && m.active !== 'N').length;
        const present = rs.filter((r) => r.attendance === 'present').length;
        const hours = rs.reduce((s, r) => s + hoursOf(ops[r.op_id], r), 0);
        const people = new Set(rs.filter((r) => r.attendance === 'present').map((r) => r.cas_no)).size;
        const v = [strength, rs.filter((r) => r.status !== 'withdrawn').length, rs.filter((r) => r.status === 'confirmed').length, present, rs.filter((r) => r.attendance === 'absent').length, rs.filter((r) => r.status === 'withdrawn').length, Math.round(hours * 10) / 10];
        tot = tot.map((x, i) => x + v[i]);
        rows.push([p, ...v, strength ? `${Math.round((people / strength) * 100)}%` : '—']);
      });
      rows.push(['合計 Total', ...tot.map((x) => Math.round(x * 10) / 10), '']);
      return { title: '分隊行動出勤統計 Platoon Turn-out Statistics', sub: `共 ${d.operations.length} 個行動`, rows, note: '出勤率 = 期內曾出席行動的隊員人數 ÷ 分隊人數' };
    }
    if (type === 'hours') {
      const by: Record<string, { m: Partial<Member>; n: number; h: number; ab: number; wd: number }> = {};
      d.members.forEach((m) => { by[m.cas_no] = { m, n: 0, h: 0, ab: 0, wd: 0 }; });
      regs.forEach((r) => {
        const x = (by[r.cas_no] ??= { m: { cas_no: r.cas_no, name: r.name, rank: r.rank, title: r.title, platoon: r.platoon }, n: 0, h: 0, ab: 0, wd: 0 });
        if (r.attendance === 'present') { x.n++; x.h += hoursOf(ops[r.op_id], r); }
        if (r.attendance === 'absent') x.ab++;
        if (r.status === 'withdrawn') x.wd++;
      });
      const list = Object.values(by).sort((a, b) => b.h - a.h || (a.m.platoon || '').localeCompare(b.m.platoon || ''));
      return {
        title: '個人行動時數 Operational Service Hours', sub: '', rows: [
          ['分隊 Platoon', '職級 Rank', 'CAS No.', '職位 Title', '姓名 Name', '出席次數 Duties', '行動時數 Hours', '缺席 Absent', '退出 Withdrawn'],
          ...list.map((x) => [x.m.platoon || '', x.m.rank || '', x.m.cas_no || '', x.m.title || '', x.m.name || '', x.n, Math.round(x.h * 10) / 10, x.ab, x.wd]),
        ], note: '時數以簽到／簽退時間計算；未有簽到紀錄但標示出席者，以集合至解散時間計算。',
      };
    }
    // absence
    const list = regs.filter((r) => r.status === 'withdrawn' || r.attendance === 'absent' || r.status === 'rejected')
      .sort((a, b) => (ops[b.op_id]?.date || '').localeCompare(ops[a.op_id]?.date || ''));
    return {
      title: '缺席及退出紀錄 Absence / Withdrawal Report', sub: '', rows: [
        ['日期 Date', '行動 Operation', '分隊', '職級', 'CAS No.', '姓名', '類別 Type', '更新時間', '備註'],
        ...list.map((r) => [ops[r.op_id]?.date || '', ops[r.op_id]?.title || '', r.platoon, r.rank, r.cas_no, r.name, r.attendance === 'absent' ? '缺席 Absent' : STATUS_LABEL[r.status]?.zh, r.updated_at.replace('T', ' '), [r.remarks, r.admin_remarks].filter(Boolean).join(' / ')]),
      ],
    };
  }, [d, type, opId]);
}

const REPORTS = [
  { id: 'roll', label: '行動人手表 Nominal Roll', perOp: true },
  { id: 'meal', label: '膳食及泊車統計 Meal / Parking', perOp: true },
  { id: 'platoon', label: '分隊出勤統計 Platoon Turn-out', perOp: false },
  { id: 'hours', label: '個人行動時數 Service Hours', perOp: false },
  { id: 'absence', label: '缺席及退出紀錄 Absence / Withdrawal', perOp: false },
];

function hkToday(offsetDays = 0) {
  return new Date(Date.now() + 8 * 3600e3 + offsetDays * 86400e3).toISOString().slice(0, 10);
}

export default function Reports() {
  const [from, setFrom] = useState(hkToday().slice(0, 4) + '-01-01');
  const [to, setTo] = useState(hkToday(60));
  const [type, setType] = useState('roll');
  const [opId, setOpId] = useState('');
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    setD(null); setErr('');
    call<Data>('admin.reportData', { from, to }).then((x) => {
      setD(x);
      setOpId((cur) => (x.operations.some((o) => o.id === cur) ? cur : [...x.operations].sort((a, b) => b.date.localeCompare(a.date))[0]?.id || ''));
    }).catch((e) => setErr(e.message));
  }, [from, to]);
  const rep = useReport(d || { operations: [], registrations: [], members: [] }, type, opId);
  const def = REPORTS.find((r) => r.id === type)!;
  return (
    <div className="space-y-4">
      <div className="no-print card grid gap-3 p-4 sm:grid-cols-4">
        <label className="sm:col-span-2"><span className="label">報表 Report</span>
          <select className="input" value={type} onChange={(e) => setType(e.target.value)} data-testid="select-report-type">
            {REPORTS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
        </label>
        <label><span className="label">由 From</span><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} data-testid="input-report-from" /></label>
        <label><span className="label">至 To</span><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} data-testid="input-report-to" /></label>
        {def.perOp && (
          <label className="sm:col-span-4"><span className="label">行動 Operation</span>
            <select className="input" value={opId} onChange={(e) => setOpId(e.target.value)} data-testid="select-report-op">
              {(d?.operations || []).slice().sort((a, b) => b.date.localeCompare(a.date)).map((o) => <option key={o.id} value={o.id}>{o.date} · {o.title}</option>)}
            </select>
          </label>
        )}
      </div>
      <ErrorBox msg={err} />
      {!d ? (!err && <Spinner />) : !rep ? <Empty title="期內沒有行動" hint="請調整日期範圍" /> : (
        <div className="print-area card p-4">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-xs text-slate-500">民安隊九龍區域B中隊 CAS Kowloon Region B Company</p>
              <h2 className="text-base font-semibold text-navy-800">{rep.title}</h2>
              <p className="text-xs text-slate-500">{rep.sub}{rep.sub ? ' · ' : ''}{def.perOp ? '' : `${from} 至 ${to}`}</p>
            </div>
            <div className="no-print flex gap-2">
              <button className="btn-outline" onClick={() => window.print()} data-testid="button-print-report">列印 / PDF</button>
              <button className="btn-primary" onClick={() => exportXlsx(`${type}_${from}_${to}.xlsx`, [{ name: def.label.split(' ')[0], rows: rep.rows }])} data-testid="button-export-report">匯出 Excel</button>
            </div>
          </div>
          {rep.rows.length <= 1 ? <p className="py-6 text-center text-sm text-slate-500">沒有資料 No data</p> : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse" data-testid="table-report">
                <thead><tr>{rep.rows[0].map((h, i) => <th key={i} className="th">{h}</th>)}</tr></thead>
                <tbody>{rep.rows.slice(1).map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="td whitespace-nowrap">{c}</td>)}</tr>)}</tbody>
              </table>
            </div>
          )}
          {'note' in rep && rep.note && <p className="mt-2 text-xs text-slate-500">{rep.note}</p>}
        </div>
      )}
    </div>
  );
}
