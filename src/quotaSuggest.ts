/** 各隊正選／後備建議名額（OF-12、OF-13、OF-24） */

export const QUOTA_TEAMS = ['KB1', 'KB2', 'KB3', 'KB4'] as const;
export type QuotaTeam = (typeof QUOTA_TEAMS)[number];

export type QuotaSuggestion = {
  mains: Record<QuotaTeam, number>;
  reserves: Record<QuotaTeam, number>;
  reserveOrder: string;
  q_kb0_main: number;
};

/** 50% 向上取 */
export const ceilHalf = (n: number) => Math.ceil(n * 0.5);
/** 10% 向下取（最終名單後備用，開表時只作參考） */
export const floorTenth = (n: number) => Math.floor(n * 0.1);

/** 解析招募實力：支援「1+20」或純數字（隊員數） */
export function parseRecruitStrength(raw: string): { officers: number; members: number } {
  const s = String(raw || '').trim();
  const m = /^(\d+)\s*\+\s*(\d+)$/.exec(s);
  if (m) return { officers: Number(m[1]), members: Number(m[2]) };
  const n = Math.floor(Number(s));
  if (Number.isFinite(n) && n >= 0 && s !== '') return { officers: 0, members: n };
  return { officers: 0, members: 0 };
}

function teamIndex(t: string) {
  const i = (QUOTA_TEAMS as readonly string[]).indexOf(t);
  return i < 0 ? 0 : i;
}

/** 由 startIdx 起，將 rem 個名額逐個加 1（順時針 KB1→…→KB4） */
function sprinkle(base: Record<QuotaTeam, number>, teams: readonly QuotaTeam[], startIdx: number, rem: number) {
  const out = { ...base };
  for (let i = 0; i < rem; i++) {
    const t = teams[(startIdx + i) % teams.length];
    out[t] += 1;
  }
  return out;
}

function emptyMains(): Record<QuotaTeam, number> {
  return { KB1: 0, KB2: 0, KB3: 0, KB4: 0 };
}

/**
 * @param members 招募隊員數（報名正選上限）
 * @param homeTeam 主隊選項 KB1–KB4
 * @param kbIsMain KB 是否行動主隊
 */
export function suggestQuotas(
  members: number,
  homeTeam: QuotaTeam,
  kbIsMain: boolean,
): QuotaSuggestion {
  const n = Math.max(0, Math.floor(members) || 0);
  const home = (QUOTA_TEAMS as readonly string[]).includes(homeTeam) ? homeTeam : 'KB1';
  const hi = teamIndex(home);

  let mains = emptyMains();
  let reserves = emptyMains();
  let reserveOrder: string;

  if (kbIsMain) {
    const homeMain = ceilHalf(n);
    mains[home as QuotaTeam] = homeMain;
    const rest = Math.max(0, n - homeMain);
    const orderedOthers: QuotaTeam[] = [];
    for (let i = 1; i <= 3; i++) orderedOthers.push(QUOTA_TEAMS[(hi + i) % 4]);
    const base = Math.floor(rest / 3);
    const rem = rest % 3;
    orderedOthers.forEach((t) => { mains[t] = base; });
    mains = sprinkle(mains, orderedOthers, 0, rem);
    reserves[home as QuotaTeam] = 0;
    orderedOthers.forEach((t) => {
      reserves[t] = mains[t] > 0 ? Math.max(1, ceilHalf(mains[t])) : 0;
    });
    reserveOrder = [...orderedOthers, home].join('>');
  } else {
    const base = Math.floor(n / 4);
    const rem = n % 4;
    QUOTA_TEAMS.forEach((t) => { mains[t] = base; });
    mains = sprinkle(mains, QUOTA_TEAMS, hi, rem);
    QUOTA_TEAMS.forEach((t) => {
      reserves[t] = mains[t] > 0 ? ceilHalf(mains[t]) : 0;
    });
    const order: QuotaTeam[] = [];
    for (let i = 0; i < 4; i++) order.push(QUOTA_TEAMS[(hi + i) % 4]);
    reserveOrder = order.join('>');
  }

  return { mains, reserves, reserveOrder, q_kb0_main: 0 };
}

/** 正選總和（KB0 名額唔係 0 先計入） */
export function mainQuotaTotal(
  quotas: Partial<Record<string, string | number>>,
  kb0Main: string | number | undefined,
): number {
  let total = 0;
  for (const t of QUOTA_TEAMS) {
    const key = 'q_' + t.toLowerCase() + '_main';
    total += Math.floor(Number(quotas[key] || 0));
  }
  const kb0 = Math.floor(Number(kb0Main || 0));
  if (kb0) total += kb0;
  return total;
}

export const PARKING_HQ_HINT =
  '泊車須經直屬長官審核及總部批准，未獲批准前不可駛入或停泊。須持有有效車輛牌照及第三者保險；總部不設通宵泊車。電話只用作是次泊車申請（個人資料（私隱）條例 PDPO）。';

export const OVERNIGHT_HQ_HINT =
  '夜間逗留須符合總部規定，並經批准後方可使用指定休息地方。請提醒隊員攜帶所需個人物品，遵守總部秩序及離開時間。';
