import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
const name="ajaleye_owner_session";
const secret=()=>{const v=process.env.AUTH_SECRET;if(!v||v.length<32) throw new Error("AUTH_SECRET must be at least 32 characters");return new TextEncoder().encode(v)};
export async function createSession(userId:string){const token=await new SignJWT({userId,role:"OWNER"}).setProtectedHeader({alg:"HS256"}).setIssuedAt().setExpirationTime("8h").sign(secret());(await cookies()).set(name,token,{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",path:"/",maxAge:60*60*8})}
export async function getSession(){try{const token=(await cookies()).get(name)?.value;if(!token)return null;const {payload}=await jwtVerify(token,secret());return payload as {userId:string;role:string}}catch{return null}}
export async function clearSession(){(await cookies()).delete(name)}
