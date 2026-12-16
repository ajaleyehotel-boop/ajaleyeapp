import { expect, it } from "vitest";
import { hallIsBooked } from "./hall-availability";

it("blocks all Lagos dates touched by a booking, including the morning after an overnight event", () => {
  const blocks = [{ startsAt: "2026-12-13T17:47:00Z", endsAt: "2026-12-14T03:47:00Z" }];
  const spans = (date: string) => hallIsBooked(new Date(date+"T10:00:00+01:00"), new Date(date+"T11:00:00+01:00"), blocks);
  expect(spans("2026-12-12")).toBe(false);
  expect(spans("2026-12-13")).toBe(true);
  expect(spans("2026-12-14")).toBe(true);
  expect(spans("2026-12-15")).toBe(false);
  expect(hallIsBooked(new Date("2026-12-14T10:00:00+01:00"), new Date("2026-12-14T11:00:00+01:00"), [{
    startsAt: blocks[0].startsAt, endsAt: "2026-12-13T23:00:00Z",
  }])).toBe(false);
});
