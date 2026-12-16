export function loadGas(code: string, store: Record<string, string[][]>): {
  setup: () => string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  call: (payload: Record<string, unknown>) => { ok: boolean; data?: any; error?: string };
};
