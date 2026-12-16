export const moneyReceiptGroups = {
  cash: "Cash in Till",
  transfers: "Transfers Awaiting Verification",
  card: "Unsettled POS / Card",
  balances: "Outstanding Guest Balances",
} as const;

export type MoneyReceiptGroup = keyof typeof moneyReceiptGroups;

export function moneyReceiptGroup(value: unknown): MoneyReceiptGroup | undefined {
  return typeof value === "string" && Object.hasOwn(moneyReceiptGroups, value) ? value as MoneyReceiptGroup : undefined;
}
