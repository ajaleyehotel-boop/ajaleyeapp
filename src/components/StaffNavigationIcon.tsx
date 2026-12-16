import { CarFront, Bell, ChefHat, CirclePlus, ClipboardList, CreditCard, Home, KeyRound, Martini, MessageCircle, Settings, UserRound, UsersRound, WashingMachine } from "lucide-react";
import type { StaffSection } from "@/lib/staff-navigation";
const icons = { home: Home, new: CirclePlus, orders: ClipboardList, kitchen: ChefHat, "indoor-bar": Martini, lounge: Martini, reception: Bell, laundry: WashingMachine, "car-wash": CarFront, hall: UsersRound, pos: CreditCard, debtors: UserRound, clarifications: MessageCircle, profile: UserRound, "pin-reset": KeyRound, settings: Settings };
export function StaffNavigationIcon({ section }: { section: StaffSection }) { const Icon = icons[section]; return <Icon className={`r7-section-icon r7-section-${section}`} strokeWidth={1.8} aria-hidden="true" />; }
