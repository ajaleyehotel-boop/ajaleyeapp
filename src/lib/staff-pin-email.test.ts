import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ sendMail: vi.fn(), createTransport: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("nodemailer", () => ({ default: { createTransport: mocks.createTransport } }));

import { sendStaffPinEmail, staffPinEmailIsConfigured } from "@/lib/staff-pin-email";

describe("staff PIN email delivery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("EMAIL_DELIVERY_ENABLED", "true");
    vi.stubEnv("SMTP_USER", "ajaleye@example.test");
    vi.stubEnv("SMTP_APP_PASSWORD", "test-app-password");
    vi.stubEnv("APP_BASE_URL", "http://localhost:3001");
    vi.stubEnv("NODE_ENV", "test");
    mocks.createTransport.mockReturnValue({ sendMail: mocks.sendMail });
    mocks.sendMail.mockResolvedValue({ accepted: ["staff@example.test"] });
  });

  afterEach(() => vi.unstubAllEnvs());

  it("builds a one-time reset link without exposing the PIN and escapes the employee name", async () => {
    await sendStaffPinEmail({ to: "staff@example.test", name: "Ada <Admin>", token: "private-reset-token", mode: "reset" });
    expect(mocks.createTransport).toHaveBeenCalledWith(expect.objectContaining({ host: "smtp.gmail.com", port: 465, secure: true }));
    expect(mocks.sendMail).toHaveBeenCalledWith(expect.objectContaining({
      to: "staff@example.test",
      subject: "Reset your Ajaleye staff PIN",
      text: expect.stringContaining("http://localhost:3001/staff-pin-reset#token=private-reset-token"),
      html: expect.stringContaining("Ada &lt;Admin&gt;"),
    }));
    const renderedEmail = JSON.stringify(mocks.sendMail.mock.calls);
    expect(renderedEmail).not.toMatch(/(?:pin\s*(?:is|:)|temporary\s+pin)\s*\d{4}/i);
  });

  it("refuses disabled, incomplete, or insecure non-local delivery settings", () => {
    vi.stubEnv("EMAIL_DELIVERY_ENABLED", "false");
    expect(staffPinEmailIsConfigured()).toBe(false);
    vi.stubEnv("EMAIL_DELIVERY_ENABLED", "true");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_BASE_URL", "http://example.test");
    expect(staffPinEmailIsConfigured()).toBe(false);
  });
});
