"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { managerLogin } from "@/app/actions/auth";
import { AccountPasswordLinks } from "@/components/AccountPasswordLinks";
import { Eye, EyeOff, LockKeyhole, ShieldCheck, UserRound } from "lucide-react";

export function ManagerLoginForm(){
  const[state,action,pending]=useActionState(managerLogin,{});const[show,setShow]=useState(false);
  return <div className="login-panel reference-panel">
    <div className="help">Need help? <span>?</span></div>
    <div className="login-heading reference-heading"><h1>Manager Portal</h1><p>Sign in to oversee hotel operations</p></div>
    <form action={action}>
      <label>Staff ID or Email<div className="field"><UserRound/><input name="identifier" autoComplete="username" placeholder="Enter your staff ID or email" required/></div></label>
      <label>Password<div className="field"><LockKeyhole/><input name="password" type={show?"text":"password"} autoComplete="current-password" placeholder="Enter your password" required/><button type="button" aria-label="Show password" onClick={()=>setShow(!show)}>{show?<EyeOff/>:<Eye/>}</button></div></label>
      {state.error&&<p className="form-error" role="alert">{state.error}</p>}
      <div className="login-options"><label><input type="checkbox" name="remember" defaultChecked/> Keep me signed in</label></div>
      <button className="gold-button sign-in" disabled={pending}>{pending?"Signing in…":"Sign In  →"}</button>
    </form>
    <AccountPasswordLinks portal="manager"/>
    <p className="signup-link">Owner access? <Link href="/owner/login">Go to owner sign in</Link></p>
    <div className="secure"><ShieldCheck/><span><b>Restricted Management Access</b><small>Financial totals and profitability remain owner-only.</small></span></div>
  </div>;
}
