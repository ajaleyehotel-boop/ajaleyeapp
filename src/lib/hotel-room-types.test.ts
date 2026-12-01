import { describe,expect,it } from "vitest";
import { hotelRoomTypes } from "./hotel-room-types";
describe("management room inventory",()=>{
 it("lists the supplied room types and quantities",()=>{expect(hotelRoomTypes).toEqual([{name:"Standard",count:8},{name:"Executive",count:10},{name:"Suite",count:1}]);expect(hotelRoomTypes.reduce((total,type)=>total+type.count,0)).toBe(19)});
 it("does not invent room numbers or prices",()=>{for(const type of hotelRoomTypes){expect(type).not.toHaveProperty("number");expect(type).not.toHaveProperty("rateMinor")}});
});
