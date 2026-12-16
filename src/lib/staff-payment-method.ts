export const staffPaymentMethods = ["CASH", "BANK_TRANSFER", "POS_CARD"] as const;
export type StaffPaymentMethod = typeof staffPaymentMethods[number];
export const staffPaymentLabels: Record<StaffPaymentMethod, string> = {
  CASH: "Cash",
  BANK_TRANSFER: "Bank Transfer",
  POS_CARD: "POS Card",
};
