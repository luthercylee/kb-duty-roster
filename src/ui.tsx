import { useEffect, useState, type ReactNode } from 'react';
import * as XLSX from 'xlsx';
import { getLang, tr, translateText } from './i18n';
import { fmtOpRangeCompact, fmtRecruitStrength, leadingOfficers, opLocation, type Operation } from './api';

export function OpCardSummary({ op }: { op: Partial<Operation> }) {
  const range = fmtOpRangeCompact(op);
  const place = opLocation(op);
  const strength = fmtRecruitStrength(op);
  const kbMain = op.kb_is_main === 'N' ? '否（支援友隊）' : '是（KB 為行動主隊）';
  return (
    <div className="mt-1 space-y-0.5 text-sm text-slate-600" data-testid="op-card-summary">
      <p data-testid="op-card-when">
        <span>{range || '—'}</span>
        {place ? <span>{' '}{translateText(place)}</span> : null}
      </p>
      <p data-testid="op-card-officers">
        <span>{tr("帶隊長官")}{' '}{translateText(leadingOfficers(op))}</span>
        <span>{' '}{tr("招募實力")}{' '}{strength ? strength + ' ' + tr('人') : tr('不限')}</span>
      </p>
      <p data-testid="op-card-main">
        <span>{tr("KB 中隊作為主隊")}{'：'}{tr(kbMain)}</span>
        <span>{' '}{tr("作為主隊的 KB 分隊")}{'：'}{op.home_team || 'KB1'}</span>
      </p>
    </div>
  );
}

export function Badge({ cls, children }: { cls: string; children: ReactNode }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset ${cls}`}>{typeof children === 'string' ? translateText(children) : children}</span>;
}

export function Spinner({ label = '載入中 Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 py-10 text-sm text-slate-500" role="status">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-navy-600" />
      {translateText(label)}
    </div>
  );
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="card px-6 py-10 text-center">
      <p className="text-sm font-medium text-slate-700">{translateText(title)}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{translateText(hint)}</p>}
    </div>
  );
}

export function ErrorBox({ msg }: { msg: string }) {
  if (!msg) return null;
  return <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{translateText(msg)}</div>;
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4" onClick={onClose}>
      <div
        className={`max-h-[92vh] w-full overflow-y-auto rounded-t-xl bg-white shadow-xl sm:rounded-xl ${wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog" aria-modal="true" aria-label={translateText(title)}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
          <h2 className="text-base font-semibold text-navy-800">{translateText(title)}</h2>
          <button className="btn-ghost px-2 py-1" onClick={onClose} aria-label={tr("關閉 Close")} data-testid="button-close-modal">✕</button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

export function Info({ label, value }: { label: string; value?: string }) {
  if (!value) return null;
  return (
    <div className={getLang() === 'en' ? 'grid grid-cols-1 gap-0.5 py-1 text-sm sm:grid-cols-[10.5rem_1fr] sm:gap-2' : 'grid grid-cols-[5.5rem_1fr] gap-2 py-1 text-sm'}>
      <dt className="text-slate-500">{translateText(label)}</dt>
      <dd className="whitespace-pre-wrap text-slate-800">{translateText(value)}</dd>
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { id: T; label: string }[] }) {
  return (
    <div className="no-print flex gap-1 overflow-x-auto border-b border-slate-200" role="tablist">
      {items.map((it) => (
        <button
          key={it.id} role="tab" aria-selected={value === it.id} data-testid={`tab-${it.id}`}
          onClick={() => onChange(it.id)}
          className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition ${value === it.id ? 'border-ember-600 text-navy-800' : 'border-transparent text-slate-500 hover:text-navy-700'}`}
        >
          {translateText(it.label)}
        </button>
      ))}
    </div>
  );
}

export function exportXlsx(filename: string, sheets: { name: string; rows: (string | number)[][] }[]) {
  const wb = XLSX.utils.book_new();
  sheets.forEach((s) => {
    const ws = XLSX.utils.aoa_to_sheet(s.rows);
    ws['!cols'] = (s.rows[0] || []).map((_, i) => ({ wch: Math.min(40, Math.max(8, ...s.rows.map((r) => String(r[i] ?? '').length * 1.6))) }));
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
  });
  XLSX.writeFile(wb, filename);
}

/** 刪除確認：必須輸入 Delete 才可刪除 Type-to-confirm delete dialog */
export function ConfirmDelete({ title, detail, onConfirm, onClose }: { title: string; detail: ReactNode; onConfirm: (confirm: string) => Promise<void>; onClose: () => void }) {
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = text === 'Delete';
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ok) return;
    setBusy(true); setErr('');
    try { await onConfirm(text); } catch (x) { setErr((x as Error).message); setBusy(false); }
  };
  return (
    <Modal title={title} onClose={() => !busy && onClose()}>
      <form onSubmit={go} className="space-y-3">
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
          <p className="font-semibold">{tr("警告 Warning：刪除後不能復原 This cannot be undone.")}</p>
          <div className="mt-1 text-red-700">{detail}</div>
        </div>
        <label className="block">
          <span className="label">{tr("請輸入")}{' '}<b className="font-mono text-red-700">Delete</b> {tr("以確認刪除")}</span>
          <input className="input font-mono" value={text} onChange={(e) => setText(e.target.value)} autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder="Delete" data-testid="input-confirm-delete" />
        </label>
        <ErrorBox msg={err} />
        <div className="flex gap-2">
          <button type="button" className="btn-outline flex-1" onClick={onClose} disabled={busy} data-testid="button-cancel-delete">{tr("取消 Cancel")}</button>
          <button className="flex-1 rounded-md bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40" disabled={!ok || busy} data-testid="button-confirm-delete">{busy ? tr('刪除中…') : tr('確認刪除 Delete')}</button>
        </div>
      </form>
    </Modal>
  );
}

const HOURS_24 = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES_60 = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

/** 24 小時制時間輸入（HH:mm），不受瀏覽器地區設定影響，不會顯示 AM/PM。 */
export function Time24({ value, onChange, required, testId, label }: {
  value?: string; onChange: (v: string) => void; required?: boolean; testId?: string; label?: string;
}) {
  const v = (value || '').slice(0, 5);
  const ok = /^\d{2}:\d{2}$/.test(v);
  const h = ok ? v.slice(0, 2) : '';
  const m = ok ? v.slice(3, 5) : '';
  const set = (nh: string, nm: string) => {
    if (!nh && !nm) onChange('');
    else onChange((nh || '00') + ':' + (nm || '00'));
  };
  const name = label ? translateText(label) : undefined;
  return (
    <div className="flex items-center gap-1" data-testid={testId}>
      <select className="input" value={h} required={required} aria-label={(name ? name + ' ' : '') + translateText('時（24 小時制）')} onChange={(e) => set(e.target.value, m)}>
        <option value="">--</option>
        {HOURS_24.map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
      <span className="text-slate-500">:</span>
      <select className="input" value={m} required={required} aria-label={(name ? name + ' ' : '') + translateText('分')} onChange={(e) => set(h, e.target.value)}>
        <option value="">--</option>
        {MINUTES_60.map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
    </div>
  );
}
