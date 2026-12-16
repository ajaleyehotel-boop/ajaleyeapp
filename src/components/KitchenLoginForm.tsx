"use client";

import { useActionState, useState } from "react";
import { ArrowRight, ChefHat, Eye, EyeOff, LockKeyhole, ShieldCheck, UserRound } from "lucide-react";
import { kitchenLogin } from "@/app/actions/auth";
import { StaffBrand } from "@/components/StaffSidebar";
import { AccountPasswordLinks } from "@/components/AccountPasswordLinks";

export function KitchenLoginForm() {
  const [state, action, pending] = useActionState(kitchenLogin, {});
  const [showPassword, setShowPassword] = useState(false);
  return <div className="staff-login-form kitchen-login-form">
    <StaffBrand/>
    <div className="staff-login-heading"><h1>Kitchen Station</h1><p>Open the independent food-production board. This station cannot create sales or take payments.</p></div>
    <form action={action}>
      <label>Kitchen username<span className="staff-login-field"><UserRound/><input name="identifier" autoComplete="username" placeholder="Enter the kitchen username" required/></span></label>
      <label>Station Password<span className="staff-login-field"><LockKeyhole/><input name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" placeholder="Enter the station password" required/><button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(value => !value)}>{showPassword ? <EyeOff/> : <Eye/>}</button></span></label>
      <div className="staff-login-options"><label><input type="checkbox" name="remember" defaultChecked/> Keep me signed in on this device</label></div>
      {state.error && <p className="staff-login-error" role="alert">{state.error}</p>}
      <button className="staff-login-submit" disabled={pending}>{pending ? "Opening Kitchen…" : <>Open Kitchen Board <ArrowRight/></>}</button>
    </form>
    <AccountPasswordLinks portal="kitchen"/>
    <div className="staff-secure-divider"><span/><ShieldCheck/><span/></div>
    <div className="staff-login-notes">
      <article><span><ChefHat/></span><div><b>Production only</b><p>See food tickets and record what Kitchen actually prepared and issued. Prices, payments and room controls are excluded.</p></div></article>
      <article><span><LockKeyhole/></span><div><b>Employee accountability</b><p>The station remains signed in, but every saved Kitchen action requires the responsible employee’s Staff ID and four-digit PIN.</p></div></article>
    </div>
  </div>;
}
