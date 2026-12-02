import { describe,expect,it } from "vitest";
import { hotelRoomNumbers,hotelRoomTypeForNumber,hotelRoomTypes } from "./hotel-room-types";
describe("management room inventory",()=>{
 it("lists the supplied room types and quantities",()=>{expect(hotelRoomTypes).toEqual([{name:"Standard",count:8},{name:"Executive",count:10},{name:"Suite",count:1}]);expect(hotelRoomTypes.reduce((total,type)=>total+type.count,0)).toBe(19)});
 it("uses the approved room range and mix",()=>{expect(hotelRoomNumbers).toEqual(Array.from({length:19},(_,index)=>String(101+index)));expect(hotelRoomNumbers.filter(number=>hotelRoomTypeForNumber(number)==="Standard")).toHaveLength(8);expect(hotelRoomNumbers.filter(number=>hotelRoomTypeForNumber(number)==="Executive")).toHaveLength(10);expect(hotelRoomNumbers.filter(number=>hotelRoomTypeForNumber(number)==="Suite")).toEqual(["119"])});
});
