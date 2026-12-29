import { Children, cloneElement, createContext, isValidElement, useContext, useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { EN, HANS, HANS_CHARS, HANT } from './i18nDict';

export type Lang = 'zh-Hant' | 'zh-Hans' | 'en';
const KEY = 'kb-roster-lang';

function readLang(): Lang {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'zh-Hans' || v === 'en' || v === 'zh-Hant') return v;
  } catch { /* storage blocked */ }
  return 'zh-Hant';
}

let current: Lang = readLang();
export const getLang = () => current;

const HAN = /\p{Script=Han}/u;
const WEEK_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEK_ZH = ['日', '一', '二', '三', '四', '五', '六'];

type Pat = { re: RegExp; hant?: string; hans?: string; en: string };
// 動態訊息（含數字、名稱）的樣式翻譯。{n} 代表原文擷取的第 n 組。
const PATTERNS: Pat[] = [
  { re: /^各分隊正選總和（(\d+)）必須等於招募實力（(\d+)）$/, en: 'The total Main quota of all platoons ({1}) must equal the Recruit Strength ({2})' },
  { re: /^已重設 (\S+) 的秘碼，該人員下次可用本人隊員編號作為首次密碼登入並重新設定 6 位秘碼。$/, hant: '已重設 {1} 的秘碼，該人員下次可使用本人隊員編號作為首次密碼登入並重新設定 6 位數字秘碼。', hans: '已重设 {1} 的秘码，该人员下次可使用本人队员编号作为首次密码登入并重新设定 6 位数字秘码。', en: 'The PIN of {1} has been reset. This person may next log in with their CAS No. as both ID and first-login password and set a new 6-digit PIN.' },
  { re: /^已重設 (\d+) 人的秘碼（下次用本人隊員編號作為首次密碼登入）。(.*)$/, hant: '已重設 {1} 人的秘碼（下次使用本人隊員編號作為首次密碼登入）。{2}', hans: '已重设 {1} 人的秘码（下次使用本人队员编号作为首次密码登入）。{2}', en: 'PINs reset for {1} person(s) (next login with the CAS No. as both ID and first-login password). {2}' },
  { re: /^找不到：(.+)$/, en: 'Not found: {1}' },
  { re: /^已匯入：新增 (\d+) 人，更新 (\d+) 人(.*)$/, en: 'Imported: {1} added, {2} updated{3}' },
  { re: /^，(\d+) 位舊職位持有人已清空職位$/, en: ', {1} previous post holder(s) had their post cleared' },
  { re: /^未知操作 Unknown action: (.*)$/, hant: '未知操作：{1}', hans: '未知操作：{1}', en: 'Unknown action: {1}' },
  { re: /^找不到工作表 Missing sheet: (.*?)（請先執行 setup）$/, hant: '找不到工作表：{1}（請先執行 setup）', hans: '找不到工作表：{1}（请先执行 setup）', en: 'Missing sheet: {1} (please run setup first)' },
  { re: /^秘碼太簡單：(.*)$/, en: 'The PIN is too simple: {1}' },
  { re: /^後備不足：已確認正選隊員 (\d+) 人，少於招募實力 (\d+) 人（仍欠 (\d+) 人），請請求友隊支援。$/, en: 'Insufficient reserves: {1} confirmed Main member(s), fewer than the Recruit Strength of {2} (short by {3}). Please request support from other units.' },
  { re: /^你在「(.+)」的報名已由長官（(.+)）於 (.+) 代取消報名。$/, en: 'Your registration for “{1}” was cancelled on your behalf by an officer ({2}) at {3}.' },
  { re: /^你在「(.+)」的名單已由長官（(.+)）於 (.+) 代退出。$/, en: 'You were withdrawn from the roster of “{1}” by an officer ({2}) at {3}.' },
  { re: /^由長官加入 Added by (.*)$/, hant: '由長官加入：{1}', hans: '由长官加入：{1}', en: 'Added by officer {1}' },
  { re: /^距停泊日期只有 (\d+) 個工作天（須最少 3 個工作天前遞交；緊急行動除外）$/, en: 'Only {1} working day(s) remain before the parking date (submit at least 3 working days in advance; emergency operations excepted)' },
  { re: /^另備：(.+)$/, en: 'Also bring: {1}' },
  { re: /^其他裝備：(.+)$/, en: 'Other equipment: {1}' },
  { re: /^司機：(.+)$/, en: 'Driver: {1}' },
  { re: /^電話：(.+)$/, en: 'Phone: {1}' },
  { re: /^司機 (.+)$/, en: 'Driver {1}' },
  { re: /^其他：(.+)$/, en: 'Other: {1}' },
  { re: /^可申請：(.*?)(（.*）)?$/, en: 'Available on application: {1}{2}' },
  { re: /^（(.+) 至翌日 (.+)）$/, en: '({1} to {2} next day)' },
  { re: /^(.+) 至 (.+)$/, en: '{1} to {2}' },
  // 通知及報告內容
  { re: /^日期: (.*)$/, en: 'Date: {1}' },
  { re: /^地點: (.*)$/, en: 'Location: {1}' },
  { re: /^性質: (.*)$/, en: 'Type: {1}' },
  { re: /^時間: (.*)$/, en: 'Time: {1}' },
  { re: /^集合: (.*)$/, en: 'Muster: {1}' },
  { re: /^制服: (.*)$/, en: 'Uniform: {1}' },
  { re: /^膳食: (.*)$/, en: 'Meals: {1}' },
  { re: /^住宿: 可申請夜間逗留 @ (.*)$/, en: 'Accommodation: Overnight stay available on application @ {1}' },
  { re: /^交通: (.*)$/, en: 'Transport: {1}' },
  { re: /^實力: (.*)$/, en: 'Strength: {1}' },
  { re: /^招募 (.+) 人$/, en: 'Recruiting {1}' },
  { re: /^(KB\d): 正選 (\d+)( \/ 後備 (\d+))?$/, en: '{1}: Main {2}{3}' },
  { re: /^ \/ 後備 (\d+)$/, en: ' / Reserve {1}' },
  { re: /^\*報名截止: (.*)\*$/, en: '*Registration deadline: {1}*' },
  { re: /^報名: (.*)$/, en: 'Registration: {1}' },
  { re: /^\*提示\*: 請準時 (\S*) @ (.*) 集合。$/, en: '*Reminder*: Please muster on time at {1} @ {2}.' },
  { re: /^行動：(.*)$/, en: 'Operation: {1}' },
  { re: /^日期：(.*)$/, en: 'Date: {1}' },
  { re: /^安排：可申請(.*)$/, en: 'Arrangement: Available on application{1}' },
  { re: /^申請人數：(\d+)$/, en: 'Number of applicants: {1}' },
  { re: /^(\d+)\. (.*)$/, en: '{1}. {2}' },
];

function dictFor(lang: Lang) {
  return lang === 'en' ? EN : lang === 'zh-Hans' ? HANS : HANT;
}

function fill(tpl: string, groups: string[], lang: Lang) {
  return tpl.replace(/\{(\d+)\}/g, (_, n) => translateValue(groups[Number(n) - 1] ?? '', lang));
}

function translateValue(v: string, lang: Lang): string {
  if (!v || !HAN.test(v)) return lang === 'en' ? weekdayEn(v) : v;
  return translateLine(v, lang);
}

export function toSimplified(s: string) {
  return toHans(s);
}

function toHans(s: string) {
  return s.replace(/\p{Script=Han}/gu, (ch) => HANS_CHARS[ch] ?? ch);
}

function weekdayEn(s: string) {
  return s.replace(/（([日一二三四五六])）/g, (_, w) => ' (' + WEEK_EN[WEEK_ZH.indexOf(w)] + ')')
    .replace(/ \(([日一二三四五六])\)/g, (_, w) => ' (' + WEEK_EN[WEEK_ZH.indexOf(w)] + ')');
}

function translateLine(line: string, lang: Lang): string {
  const dict = dictFor(lang);
  if (Object.prototype.hasOwnProperty.call(dict, line)) return dict[line];
  const trimmed = line.trim();
  if (trimmed !== line && Object.prototype.hasOwnProperty.call(dict, trimmed)) return line.replace(trimmed, dict[trimmed]);
  for (const p of PATTERNS) {
    const m = p.re.exec(line);
    if (!m) continue;
    const groups = m.slice(1).map((g) => g ?? '');
    if (lang === 'en') return fill(p.en, groups, lang);
    const tpl = lang === 'zh-Hans' ? p.hans : p.hant;
    if (tpl) return fill(tpl, groups, lang);
    // 沒有另寫中文樣式：保留原文，但翻譯擷取部分（例如選項名稱）
    let out = line;
    for (const g of groups) {
      if (g && /[\p{Script=Han}]/u.test(g)) {
        const tg = translateLine(g, lang);
        if (tg !== g) out = out.replace(g, tg);
      }
    }
    return out;
  }
  // 以「、」「，」「 / 」「：」連接的已知詞彙
  if (lang !== 'zh-Hant') {
    for (const sep of ['、', '，', ' / ', '：', ': ', '（', '）']) {
      if (!line.includes(sep)) continue;
      const parts = line.split(sep);
      const mapped = parts.map((x) => (x && HAN.test(x) ? translateLine(x, lang) : x));
      if (mapped.some((x, i) => x !== parts[i])) {
        const joiner = lang === 'en' && (sep === '、' || sep === '，') ? ', ' : sep;
        return mapped.join(joiner);
      }
    }
  }
  for (const sep of ['、', '，', ' / ', '：', ': ']) {
    if (line.includes(sep)) {
      const parts = line.split(sep);
      if (parts.length > 1 && parts.every((x) => !x || Object.prototype.hasOwnProperty.call(dict, x.trim()) || !/[\p{Script=Han}]/u.test(x))) {
        const joiner = lang === 'en' ? (sep === '、' || sep === '，' ? ', ' : sep) : sep;
        return parts.map((x) => (Object.prototype.hasOwnProperty.call(dict, x.trim()) ? dict[x.trim()] : x)).join(joiner);
      }
    }
  }
  // 雙語儲存值「中文 English」
  const bi = /^(.+?) ([A-Za-z][\w ./&'()-]*)$/.exec(line);
  if (bi && HAN.test(bi[1]) && /[a-z]/.test(bi[2])) {
    if (lang === 'en') return bi[2];
    if (lang === 'zh-Hans') return dictFor('zh-Hans')[bi[1]] ?? bi[1];
    return dict[bi[1]] ?? bi[1];
  }
  if (lang === 'en') return weekdayEn(line);
  return line;
}

/** 翻譯顯示文字（多行逐行處理）。未能對應時保留原文正式繁體。 */
export function translateText(input: unknown, lang: Lang = current): string {
  if (input === null || input === undefined) return '';
  const s = String(input);
  if (!s) return s;
  if (lang === 'zh-Hant' && !HAN.test(s) && !Object.prototype.hasOwnProperty.call(HANT, s)) return s;
  const out = s.includes('\n') ? s.split('\n').map((l) => translateLine(l, lang)).join('\n') : translateLine(s, lang);
  return lang === 'zh-Hans' ? toHans(out) : out;
}

type TrArg = string | TemplateStringsArray;
export function tr(arg: TrArg, ...values: unknown[]): string {
  const lang = current;
  if (typeof arg === 'string') return translateText(arg, lang);
  const key = arg.reduce((acc, s, i) => acc + s + (i < values.length ? '{' + i + '}' : ''), '');
  const dict = dictFor(lang);
  const tpl = Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : null;
  const rendered = values.map((v) => (typeof v === 'string' ? translateText(v, lang) : v === null || v === undefined ? '' : String(v)));
  if (tpl !== null) return tpl.replace(/\{(\d+)\}/g, (_, n) => rendered[Number(n)] ?? '');
  const original = arg.reduce((acc, s, i) => acc + s + (i < rendered.length ? rendered[i] : ''), '');
  return translateText(original, lang);
}

const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({ lang: current, setLang: () => {} });

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(current);
  const setLang = (l: Lang) => {
    current = l;
    try { localStorage.setItem(KEY, l); } catch { /* storage blocked */ }
    setLangState(l);
  };
  useEffect(() => {
    document.documentElement.lang = lang === 'en' ? 'en' : lang === 'zh-Hans' ? 'zh-Hans' : 'zh-Hant-HK';
    document.title = translateText('九龍B中隊 行動報更系統', lang);
  }, [lang]);
  // children 由上層建立，語言改變時上層不會重新渲染；複製子元素並帶入語言，確保整個畫面即時更新
  const rendered = Children.map(children, (c) => (isValidElement(c) ? cloneElement(c as ReactElement<{ lang?: Lang }>, { lang }) : c));
  return <Ctx.Provider value={{ lang, setLang }}>{rendered}</Ctx.Provider>;
}

const LANGS: { id: Lang; label: string }[] = [
  { id: 'zh-Hant', label: '繁體中文' },
  { id: 'zh-Hans', label: '简体中文' },
  { id: 'en', label: 'English' },
];

export function LanguageSwitcher({ tone = 'light' }: { tone?: 'light' | 'dark' }) {
  const { lang, setLang } = useContext(Ctx);
  const dark = tone === 'dark';
  return (
    <div
      role="group"
      aria-label={translateText('語言', lang)}
      data-testid="language-switcher"
      className={`inline-flex shrink-0 overflow-hidden rounded-md border text-xs ${dark ? 'border-navy-600' : 'border-slate-300'}`}
    >
      {LANGS.map((l) => (
        <button
          key={l.id}
          type="button"
          lang={l.id === 'en' ? 'en' : l.id}
          aria-pressed={lang === l.id}
          onClick={() => setLang(l.id)}
          data-testid={`lang-${l.id}`}
          className={`min-h-9 px-2.5 py-2 font-medium transition ${
            lang === l.id
              ? dark ? 'bg-white text-navy-800' : 'bg-navy-800 text-white'
              : dark ? 'text-navy-100 hover:bg-navy-700' : 'bg-white text-slate-600 hover:bg-slate-100'
          }`}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
}
