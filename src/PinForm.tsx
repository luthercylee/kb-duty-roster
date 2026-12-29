import { useState } from 'react';
import { call } from './api';
import { ErrorBox } from './ui';
import { tr } from './i18n';

/** 設定／更改個人 6 位秘碼 Set or change personal PIN */
export function PinForm({ first, onDone }: { first?: boolean; onDone: () => void }) {
  const [oldPin, setOld] = useState('');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 6);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    if (!/^\d{6}$/.test(pin)) return setErr('秘碼須為剛好 6 位數字');
    if (pin !== pin2) return setErr('兩次輸入的秘碼不相同');
    setBusy(true);
    try { await call('setPin', { pin, old_pin: oldPin }); onDone(); }
    catch (x) { setErr((x as Error).message); }
    finally { setBusy(false); }
  };
  const inp = (v: string, set: (x: string) => void, id: string, ac = 'new-password') => (
    <input className="input text-base tracking-[0.3em]" type="password" inputMode="numeric" maxLength={6} autoComplete={ac} value={v} onChange={(e) => set(digits(e.target.value))} data-testid={id} />
  );
  return (
    <form onSubmit={submit} className="space-y-3">
      {!first && <label className="block"><span className="label">{tr("現有秘碼 Current PIN")}</span>{inp(oldPin, setOld, 'input-old-pin', 'current-password')}</label>}
      <label className="block"><span className="label">{tr("新秘碼（剛好 6 位數字）")}</span>{inp(pin, setPin, 'input-new-pin')}</label>
      <label className="block"><span className="label">{tr("再次輸入 Confirm")}</span>{inp(pin2, setPin2, 'input-new-pin2')}</label>
      <p className="text-xs text-slate-500">{tr("不可用全部相同、連續數字，或隊員編號的任何部分。忘記秘碼請聯絡中隊指揮官重設。")}</p>
      <ErrorBox msg={err} />
      <button className="btn-primary w-full py-2.5" disabled={busy || !pin || !pin2 || (!first && !oldPin)} data-testid="button-set-pin">{busy ? tr('儲存中…') : tr('設定秘碼 Save')}</button>
    </form>
  );
}
