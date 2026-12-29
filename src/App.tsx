import { useEffect, useState } from 'react';
import { call, DEMO, setToken, type User } from './api';
import MemberHome from './Member';
import AdminHome from './Admin';
import { ErrorBox } from './ui';
import { PinForm } from './PinForm';
import { getLang, LanguageSwitcher, tr } from './i18n';

const KEY = 'kb-roster-session';
const store = {
  get: () => { try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { return null; } },
  set: (v: unknown) => { try { if (v) sessionStorage.setItem(KEY, JSON.stringify(v)); else sessionStorage.removeItem(KEY); } catch { /* blocked */ } },
};

function Login({ onLogin }: { onLogin: (token: string, user: User) => void }) {
  const [mode, setMode] = useState<'member' | 'admin'>('member');
  const [cas, setCas] = useState('');
  const [secret, setSecret] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const switchMode = (m: 'member' | 'admin') => { setMode(m); setCas(''); setSecret(''); setErr(''); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      const r = mode === 'member'
        ? await call<{ token: string; user: User }>('login', { login_id: cas, password: secret })
        : await call<{ token: string; user: User }>('adminLogin', { login_id: cas, password: secret });
      onLogin(r.token, r.user);
    } catch (x) { setErr((x as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <div className="mx-auto mt-6 max-w-sm sm:mt-14">
      <div className="mb-3 flex justify-end"><LanguageSwitcher /></div>
      <div className="card overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
          <h1 className="text-base font-semibold text-navy-800" data-testid="login-page-title">
            {mode === 'member' ? tr('報名登入') : tr('管理登入')}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            {mode === 'member'
              ? tr('隊員身分報更（長官亦可用此頁自行報名）')
              : tr('PC、SSL、DC、OC 管理功能')}
          </p>
        </div>
        <form onSubmit={submit} className="space-y-4 p-5">
          <label className="block">
            <span className="label">{tr("隊員編號 CAS No.")}</span>
            <input
              className="input text-base"
              inputMode="numeric"
              autoComplete="username"
              value={cas}
              onChange={(e) => setCas(e.target.value.replace(/\D/g, ''))}
              placeholder={tr("例：90102")}
              data-testid="input-cas-no"
            />
          </label>
          <label className="block">
            <span className="label">{tr("密碼 Password（首次用隊員編號，之後用 6 位秘碼）")}</span>
            <input
              className="input text-base"
              type="password"
              autoComplete="current-password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder={tr("例：首次用本人隊員編號，之後用 6 位秘碼")}
              data-testid={mode === 'member' ? 'input-pin' : 'input-admin-password'}
            />
          </label>
          <ErrorBox msg={err} />
          <button className="btn-primary w-full py-2.5" disabled={busy || !cas || !secret} data-testid="button-login">
            {busy ? tr('登入中…') : tr('登入 Login')}
          </button>
          <p className="text-center text-sm text-slate-600">
            {mode === 'member' ? (
              <>{tr("需要管理功能？")}{' '}
                <button type="button" className="font-medium text-navy-700 underline" onClick={() => switchMode('admin')} data-testid="link-to-admin-login">
                  {tr("前往管理登入")}</button>
              </>
            ) : (
              <>{tr("要報名／報更？")}{' '}
                <button type="button" className="font-medium text-navy-700 underline" onClick={() => switchMode('member')} data-testid="link-to-member-login">
                  {tr("前往報名登入")}</button>
              </>
            )}
          </p>
          {DEMO && (
            <div className="rounded-md bg-ember-50 p-3 text-xs leading-relaxed text-ember-700">
              <b>{tr("示範模式 Demo")}</b>{tr("（虛構資料）")}<br />
              {tr("報名：編號")}{' '}<code>90102</code>{tr("，首次密碼")}{' '}<code>90102</code>{tr("（登入後設 6 位秘碼）")}<br />
              {tr("管理：編號")}{' '}<code>90000</code>{tr("，首次密碼")}{' '}<code>90000</code>
            </div>
          )}
        </form>
      </div>
      <p className="mt-4 text-center text-xs text-slate-500">{tr("此系統只供民安隊九龍區域B中隊行動報更之用。")}{getLang() !== 'en' && <><br />For internal operational use only.</>}</p>
    </div>
  );
}

export default function App() {
  const [sess, setSess] = useState<{ token: string; user: User } | null>(() => {
    const s = store.get();
    if (s?.token) setToken(s.token);
    return s;
  });
  useEffect(() => {
    if (!sess) return;
    call('me').catch(() => { setToken(''); store.set(null); setSess(null); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const login = (token: string, user: User) => { setToken(token); const s = { token, user }; store.set(s); setSess(s); };
  const logout = () => { call('logout').catch(() => {}); setToken(''); store.set(null); setSess(null); };
  return (
    <div className="min-h-screen">
      <header className="no-print bg-navy-800 text-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3">
          <div className="flex min-w-0 items-center gap-3 sm:flex-1">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-ember-600 text-sm font-bold" aria-hidden>KB</div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold sm:text-base">{tr("九龍B中隊 行動報更系統")}</p>
              <p className="text-[11px] leading-snug text-navy-200">CAS Kowloon Region B Company · Operational Duty Roster{sess?.user.admin ? tr(' · 管理') : ''}</p>
            </div>
          </div>
          {sess && (
            <div className="flex items-center justify-between gap-3 sm:ml-auto sm:justify-end">
              <button className="btn order-1 px-2.5 py-1.5 text-navy-100 hover:bg-navy-700 sm:order-2" onClick={logout} data-testid="button-logout">{tr("登出")}</button>
              <div className="order-2 sm:order-1"><LanguageSwitcher tone="dark" /></div>
            </div>
          )}
        </div>
        {DEMO && <div className="bg-ember-600 px-4 py-1.5 text-center text-sm font-semibold text-white">{tr("示範模式：資料只存於此瀏覽器頁面，重新整理後會重設")}</div>}
      </header>
      <main className="mx-auto max-w-6xl px-4 py-5">
        {!sess ? <Login onLogin={login} /> : sess.user.must_set_pin ? (
          <div className="mx-auto mt-6 max-w-sm sm:mt-14"><div className="card p-5">
            <h2 className="text-base font-semibold text-navy-800">{tr("首次登入：設定 6 位秘碼")}</h2>
            <p className="mt-1 text-sm text-slate-600">{sess.user.rank} {sess.user.name}（{sess.user.title}{tr("）你好。請設定剛好 6 位數字秘碼。設定後，下次登入要用秘碼，隊員編號不能再作首次密碼。")}</p>
            <div className="mt-4"><PinForm first onDone={() => login(sess.token, { ...sess.user, must_set_pin: false })} /></div>
          </div></div>
        ) : sess.user.admin ? <AdminHome user={sess.user} /> : <MemberHome user={sess.user} />}
      </main>
    </div>
  );
}
