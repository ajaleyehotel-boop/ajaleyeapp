import { describe,expect,it } from "vitest";
import { hotelRoomNumbers,hotelRoomTypeForNumber,hotelRoomTypes } from "./hotel-room-types";
describe("management room inventory",()=>{
 it("lists the supplied room types and quantities",()=>{expect(hotelRoomTypes).toEqual([{name:"Standard",count:7},{name:"Executive",count:11},{name:"Suite",count:2}]);expect(hotelRoomTypes.reduce((total,type)=>total+type.count,0)).toBe(20)});
 it("uses the approved room range and mix",()=>{
  expect(hotelRoomNumbers).toEqual([...Array.from({length:19},(_,index)=>String(101+index)), "Suite"]);
  expect(hotelRoomNumbers.filter(number=>hotelRoomTypeForNumber(number)==="Executive")).toEqual(["101","102","103","104","105","110","111","112","113","114","115"]);
  expect(hotelRoomNumbers.filter(number=>hotelRoomTypeForNumber(number)==="Standard")).toEqual(["106","107","108","109","116","117","118"]);
  expect(hotelRoomNumbers.filter(number=>hotelRoomTypeForNumber(number)==="Suite")).toEqual(["119","Suite"]);
 });
});
