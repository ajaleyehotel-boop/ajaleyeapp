"use server";

export type ShiftState = { error?: string; success?: boolean };

const retiredMessage = "Shifts are no longer used. Enter the responsible staff member's Staff ID and four-digit PIN for each protected action.";

/** Retained only so an old cached client cannot create a legacy Shift record. */
export async function startStaffShift(): Promise<ShiftState> {
  return { error: retiredMessage };
}

/** Retained only so an old cached client cannot mutate historical Shift records. */
export async function closeStaffShift(): Promise<ShiftState> {
  return { error: retiredMessage };
}
