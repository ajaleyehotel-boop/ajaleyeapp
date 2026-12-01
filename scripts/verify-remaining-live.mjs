import {PrismaClient} from '@prisma/client';
import {encode} from 'next-auth/jwt';
const db=new PrismaClient();
try{
 const counts=async()=>({orders:await db.order.count(),shifts:await db.shift.count(),payments:await db.payment.count(),laundry:await db.laundryOrder.count(),hall:await db.hallBooking.count()});
 const before=await counts();const user=await db.user.findUnique({where:{staffId:'RCP-01'}});if(!user?.active)throw Error('Reception POS test account is unavailable.');
 const cookie=await encode({token:{userId:user.id,sub:user.id,email:user.email,name:user.name},secret:process.env.AUTH_SECRET,salt:'authjs.session-token',maxAge:600});
 const reports=[];const errors=[];
 for(const section of ['laundry','hall','pos','debtors','clarifications','shift','profile','settings']){
  const response=await fetch(`http://127.0.0.1:3000/staff/${section}`,{headers:{cookie:`authjs.session-token=${cookie}`}});const html=await response.text();const ok=response.status===200&&html.includes('r7-content')&&!html.includes('<h2>Not assigned today</h2>');reports.push({section,status:response.status,unlocked:ok});if(!ok)errors.push(`${section}: ${response.status}`);
 }
 for(const endpoint of ['services','personal']){const response=await fetch(`http://127.0.0.1:3000/api/staff/${endpoint}`,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});if(response.status!==403)errors.push(`Anonymous ${endpoint} request was not rejected.`);}
 const after=await counts();if(JSON.stringify(before)!==JSON.stringify(after))errors.push('Operational counts changed during read-only checks.');console.log(JSON.stringify({reports,recordsUnchanged:JSON.stringify(before)===JSON.stringify(after),errors},null,2));if(errors.length)process.exitCode=1;
}finally{await db.$disconnect();}
