import { describe,expect,it } from "vitest";
import { reservationDateFilter } from "./reservation-dates";

const now = new Date("2026-12-06T23:15:00Z"); // Monday in Lagos

describe("reservation check-in periods",()=>{
 it.each([
  ["today","2026-12-06T23:00:00.000Z","2026-12-07T23:00:00.000Z"],
  ["yesterday","2026-12-05T23:00:00.000Z","2026-12-06T23:00:00.000Z"],
  ["week","2026-12-06T23:00:00.000Z","2026-12-13T23:00:00.000Z"],
  ["month","2026-11-30T23:00:00.000Z","2026-12-31T23:00:00.000Z"],
 ])("resolves %s using Lagos civil dates",(period,start,end)=>{
  expect(reservationDateFilter({period},now).checkInAt).toEqual({gte:new Date(start),lt:new Date(end)});
 });

 it("selects exactly one calendar day, including a future booking date",()=>{
  expect(reservationDateFilter({period:"today",date:"2027-01-01"},now)).toEqual({
   period:"date",date:"2027-01-01",
   checkInAt:{gte:new Date("2026-12-31T23:00:00Z"),lt:new Date("2027-01-01T23:00:00Z")},
  });
 });

 it("rejects invalid calendar dates and preserves the valid preset",()=>{
  expect(reservationDateFilter({period:"today",date:"2026-02-30"},now).period).toBe("today");
  expect(reservationDateFilter({period:"invalid"},now).checkInAt).toBeUndefined();
 });
});

it("covers a custom arrival range and a full calendar year", () => {
  expect(reservationDateFilter({period:"custom",from:"2026-12-03",to:"2026-12-07"},now).checkInAt).toEqual({
    gte:new Date("2026-12-02T23:00:00Z"),lt:new Date("2026-12-07T23:00:00Z"),
  });
  expect(reservationDateFilter({period:"specific-year",year:"2027"},now).checkInAt).toEqual({
    gte:new Date("2026-12-31T23:00:00Z"),lt:new Date("2027-12-31T23:00:00Z"),
  });
  expect(reservationDateFilter({period:"year"},now).checkInAt?.lt).toEqual(new Date("2026-12-31T23:00:00Z"));
});
