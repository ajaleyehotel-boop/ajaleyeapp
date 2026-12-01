// Add terminal identities only. Never creates shifts, orders or payment authority.
// Supply POS_PROPERTY_ID when more than one property exists.
import { PrismaClient } from '@prisma/client';
import { hash } from 'bcryptjs';
import { randomBytes } from 'node:crypto';
const db=new PrismaClient();
try {
 const properties=await db.property.findMany({where:process.env.POS_PROPERTY_ID?{id:process.env.POS_PROPERTY_ID}:{},select:{id:true}});
 if(properties.length!==1)throw Error('Set POS_PROPERTY_ID to select exactly one property.');
 const propertyId=properties[0].id;
 for(const [staffId,name,type] of [['RCP-01','Reception POS','HOTEL'],['IBR-01','Indoor Bar POS','BAR'],['LNG-01','Lounge POS','LOUNGE']]){
  if(await db.user.findUnique({where:{staffId}})){console.log(`${staffId}: already exists; password unchanged.`);continue;}
  const outlet=await db.outlet.findFirst({where:{propertyId,type}});
  if(!outlet)throw Error(`Missing ${type} outlet.`);
  const password=`Ajaleye-${randomBytes(12).toString('base64url')}!`;
  await db.user.create({data:{propertyId,staffId,name,email:`${staffId.toLowerCase()}@pos.ajaleye.invalid`,role:'STAFF',active:true,passwordHash:await hash(password,12),permissions:['pos.login'],outlets:{create:{outletId:outlet.id}}}});
  console.log(`${staffId} temporary password: ${password}`);
 }
}finally{await db.$disconnect();}
