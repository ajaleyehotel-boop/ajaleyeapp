// Add shared device identities only. Never creates shifts, orders or payment authority.
// Supply POS_PROPERTY_ID when more than one property exists.
import { PrismaClient } from '@prisma/client';
import { hash } from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
const db=new PrismaClient();
try {
 const credentialsPath=resolve('.tmp',`station-credentials-${new Date().toISOString().replaceAll(':','-')}.txt`);
 await mkdir(dirname(credentialsPath),{recursive:true});
 await writeFile(credentialsPath,'Ajaleye station credentials — keep private.\n',{flag:'wx',mode:0o600});
 const properties=await db.property.findMany({where:process.env.POS_PROPERTY_ID?{id:process.env.POS_PROPERTY_ID}:{},select:{id:true}});
 if(properties.length!==1)throw Error('Set POS_PROPERTY_ID to select exactly one property.');
 const propertyId=properties[0].id;
 const stations=[
  {staffId:'RCP-01',name:'Reception POS',type:'HOTEL',permissions:['pos.login'],emailDomain:'pos'},
  {staffId:'IBR-01',name:'Indoor Bar POS',type:'BAR',permissions:['pos.login'],emailDomain:'pos'},
  {staffId:'LNG-01',name:'Lounge POS',type:'LOUNGE',permissions:['pos.login'],emailDomain:'pos'},
  {staffId:'KIT-01',name:'Kitchen Station',type:'RESTAURANT',permissions:['kitchen.station'],emailDomain:'station'},
 ];
 for(const {staffId,name,type,permissions,emailDomain} of stations){
  if(await db.user.findUnique({where:{staffId}})){console.log(`${staffId}: already exists; password unchanged.`);continue;}
  const outlet=await db.outlet.findFirst({where:{propertyId,type}});
  if(!outlet)throw Error(`Missing ${type} outlet.`);
  const password=`Ajaleye-${randomBytes(12).toString('base64url')}!`;
  await db.user.create({data:{propertyId,staffId,name,email:`${staffId.toLowerCase()}@${emailDomain}.ajaleye.invalid`,role:'STAFF',active:true,passwordHash:await hash(password,12),permissions,outlets:{create:{outletId:outlet.id}}}});
  await appendFile(credentialsPath,`${staffId} temporary password: ${password}\n`,{mode:0o600});
  console.log(`${staffId}: created; credentials saved privately.`);
 }
 console.log(`Credentials file: ${credentialsPath}`);
}finally{await db.$disconnect();}
