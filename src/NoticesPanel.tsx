import { useEffect, useState } from 'react';
import { call, fmtDT, localizeOpText, opTitle, type Operation, type Registration, type User } from './api';
import { loadOfficer, makeOvernight, makeParking, overnightRegs, parkingRegs } from './forms';
import { ErrorBox, Modal, Spinner } from './ui';
import { tr, translateText } from './i18n';

export interface NoticeItem {
  id: string;
  op_id: string;
  kind: 'recruit' | 'confirm' | 'reminder' | 'overnight' | 'parking' | string;
  title: string;
  body: string;
  payload?: unknown;
  generated_at: string;
  generated_by: string;
  updated_at: string;
}

const KIND_HINT: Record<string, string> = {
  recruit: '行動生成時自動產生',
  confirm: '中隊指揮官確認最終名單時自動產生',
  reminder: '集合時間前 48 小時自動產生',
  overnight: '確認最終名單時自動產生，其後調整會同步',
  parking: '確認最終名單時自動產生，其後調整會同步',
};

function withSignupLink(kind: string, body: string) {
  if (kind !== 'recruit' || typeof window === 'undefined') return body;
  if (body.includes('報名:')) return body;
  return body + '\n報名: ' + window.location.origin + window.location.pathname;
}

export function NoticesPanel({
  op,
  regs,
  user,
  onClose,
}: {
  op: Operation;
  regs: Registration[];
  user: User;
  onClose: () => void;
}) {
  const [items, setItems] = useState<NoticeItem[] | null>(null);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState('');
  const [busy, setBusy] = useState('');

  useEffect(() => {
    call<{ notices: NoticeItem[] }>('admin.listNotices', { op_id: op.id })
      .then((d) => setItems(d.notices || []))
      .catch((e) => setErr((e as Error).message));
  }, [op.id]);

  const copy = async (n: NoticeItem) => {
    const text = translateText(localizeOpText(op, withSignupLink(n.kind, n.body)));
    try {
      await navigator.clipboard?.writeText(text);
      setCopied(n.id);
      setTimeout(() => setCopied(''), 1800);
    } catch {
      setErr('未能複製，請手動選取文字');
    }
  };

  const officer = () => {
    const saved = loadOfficer();
    return { ...saved, name: saved.name || user.name, post: saved.post || user.title, cas_no: saved.cas_no || user.cas_no };
  };

  const download = async (kind: string) => {
    setErr('');
    setBusy(kind);
    try {
      const o = officer();
      if (kind === 'parking') {
        const list = parkingRegs(regs);
        if (!list.length) throw new Error('沒有已確認正選隊員申請泊車，未能生成申請表');
        await makeParking(op, list, o, `成員須駕車往返九龍區總部出席中隊行動「${op.title}」`);
      } else {
        const list = overnightRegs(regs);
        if (!list.length) throw new Error('沒有已確認正選隊員申請夜間逗留，未能生成申請表');
        await makeOvernight(op, list, o, `出席中隊行動「${op.title}」，結束時間較晚／翌晨須早起出勤，須在總部暫歇`);
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  return (
    <Modal title={tr`通知同報告 — ${opTitle(op)}`} onClose={onClose} wide>
      <div className="space-y-4 text-sm">
        <p className="text-xs text-slate-500">{tr("系統只準備內容，不會自動發送 WhatsApp 或電郵。請複製或轉發。")}</p>
        {op.status === 'cancelled' && (
          <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{tr("此行動已取消，不會再自動生成新的通知或報告。")}</p>
        )}
        <ErrorBox msg={err} />
        {!items && !err ? <Spinner /> : null}
        {items && items.length === 0 ? <p className="text-slate-500">{tr("暫時未有已生成的通知或報告。")}</p> : null}
        {(items || []).map((n) => {
          const text = translateText(localizeOpText(op, withSignupLink(n.kind, n.body)));
          const wa = 'https://wa.me/?text=' + encodeURIComponent(text);
          return (
            <section key={n.id} className="rounded-md border border-slate-200 p-3" data-testid={`notice-${n.kind}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-semibold text-navy-800">{translateText(n.title)}</h3>
                <span className="text-[11px] text-slate-500">
                  {translateText(KIND_HINT[n.kind] || '')}
                  {n.generated_at ? tr` · 生成 ${fmtDT(n.generated_at)}` : ''}
                  {n.updated_at && n.updated_at !== n.generated_at ? tr` · 更新 ${fmtDT(n.updated_at)}` : ''}
                </span>
              </div>
              <textarea className="input mt-2 font-mono text-xs" rows={8} readOnly value={text} data-testid={`notice-body-${n.kind}`} />
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className="btn-primary py-1.5 text-xs" onClick={() => copy(n)} data-testid={`button-copy-${n.kind}`}>
                  {copied === n.id ? tr('已複製 ✓') : tr('一鍵複製')}
                </button>
                <a className="btn-outline py-1.5 text-xs" href={wa} target="_blank" rel="noreferrer" data-testid={`link-wa-${n.kind}`}>{tr("轉發 WhatsApp")}</a>
                {(n.kind === 'parking' || n.kind === 'overnight') && op.status !== 'cancelled' && (
                  <button type="button" className="btn-outline py-1.5 text-xs" disabled={busy === n.kind} onClick={() => download(n.kind)} data-testid={`button-download-${n.kind}`}>
                    {busy === n.kind ? tr('生成中…') : tr('下載申請表 Word')}
                  </button>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </Modal>
  );
}
