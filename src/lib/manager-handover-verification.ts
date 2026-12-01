import "server-only";
import { jwtVerify,SignJWT } from "jose";
import type { AuthorizedAccount } from "@/lib/authorization";

const key=()=>new TextEncoder().encode(process.env.AUTH_SECRET);
const purpose="CASH_HANDOVER_CONFIRM";

export async function issueManagerHandoverProof(account:AuthorizedAccount,handoverId:string,deviceId:string){
 return new SignJWT({purpose,managerId:account.id,propertyId:account.propertyId,handoverId,deviceId})
  .setProtectedHeader({alg:"HS256"}).setIssuedAt().setExpirationTime("5m").setJti(crypto.randomUUID()).sign(key());
}

export async function verifyManagerHandoverProof(token:string,account:AuthorizedAccount,handoverId:string,deviceId:string){
 const {payload}=await jwtVerify(token,key(),{algorithms:["HS256"]});
 if(payload.purpose!==purpose||payload.managerId!==account.id||payload.propertyId!==account.propertyId||payload.handoverId!==handoverId||payload.deviceId!==deviceId||typeof payload.jti!=="string")throw Error("FRESH_MANAGER_VERIFICATION_REQUIRED");
 return payload.jti;
}
