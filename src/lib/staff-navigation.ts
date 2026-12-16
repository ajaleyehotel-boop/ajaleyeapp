export const staffNavigation = [
  {id:"home",label:"Home",href:"/staff/home",icon:"home"},
  {id:"new",label:"New Order",href:"/staff/orders/new",icon:"plus"},
  {id:"orders",label:"Orders",href:"/staff/orders",icon:"orders"},
  {id:"kitchen",label:"Kitchen Board",href:"/staff/kitchen",icon:"kitchen"},
  {id:"indoor-bar",label:"Bar Services",href:"/staff/indoor-bar",icon:"food"},
  {id:"reception",label:"Reception / Rooms",href:"/staff/reception",icon:"bell"},
  {id:"laundry",label:"Laundry",href:"/staff/laundry",icon:"orders"},
  {id:"pos",label:"Payments",href:"/staff/pos",icon:"card"},
  {id:"debtors",label:"Debtors",href:"/staff/debtors",icon:"user"},
  {id:"clarifications",label:"Clarifications",href:"/staff/clarifications",icon:"message"},
  {id:"daily-activity",label:"Daily Activity & Cash",href:"/staff/daily-activity",icon:"card"},
  {id:"profile",label:"Profile",href:"/staff/profile",icon:"user"},
  {id:"pin-reset",label:"Reset Staff PIN",href:"/staff/pin-reset",icon:"key"},
  {id:"settings",label:"Settings",href:"/staff/settings",icon:"shield"},
] as const;
export type StaffSection=typeof staffNavigation[number]["id"] | "lounge" | "car-wash";
