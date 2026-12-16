import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ configs: new Map<string, unknown>(), find: vi.fn(), unique: vi.fn(), verify: vi.fn(), audit: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next-auth", () => ({ default: (config: { pages: { signIn: string } }) => { mocks.configs.set(config.pages.signIn, config); return {}; } }));
vi.mock("next-auth/providers/credentials", () => ({ default: (options: object) => ({ id: "credentials", ...options }) }));
vi.mock("next-auth/providers/google", () => ({ default: () => ({ id: "google" }) }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findFirst: mocks.find, findUnique: mocks.unique }, auditLog: { create: mocks.audit } } }));
vi.mock("@/lib/account-password-attempt", () => ({ verifyAccountPasswordAttempt: mocks.verify }));
import "../../auth";
type Config = { providers: { authorize?: (raw: object) => Promise<unknown> }[]; callbacks: { jwt: (input: { token: Record<string, unknown>; user?: { id: string; passwordVersion?: number }; account?: { provider: string } }) => Promise<Record<string, unknown>>; session: (input: { session: { user: { id?: string } }; token: Record<string, unknown> }) => { user: { id?: string } }; signIn: (input: { account: { provider: string }; profile: { email: string; email_verified: boolean } }) => Promise<boolean> } };
const config = (portal = "owner") => mocks.configs.get(`/${portal}/login`) as Config;
const owner = { id: "owner", role: "OWNER", active: true, permissions: [], staffId: null, email: "ajaleyehotel@gmail.com", passwordChangeRequired: false, passwordVersion: 2 };
describe("password setup gates and session invalidation", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.find.mockResolvedValue(owner); mocks.unique.mockResolvedValue(owner); mocks.verify.mockResolvedValue({ status: "VALID" }); });
  it("never signs in with an initial password before replacement", async () => {
    mocks.find.mockResolvedValue({ ...owner, passwordChangeRequired: true });
    expect(await config().providers.find(p => p.authorize)!.authorize!({ identifier: owner.email, password: "TemporaryPassword!9", portal: "owner" })).toBeNull();
    expect(mocks.verify).not.toHaveBeenCalled();
  });
  it("Google cannot bypass initial password setup", async () => {
    mocks.unique.mockResolvedValue({ ...owner, passwordChangeRequired: true });
    expect(await config().callbacks.signIn({ account: { provider: "google" }, profile: { email: owner.email, email_verified: true } })).toBe(false);
  });
  it("invalidates old sessions after a password version change", async () => {
    const token = await config().callbacks.jwt({ token: { userId: "owner", passwordVersion: 1, email: owner.email, sub: "owner" } });
    expect(config().callbacks.session({ session: { user: {} }, token }).user.id).toBe("");
    const again = await config().callbacks.jwt({ token });
    expect(again.userId).toBeUndefined();
  });
  it("rejects inactive and setup-pending sessions even at the same version", async () => {
    for (const change of [{ active: false }, { passwordChangeRequired: true }]) {
      mocks.unique.mockResolvedValue({ ...owner, ...change });
      expect((await config().callbacks.jwt({ token: { userId: "owner", passwordVersion: 2 } })).userId).toBeUndefined();
    }
  });
  it("issues a new session at the current account version", async () => {
    const token = await config().callbacks.jwt({ token: {}, user: { id: "owner", passwordVersion: 2 }, account: { provider: "credentials" } });
    expect(token).toEqual(expect.objectContaining({ userId: "owner", passwordVersion: 2 }));
  });
  it("allows an approved owner to submit a short password", async () => {
    await expect(config().providers.find(p => p.authorize)!.authorize!({ identifier: owner.email, password: "Aa1!", portal: "owner" })).resolves.toMatchObject({ id: owner.id });
    expect(mocks.verify).toHaveBeenCalledWith(owner.id, "Aa1!", 1);
  });
  it("accepts the chosen POS username and PIN without treating it as an employee or kitchen login", async () => {
    const station = { ...owner, id: "station", email: "pos-login.reception.desk@station.ajaleye.invalid", role: "STAFF", staffId: "RCP-01", permissions: ["pos.login"] };
    mocks.unique.mockResolvedValue(station);
    const authorize = config("staff").providers.find(p => p.authorize)!.authorize!;
    await expect(authorize({ identifier: "Reception.Desk", password: "0572", portal: "staff" })).resolves.toMatchObject({ id: station.id });
    expect(mocks.verify).toHaveBeenCalledWith(station.id, "0572", 1);
    await expect(config("kitchen").providers.find(p => p.authorize)!.authorize!({ identifier: "Reception.Desk", password: "0572" })).resolves.toBeNull();
    await expect(authorize({ identifier: "RCP-01", password: "0572", portal: "staff" })).resolves.toBeNull();
  });
  it("denies access during a database failure and recovers the same session", async () => {
    mocks.unique.mockRejectedValueOnce(new Error("Unavailable")).mockRejectedValueOnce(new Error("Unavailable"));
    const token = await config().callbacks.jwt({ token: { userId: "owner", passwordVersion: 2 } });
    expect(token.userId).toBe("owner");
    expect(config().callbacks.session({ session: { user: {} }, token }).user.id).toBe("");
    const recovered = await config().callbacks.jwt({ token });
    expect(config().callbacks.session({ session: { user: {} }, token: recovered }).user.id).toBe("owner");
  });
  it("does not upgrade a stale password attempt into a newly reset session", async () => {
    const token = await config().callbacks.jwt({ token: {}, user: { id: "owner", passwordVersion: 1 }, account: { provider: "credentials" } });
    expect(token.userId).toBeUndefined();
  });
});
