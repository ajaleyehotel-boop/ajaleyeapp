import {PrismaClient} from '@prisma/client';
import {hash} from 'bcryptjs';
import {encode} from 'next-auth/jwt';
const db=new PrismaClient();
try{
 const user=await db.user.findUnique({where:{staffId:'ST-BUILD-001'},include:{outlets:{include:{outlet:true}},shifts:{where:{endedAt:null},select:{id:true,duty:true,terminalId:true,startedAt:true}}}});
 const pos=await db.user.findUnique({where:{staffId:'RCP-01'},select:{id:true,propertyId:true,active:true}});
 if(!pos?.active)throw Error('An active Reception POS is required.');
 const outlet=await db.outlet.findFirst({where:{propertyId:pos.propertyId,type:'HOTEL'}});
 if(!outlet)throw Error('Reception service area is not configured.');
 if(process.argv.includes('--verify')){
  const cookie=await encode({token:{userId:pos.id,sub:pos.id},secret:process.env.AUTH_SECRET,salt:'authjs.session-token',maxAge:600});
  const response=await fetch('http://127.0.0.1:3000/api/staff/verification',{method:'POST',headers:{'Content-Type':'application/json',cookie:`authjs.session-token=${cookie}`},body:JSON.stringify({staffId:'ST-BUILD-001',password:process.env.BUILD_STAFF_PASSWORD,deviceId:'build-account-check',purpose:'ORDER'})});
  const result=await response.json();if(!response.ok)throw Error(result.error??'Verification failed.');
  console.log(JSON.stringify({verified:true,staff:result.staff.name,staffId:result.staff.staffId,terminal:'RCP-01'}));
 }else if(process.argv.includes('--apply')){
  if(!process.env.BUILD_STAFF_PASSWORD)throw Error('Provide the requested build staff password.');
  if(user&&(user.propertyId!==pos.propertyId||user.role!=='STAFF'||user.permissions.includes('pos.login')))throw Error('The existing account is not a test employee in this property.');
  const current=user?.shifts??[];
  if(current.length>1)throw Error('Multiple active shifts require reconciliation.');
  if(current[0]&&current[0].startedAt>=new Date(Date.now()-16*3600000)&&(current[0].duty!=='ORDER_TAKING'||current[0].terminalId!=='RCP-01'))throw Error('Existing current shift has a different assignment; it has not been changed.');
  const passwordHash=await hash(process.env.BUILD_STAFF_PASSWORD,12);
  const result=await db.$transaction(async tx=>{
   const data={active:true,passwordHash,failedLogins:0,lockedUntil:null,permissions:[...new Set([...(user?.permissions??[]),'order.create','shift.open','shift.close','variance.explain'])]};
   const employee=user?await tx.user.update({where:{id:user.id},data}):await tx.user.create({data:{...data,propertyId:pos.propertyId,staffId:'ST-BUILD-001',email:'st-build-001@development.invalid',name:'Development Staff',role:'STAFF'}});
   await tx.userOutlet.upsert({where:{userId_outletId:{userId:employee.id,outletId:outlet.id}},create:{userId:employee.id,outletId:outlet.id},update:{}});
   let shift=current[0];
   if(shift&&shift.startedAt<new Date(Date.now()-16*3600000)){
    const records=await Promise.all([tx.order.count({where:{shiftId:shift.id}}),tx.payment.count({where:{shiftId:shift.id}})]);
    if(records.some(Boolean))throw Error('The old test shift has sales or payments and must be closed through cash handover.');
    await tx.shift.update({where:{id:shift.id},data:{endedAt:new Date(),closeStatus:'TEST_RESET',closingNotes:'Empty development shift ended to start a current test assignment.'}});shift=null;
   }
   if(!shift)shift=await tx.shift.create({data:{userId:employee.id,outletId:outlet.id,duty:'ORDER_TAKING',terminalId:'RCP-01',openingCashMinor:0,openingNotes:'User-requested development order test. No sales have been created.'}});
   await tx.auditLog.create({data:{propertyId:pos.propertyId,userId:employee.id,module:'Development Setup',action:'CONFIGURE_TEST_STAFF',status:'Success',entityType:'User',entityId:employee.id,description:'User-requested ST-BUILD-001 test order access at Reception POS.',after:{shiftId:shift.id,terminal:'RCP-01'}}});
   return{staffId:employee.staffId,shiftId:shift.id,terminal:'RCP-01',duty:shift.duty};
  });console.log(JSON.stringify(result));
 }else console.log(JSON.stringify({exists:!!user,name:user?.name,permissions:user?.permissions,shifts:user?.shifts,outlet:outlet.name,products:await db.product.count({where:{propertyId:pos.propertyId,active:true}})}));
}finally{await db.$disconnect()}
