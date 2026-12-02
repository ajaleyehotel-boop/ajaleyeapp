export const staffNavigation = [
  {id:"home",label:"Home",href:"/staff/home",icon:"home"},
  {id:"new",label:"New Order",href:"/staff/orders/new",icon:"plus"},
  {id:"orders",label:"Orders",href:"/staff/orders",icon:"orders"},
  {id:"kitchen",label:"Kitchen Board",href:"/staff/kitchen",icon:"kitchen"},
  {id:"indoor-bar",label:"Indoor Bar Service",href:"/staff/indoor-bar",icon:"food"},
  {id:"lounge",label:"Lounge Service",href:"/staff/lounge",icon:"food"},
  {id:"reception",label:"Reception / Rooms",href:"/staff/reception",icon:"bell"},
  {id:"laundry",label:"Laundry",href:"/staff/laundry",icon:"orders"},
  {id:"hall",label:"Hall Services",href:"/staff/hall",icon:"bank"},
  {id:"pos",label:"POS & Payments",href:"/staff/pos",icon:"card"},
  {id:"debtors",label:"Debtors",href:"/staff/debtors",icon:"user"},
  {id:"clarifications",label:"Clarifications",href:"/staff/clarifications",icon:"message"},
  {id:"shift",label:"My Shift",href:"/staff/shift",icon:"clock"},
  {id:"profile",label:"Profile",href:"/staff/profile",icon:"user"},
  {id:"pin-reset",label:"Reset Staff PIN",href:"/staff/pin-reset",icon:"key"},
  {id:"settings",label:"Settings",href:"/staff/settings",icon:"shield"},
] as const;
export type StaffSection=typeof staffNavigation[number]["id"];
