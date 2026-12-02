"use server";
import { AuthError } from "next-auth";
import { hash } from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { signIn, signOut } from "../../../auth";

export type LoginState = { error?: string };
export async function login(_: LoginState, formData: FormData): Promise<LoginState> {
  try { await signIn("credentials", { identifier: formData.get("identifier"), password: formData.get("password"), portal: "owner", redirectTo: "/owner/dashboard" }); return {}; }
  catch (error) { if (error instanceof AuthError) return { error: "The sign-in details are incorrect or the account is temporarily locked." }; throw error; }
}
export async function googleLogin() { await signIn("google", { redirectTo: "/owner/dashboard" }); }
export async function logout() { await signOut({ redirectTo: "/owner/login" }); }

export async function managerLogin(_: LoginState, formData: FormData): Promise<LoginState> {
  try { await signIn("credentials", { identifier: formData.get("identifier"), password: formData.get("password"), portal: "manager", redirectTo: "/manager/dashboard" }); return {}; }
  catch (error) { if (error instanceof AuthError) return { error: "The manager sign-in details are incorrect or the account is temporarily locked." }; throw error; }
}
export async function managerLogout() { await signOut({ redirectTo: "/manager/login" }); }

export async function staffLogin(_: LoginState, formData: FormData): Promise<LoginState> {
  try { await signIn("credentials", { identifier: formData.get("identifier"), password: formData.get("password"), portal: "staff", redirectTo: "/staff/home" }); return {}; }
  catch (error) { if (error instanceof AuthError) return { error: "The POS ID or password is incorrect, or this POS account is locked." }; throw error; }
}
export async function staffLogout() { await signOut({ redirectTo: "/staff/login" }); }

export async function kitchenLogin(_: LoginState, formData: FormData): Promise<LoginState> {
  try { await signIn("credentials", { identifier: formData.get("identifier"), password: formData.get("password"), portal: "kitchen", redirectTo: "/kitchen/board" }); return {}; }
  catch (error) { if (error instanceof AuthError) return { error: "The Kitchen Station ID or password is incorrect, or this station is locked." }; throw error; }
}
export async function kitchenLogout() { await signOut({ redirectTo: "/kitchen/login" }); }

const signupSchema = z.object({ name: z.string().trim().min(2), email: z.string().email(), password: z.string().min(12), confirmPassword: z.string() }).refine(v => v.password === v.confirmPassword, { message: "Passwords do not match", path: ["confirmPassword"] });
export async function signup(_: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = signupSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check your details and try again." };
  const { name, email, password } = parsed.data;
  if (await prisma.user.findUnique({ where: { email: email.toLowerCase() } })) return { error: "An account already exists for this email." };
  const property = await prisma.property.upsert({ where: { id: "ajaleye-demo" }, update: {}, create: { id: "ajaleye-demo", name: "Ajaleye Hotel & Suites", currency: "NGN" } });
  await prisma.user.create({ data: { propertyId: property.id, name, email: email.toLowerCase(), passwordHash: await hash(password, 12), role: "OWNER" } });
  await signIn("credentials", { identifier: email.toLowerCase(), password, redirectTo: "/owner/dashboard" });
  return {};
}
