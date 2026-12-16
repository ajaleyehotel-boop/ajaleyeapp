"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { ArrowRight, Eye, EyeOff, Info, LockKeyhole, ShieldCheck, Smartphone, UserRound } from "lucide-react";
import { carWashLogin, staffLogin } from "@/app/actions/auth";
import { StaffBrand } from "@/components/StaffSidebar";
import { AccountPasswordLinks } from "@/components/AccountPasswordLinks";

export function StaffLoginForm({ carWash = false }: { carWash?: boolean }) {
  const [state, action, pending] = useActionState(carWash ? carWashLogin : staffLogin, {});
  const [showPassword, setShowPassword] = useState(false);

  return <div className="staff-login-form">
    <StaffBrand/>
    <div className="staff-login-heading">
      <h1>{carWash ? "Car Wash Sign In" : "Service Station Sign In"}</h1>
      <p>{carWash ? "Sign in with the Car Wash station account." : "Sign in with this service station’s account. Staff verify separately for every sale or booking."}</p>
    </div>

    <form action={action}>
      <label>Station username
        <span className="staff-login-field"><UserRound/><input name="identifier" autoComplete="username" placeholder="Enter the station username" required /></span>
      </label>
      <label>Station PIN
        <span className="staff-login-field"><LockKeyhole/><input name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" placeholder="Enter your password" required /><button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(value => !value)}>{showPassword ? <EyeOff/> : <Eye/>}</button></span>
      </label>
      {state.error && <p className="staff-login-error" role="alert">{state.error}</p>}
      <div className="staff-login-options"><label><input type="checkbox" name="remember" defaultChecked /> <span>Keep me signed in on this device</span></label><Info aria-label="Sessions are monitored"/></div>
      <button className="staff-login-submit" disabled={pending}>{pending ? "Signing in…" : <>Sign In <ArrowRight/></>}</button>
    </form>

    {!carWash && <AccountPasswordLinks portal="staff"/>}
    {carWash && <a className="staff-forgot" href="/car-wash/offline.html">Open offline register</a>}
    {!carWash && <Link className="staff-forgot" href="/kitchen/login">Open the separate Kitchen Station →</Link>}
    <div className="staff-secure-divider"><span/><ShieldCheck/><span/></div>
    <div className="staff-login-notes">
      <article><span><LockKeyhole/></span><div><b>Managed Station Account</b><p>Station accounts are set up by management, not individual servers.<br/>All staff actions are attributed and logged.</p></div></article>
      {!carWash && <article><span><Smartphone/></span><div><b>Individual Staff Verification</b><p>Every order, reservation and booking action requires the staff member’s own ID and four-digit PIN. Employees are never kept signed in.</p></div></article>}
    </div>
  </div>;
}
