import { createRequire } from 'node:module';
import { mkdir,writeFile } from 'node:fs/promises';
import { encode } from 'next-auth/jwt';
import { PrismaClient } from '@prisma/client';
const require=createRequire(import.meta.url);
const {chromium}=require('../.tmp/browser-tools/node_modules/playwright');
const db=new PrismaClient();
const beforeCounts={orders:await db.order.count(),shifts:await db.shift.count()};
const user=await db.user.findFirst({where:{staffId:'ST-BUILD-001',active:true},select:{id:true,email:true,name:true}});
if(!user)throw Error('Existing development staff account not found');
const cookieName='authjs.session-token';
const token=await encode({token:{userId:user.id,sub:user.id,email:user.email,name:user.name},secret:process.env.AUTH_SECRET,salt:cookieName});
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext();
await context.addCookies([{name:cookieName,value:token,domain:'127.0.0.1',path:'/',httpOnly:true,sameSite:'Lax'}]);
await mkdir('.tmp/staff-redesign',{recursive:true});
const errors=[];const page=await context.newPage();
page.on('pageerror',e=>errors.push(e.message));
const reports=[];
for(const width of [1280]){
 await page.setViewportSize({width,height:900});
 for(const route of ['home','orders/new','orders','kitchen','indoor-bar','lounge','reception']){
  const response=await page.goto(`http://127.0.0.1:3000/staff/${route}`,{waitUntil:'domcontentloaded',timeout:90000});
  const state=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,shell:!!document.querySelector('.r7'),locked:document.body.textContent.includes('Not assigned today'),title:document.querySelector('.r7-page-heading h2,.r7-order-title h2,.r7-heading h1')?.textContent}));
  reports.push({width,route,status:response.status(),...state});
  if(response.status()!==200||!state.shell||state.scrollWidth>width+1)errors.push(`${width} ${route}: ${JSON.stringify(state)}`);
  await page.screenshot({path:`.tmp/staff-redesign/${route.replaceAll('/','-')}-${width}.png`,fullPage:true});
 }
}
const anonymous=await browser.newContext();
const afterCounts={orders:await db.order.count(),shifts:await db.shift.count()};
if(JSON.stringify(beforeCounts)!==JSON.stringify(afterCounts))errors.push('Order or shift counts changed during read-only page checks');
const anon=await anonymous.request.post('http://127.0.0.1:3000/api/staff/orders',{data:{}});
reports.push({check:'Anonymous order submission rejected',status:anon.status()});
if(anon.status()!==403)errors.push('Anonymous order submission was not rejected');
await writeFile('.tmp/staff-redesign/report.json',JSON.stringify({reports,errors},null,2));
console.log(JSON.stringify({screens:reports.length-1,errors,checks:reports.slice(0,7)},null,2));
await browser.close();await db.$disconnect();
if(errors.length)process.exitCode=1;
