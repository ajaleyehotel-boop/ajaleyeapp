import {PrismaClient} from '@prisma/client';
import {encode} from 'next-auth/jwt';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);const{chromium}=require('../.tmp/browser-tools/node_modules/playwright');
const db=new PrismaClient();let browser;
try{
 const user=await db.user.findUnique({where:{staffId:'RCP-01'},select:{id:true,email:true,name:true}});if(!user)throw Error('Reception POS unavailable');const cookie=await encode({token:{userId:user.id,sub:user.id,email:user.email,name:user.name},secret:process.env.AUTH_SECRET,salt:'authjs.session-token',maxAge:600});
 browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});const context=await browser.newContext({viewport:{width:1280,height:900}});await context.addCookies([{name:'authjs.session-token',value:cookie,domain:'127.0.0.1',path:'/',httpOnly:true,sameSite:'Lax'}]);const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:3000/staff/home',{waitUntil:'networkidle'});await page.locator('.r7-sidebar').waitFor();
 await page.getByRole('button',{name:'Toggle sidebar',exact:true}).click();await page.evaluate(()=>{window.__navigationSidebar=document.querySelector('.r7-sidebar')});
 const timings=[];
 for(const[section,ready]of [['settings','.st8-settings-banner'],['profile','.st8-title'],['hall','.st8-calendar'],['laundry','.st8-title'],['orders','.r7-page-heading'],['settings','.st8-settings-banner']]){
  const start=performance.now();await page.locator(`.r7-sidebar a[href="/staff/${section}"]`).click({noWaitAfter:true});await page.waitForURL(`**/staff/${section}`,{waitUntil:'commit'});const feedbackMs=Math.round(performance.now()-start);await page.locator(ready).waitFor();const completeMs=Math.round(performance.now()-start);const persistent=await page.evaluate(()=>window.__navigationSidebar===document.querySelector('.r7-sidebar')&&document.querySelectorAll('.r7').length===1);const collapsed=await page.locator('.r7-collapsed').count();if(!persistent||!collapsed)errors.push(`${section}: sidebar was rebuilt or lost its state`);timings.push({section,feedbackMs,completeMs,persistent});
 }
 console.log(JSON.stringify({timings,errors},null,2));if(errors.length)process.exitCode=1;
}finally{await browser?.close();await db.$disconnect();}
