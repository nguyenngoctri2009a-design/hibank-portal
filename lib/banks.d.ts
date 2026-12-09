export type Bank = { code: string; sourceCode: string; shortName: string; name: string; bin: string };
export const BANKS: Bank[];
export const BANK_CATALOG_SOURCE: { url: string; updatedAt: string; count: number };
export function findBank(value: unknown): Bank | undefined;
