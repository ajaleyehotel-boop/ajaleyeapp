"use server";
import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { isAuthorizedOwnerEmail } from "@/lib/owner-access";
import { staffPinEmailIsConfigured } from "@/lib/staff-pin-email";
import { portalAuth, portalSessionCookie, type Portal } from "../../../auth";

export type LoginState = { error?: string };

async function startPortalSession(portal: Portal, formData: FormData, redirectTo: string) {
  const remember = formData.get("remember") === "on";
  await portalAuth[portal].signIn("credentials", {
    identifier: formData.get("identifier"), password: formData.get("password"),
    remember: String(remember), redirect: false, redirectTo,
  });
  if (!remember) {
    const jar = await cookies();
    const cookie = portalSessionCookie(portal);
    for (const { name, value } of jar.getAll()) {
      if (value && (name === cookie.name || name.startsWith(`${cookie.name}.`))) jar.set(name, value, cookie.options);
    }
  }
  redirect(redirectTo);
}
export async function login(_: LoginState, formData: FormData): Promise<LoginState> {
  try { await startPortalSession("owner", formData, "/owner/dashboard"); return {}; }
  catch (error) { if (error instanceof AuthError) return { error: "The sign-in details are incorrect or the account is temporarily locked." }; throw error; }
}
export async function googleLogin() { await portalAuth.owner.signIn("google", { redirectTo: "/owner/dashboard" }); }
export async function logout() { await portalAuth.owner.signOut({ redirectTo: "/owner/login" }); }

export async function managerLogin(_: LoginState, formData: FormData): Promise<LoginState> {
  try { await startPortalSession("manager", formData, "/manager/dashboard"); return {}; }
  catch (error) { if (error instanceof AuthError) return { error: "The manager sign-in details are incorrect or the account is temporarily locked." }; throw error; }
}
export async function managerLogout() { await portalAuth.manager.signOut({ redirectTo: "/manager/login" }); }

export async function staffLogin(_: LoginState, formData: FormData): Promise<LoginState> {
  try { await startPortalSession("staff", formData, "/staff/home"); return {}; }
  catch (error) { if (error instanceof AuthError) return { error: "The POS ID or password is incorrect, or this POS account is locked." }; throw error; }
}
export async function carWashLogin(_: LoginState, formData: FormData): Promise<LoginState> {
  try { await startPortalSession("staff", formData, "/car-wash"); return {}; }
  catch (error) { if (error instanceof AuthError) return { error: "The station username or PIN is incorrect, or the account is locked." }; throw error; }
}
export async function carWashLogout() { await portalAuth.staff.signOut({ redirectTo: "/car-wash/login" }); }

export async function staffLogout() { await portalAuth.staff.signOut({ redirectTo: "/staff/login" }); }

export async function kitchenLogin(_: LoginState, formData: FormData): Promise<LoginState> {
  try { await startPortalSession("kitchen", formData, "/kitchen/board"); return {}; }
  catch (error) { if (error instanceof AuthError) return { error: "The Kitchen Station ID or password is incorrect, or this station is locked." }; throw error; }
}
export async function kitchenLogout() { await portalAuth.kitchen.signOut({ redirectTo: "/kitchen/login" }); }

export async function endIdlePortalSession(portal: unknown) {
  const validPortal = z.enum(["owner", "manager", "staff", "kitchen", "car-wash"]).parse(portal);
  await portalAuth[validPortal === "car-wash" ? "staff" : validPortal].signOut({ redirect: false });
}

const signupSchema = z.object({ name: z.string().trim().min(2).max(120), email: z.string().trim().toLowerCase().email() });
export async function signup(_: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = signupSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check your details and try again." };
  const { name, email } = parsed.data;
  if (!isAuthorizedOwnerEmail(email)) return { error: "This email is not authorized for owner registration." };
  if (!staffPinEmailIsConfigured()) return { error: "Email verification is unavailable. Contact the hotel administrator to set up your owner account." };
  await prisma.user.createMany({
    data: { propertyId: "ajaleye-main", name, email, role: "OWNER", passwordChangeRequired: true, permissions: ["*"] },
    skipDuplicates: true,
  });
  redirect("/account-password?portal=owner&mode=recover");
}
