import { NextResponse } from "next/server";
import { z } from "zod";
import { newAccountPassword } from "@/lib/account-password-policy";
import { completeAccountPasswordReset } from "@/lib/account-password";
import { passwordResponseHeaders as headers, readPasswordRequest } from "@/lib/password-request";

const schema = z.object({ token: z.string().min(32).max(256), password: newAccountPassword, confirmPassword: z.string() }).refine(v => v.password === v.confirmPassword, "Passwords do not match.");
export async function POST(request: Request) {
  try {
    const parsed = schema.safeParse(await readPasswordRequest(request));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check your details." }, { status: 400, headers });
    if (!await completeAccountPasswordReset(parsed.data.token, parsed.data.password)) return NextResponse.json({ error: "This reset link is invalid or expired." }, { status: 400, headers });
    return NextResponse.json({ message: "Password saved. Return to your portal and sign in with your new password." }, { headers });
  } catch { return NextResponse.json({ error: "This reset link is invalid or expired." }, { status: 400, headers }); }
}
