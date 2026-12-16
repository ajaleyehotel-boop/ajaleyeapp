import type { Metadata } from "next";
import { KitchenShell } from "@/components/KitchenShell";
import { StaffPinResetPage } from "@/components/StaffPinResetPage";
import { requireKitchenContext } from "@/lib/kitchen-access";

export const metadata: Metadata = { title: "Reset Staff PIN" };

export default async function KitchenPinResetPage() {
  const context = await requireKitchenContext();
  return <KitchenShell context={context} title="Reset Staff PIN" description="Help a Kitchen employee reset their verification PIN.">
    <StaffPinResetPage showLockCard={false}/>
  </KitchenShell>;
}
