import { describe, expect, it } from "vitest";
import { accountCanUsePortal } from "./account-password-policy";
import { isAuthorizedOwnerEmail } from "./owner-access";

describe("owner access", () => {
  it("matches only the two approved addresses, ignoring case and surrounding whitespace", () => {
    expect(isAuthorizedOwnerEmail(" EMINI_AKIN@yahoo.com ")).toBe(true);
    expect(isAuthorizedOwnerEmail("ajaleyehotel@gmail.com")).toBe(true);
    expect(isAuthorizedOwnerEmail("ajeleyehotel@gmail.com")).toBe(false);
    expect(isAuthorizedOwnerEmail("ajaleyehotel+owner@gmail.com")).toBe(false);
  });

  it("blocks unapproved owner accounts at both owner and manager sign-in", () => {
    const owner = { role: "OWNER", email: "other@example.com", staffId: null, permissions: ["*"] };
    expect(accountCanUsePortal(owner, "owner")).toBe(false);
    expect(accountCanUsePortal(owner, "manager")).toBe(false);
    expect(accountCanUsePortal({ ...owner, email: "emini_akin@yahoo.com" }, "owner")).toBe(true);
    expect(accountCanUsePortal({ ...owner, role: "MANAGER" }, "manager")).toBe(true);
  });
});
