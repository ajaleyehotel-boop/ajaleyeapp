import { Activity, Bell, ChefHat, CirclePlus, ClipboardCheck, ClipboardList, Clock3, CreditCard, Home, Landmark, Martini, MessageCircle, Settings, UserRound, UsersRound, WashingMachine } from "lucide-react";
import type { StaffSection } from "@/lib/staff-navigation";
const icons = { home: Home, new: CirclePlus, orders: ClipboardList, kitchen: ChefHat, "indoor-bar": Martini, lounge: Martini, reception: Bell, laundry: WashingMachine, hall: UsersRound, pos: CreditCard, debtors: UserRound, clarifications: MessageCircle, shift: Clock3, profile: UserRound, settings: Settings };
export function StaffNavigationIcon({ section }: { section: StaffSection }) { const Icon = icons[section]; return <Icon className={`r7-section-icon r7-section-${section}`} strokeWidth={1.8} aria-hidden="true" />; }
