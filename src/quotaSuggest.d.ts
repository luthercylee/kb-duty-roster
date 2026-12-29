export declare const QUOTA_TEAMS: readonly ['KB1', 'KB2', 'KB3', 'KB4'];
export type QuotaTeam = (typeof QUOTA_TEAMS)[number];
export type QuotaSuggestion = {
  mains: Record<QuotaTeam, number>;
  reserves: Record<QuotaTeam, number>;
  reserveOrder: string;
  q_kb0_main: number;
};
export declare function ceilHalf(n: number): number;
export declare function floorTenth(n: number): number;
export declare function parseRecruitStrength(raw: string): { officers: number; members: number };
export declare function suggestQuotas(members: number, homeTeam: QuotaTeam, kbIsMain: boolean): QuotaSuggestion;
export declare function mainQuotaTotal(quotas: Partial<Record<string, string | number>>, kb0Main: string | number | undefined): number;
export declare const PARKING_HQ_HINT: string;
export declare const OVERNIGHT_HQ_HINT: string;
