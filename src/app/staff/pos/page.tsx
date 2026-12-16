import { StaffRemainingRoute } from "@/components/StaffRemainingRoute";
export default async function Page({searchParams}:{searchParams:Promise<{order?:string}>}){
 const {order}=await searchParams;
 return <StaffRemainingRoute section="pos" orderId={typeof order==="string"&&order.length<=100?order:undefined}/>;
}
