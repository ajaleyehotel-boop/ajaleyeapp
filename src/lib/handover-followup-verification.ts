import "server-only";
import {jwtVerify,SignJWT} from "jose";

const key=()=>new TextEncoder().encode(process.env.AUTH_SECRET);
const purpose="HANDOVER_FOLLOWUP";

export async function issueHandoverFollowUpProof(input:{employeeId:string;propertyId:string;requestId:string;handoverId:string;posAccountId:string;deviceId:string;pinVersion:number}){
 return new SignJWT({purpose,...input}).setProtectedHeader({alg:"HS256"}).setIssuedAt().setExpirationTime("5m").setJti(crypto.randomUUID()).sign(key());
}

export async function verifyHandoverFollowUpProof(token:string,input:{employeeId:string;propertyId:string;requestId:string;handoverId:string;posAccountId:string;deviceId:string;pinVersion:number}){
 const {payload}=await jwtVerify(token,key(),{algorithms:["HS256"]});
 if(payload.purpose!==purpose||payload.employeeId!==input.employeeId||payload.propertyId!==input.propertyId||payload.requestId!==input.requestId||payload.handoverId!==input.handoverId||payload.posAccountId!==input.posAccountId||payload.deviceId!==input.deviceId||payload.pinVersion!==input.pinVersion||typeof payload.jti!=="string")throw Error("FRESH_CASHIER_VERIFICATION_REQUIRED");
 return payload.jti;
}
