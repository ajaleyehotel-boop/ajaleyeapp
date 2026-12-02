import { NextResponse } from "next/server";
import { z } from "zod";
import { accountPortal, newAccountPassword } from "@/lib/account-password-policy";
import { changeAccountPassword } from "@/lib/account-password";
import { passwordResponseHeaders as headers, readPasswordRequest } from "@/lib/password-request";

const schema = z.object({ portal: accountPortal, identifier: z.string().trim().min(2).max(180), currentPassword: z.string().min(8).max(128), password: newAccountPassword, confirmPassword: z.string() }).refine(v => v.password === v.confirmPassword, "Passwords do not match.");
export async function POST(request: Request) {
  try {
    const parsed = schema.safeParse(await readPasswordRequest(request));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check your details." }, { status: 400, headers });
    if (!await changeAccountPassword(parsed.data)) return NextResponse.json({ error: "The details are incorrect, the account is locked, or the new password matches the current password." }, { status: 400, headers });
    return NextResponse.json({ message: "Your password is saved. Sign in with your new password." }, { headers });
  } catch { return NextResponse.json({ error: "Password could not be changed. Check your details and try again." }, { status: 400, headers }); }
}
