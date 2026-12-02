import {beforeEach,describe,expect,it,vi} from "vitest";
vi.mock("server-only",()=>({}));
import {issueHandoverFollowUpProof,verifyHandoverFollowUpProof} from "./handover-followup-verification";
const binding={employeeId:"cashier-1",propertyId:"property-1",requestId:"request-1",handoverId:"handover-1",posAccountId:"pos-1",deviceId:"device-1",pinVersion:4};
describe("handover follow-up proof",()=>{beforeEach(()=>{process.env.AUTH_SECRET="test-secret-with-enough-entropy-for-hmac";vi.useRealTimers()});
 it("binds proof to cashier, request, handover, property, POS, device and PIN version",async()=>{const token=await issueHandoverFollowUpProof(binding);await expect(verifyHandoverFollowUpProof(token,binding)).resolves.toEqual(expect.any(String));for(const changed of [{employeeId:"other"},{requestId:"other"},{handoverId:"other"},{propertyId:"other"},{posAccountId:"other"},{deviceId:"other"},{pinVersion:5}])await expect(verifyHandoverFollowUpProof(token,{...binding,...changed})).rejects.toThrow("FRESH_CASHIER_VERIFICATION_REQUIRED")});
 it("rejects an expired proof",async()=>{vi.useFakeTimers();vi.setSystemTime(new Date("2026-11-03T10:00:00Z"));const token=await issueHandoverFollowUpProof(binding);vi.setSystemTime(new Date("2026-11-03T10:06:00Z"));await expect(verifyHandoverFollowUpProof(token,binding)).rejects.toThrow();vi.useRealTimers()});
});
