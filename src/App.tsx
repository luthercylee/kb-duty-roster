import { useEffect, useState } from 'react';
import { call, DEMO, setToken, type User } from './api';
import MemberHome from './Member';
import AdminHome from './Admin';
import { ErrorBox } from './ui';
import { PinForm } from './PinForm';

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
      <div className="card overflow-hidden">
        <div className="grid grid-cols-2 border-b border-slate-200 text-sm font-medium">
          {(['member', 'admin'] as const).map((m) => (
            <button key={m} type="button" onClick={() => { setMode(m); setCas(''); setSecret(''); setErr(''); }}
              className={`py-3 ${mode === m ? 'bg-white text-navy-800 shadow-[inset_0_-2px_0_#c95c10]' : 'bg-slate-50 text-slate-500'}`} data-testid={`tab-login-${m}`}>
              {m === 'member' ? '隊員報更 Member' : '後台 Admin'}
            </button>
          ))}
        </div>
        <form onSubmit={submit} className="space-y-4 p-5">
          <label className="block"><span className="label">{mode === 'member' ? '職位 Title（登入 ID）' : 'CAS No. 隊員編號'}</span>
            {mode === 'member'
              ? <input className="input text-base uppercase" autoCapitalize="characters" autoComplete="username" value={cas} onChange={(e) => setCas(e.target.value.toUpperCase().replace(/\s/g, ''))} placeholder="例：PC-1、SL-11、M01-21" data-testid="input-cas-no" />
              : <input className="input text-base" inputMode="numeric" autoComplete="username" value={cas} onChange={(e) => setCas(e.target.value.replace(/\D/g, ''))} placeholder="例：58205" data-testid="input-cas-no" />}
          </label>
          <label className="block"><span className="label">{mode === 'member' ? '密碼 Password（首次登入用 CAS No.，之後用自設 PIN）' : '後台密碼 Admin Password'}</span>
            {mode === 'member' ? (
              <input className="input text-base" type="password" inputMode="numeric" maxLength={8} autoComplete="current-password" value={secret} onChange={(e) => setSecret(e.target.value.replace(/\D/g, ''))} placeholder="CAS No. 或 PIN" data-testid="input-pin" />
            ) : (
              <input className="input text-base" type="password" autoComplete="current-password" value={secret} onChange={(e) => setSecret(e.target.value)} data-testid="input-admin-password" />
            )}
          </label>
          <ErrorBox msg={err} />
          <button className="btn-primary w-full py-2.5" disabled={busy || !cas || !secret} data-testid="button-login">{busy ? '登入中…' : '登入 Login'}</button>
          {DEMO && (
            <div className="rounded-md bg-ember-50 p-3 text-xs leading-relaxed text-ember-700">
              <b>示範模式 Demo</b>（虛構資料）<br />
              隊員：Title <code>DSL1-11</code>，首次密碼 <code>90102</code>（登入後自設 PIN）<br />
              後台：CAS No. <code>90000</code>，密碼 <code>demo-admin</code>
            </div>
          )}
        </form>
      </div>
      <p className="mt-4 text-center text-xs text-slate-500">此系統只供民安隊九龍區域B中隊行動報更之用。<br />For internal operational use only.</p>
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
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-ember-600 text-sm font-bold" aria-hidden>KB</div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold sm:text-base">九龍B中隊 行動報更系統</p>
            <p className="truncate text-[11px] text-navy-200">CAS Kowloon Region B Company · Operational Duty Roster{sess?.user.admin ? ' · 後台 Admin' : ''}</p>
          </div>
          {sess && <button className="btn px-2.5 py-1.5 text-navy-100 hover:bg-navy-700" onClick={logout} data-testid="button-logout">登出</button>}
        </div>
        {DEMO && <div className="bg-ember-600 px-4 py-1 text-center text-xs">示範模式：資料只存於此瀏覽器頁面，重新整理後會重設</div>}
      </header>
      <main className="mx-auto max-w-6xl px-4 py-5">
        {!sess ? <Login onLogin={login} /> : sess.user.must_set_pin ? (
          <div className="mx-auto mt-6 max-w-sm sm:mt-14"><div className="card p-5">
            <h2 className="text-base font-semibold text-navy-800">首次登入：設定個人 PIN</h2>
            <p className="mt-1 text-sm text-slate-600">{sess.user.rank} {sess.user.name}（{sess.user.title}）你好。為保障個人資料，請設定 4–6 位數字 PIN。設定後，下次登入要用 PIN，CAS No. 不能再作密碼。</p>
            <div className="mt-4"><PinForm first onDone={() => login(sess.token, { ...sess.user, must_set_pin: false })} /></div>
          </div></div>
        ) : sess.user.admin ? <AdminHome user={sess.user} /> : <MemberHome user={sess.user} />}
      </main>
    </div>
  );
}
