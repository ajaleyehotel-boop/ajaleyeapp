import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {join,resolve,extname} from 'node:path';
const require=createRequire(import.meta.url);const {chromium}=require('../.tmp/browser-tools/node_modules/playwright');
await mkdir('.tmp/staff-visual',{recursive:true});
await build({entryPoints:['.tmp/staff-visual-entry.tsx'],bundle:true,outfile:'.tmp/staff-visual/app.js',jsx:'automatic',platform:'browser',conditions:['style','browser','default'],external:['/assets/*','/staff-assets/*','/ajaleye/*'],plugins:[{name:'local-visual-stubs',setup(b){b.onResolve({filter:/^next\/(link|navigation)$/},a=>({path:a.path,namespace:'stub'}));b.onResolve({filter:/^@\/app\/actions\/auth$/},a=>({path:a.path,namespace:'stub'}));b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:a.path==='next/link'?`import React from 'react';export default function Link(p){return React.createElement('a',p,p.children)};export const useLinkStatus=()=>({pending:false});`:a.path==='next/navigation'?`export const useRouter=()=>({refresh(){},push(){}});export const usePathname=()=>location.pathname;`:`export async function staffLogout(){}`,loader:'js',resolveDir:process.cwd()}))}}]});
const server=createServer(async(req,res)=>{try{const pathname=new URL(req.url,'http://localhost').pathname;let file=pathname==='/app.js'||pathname==='/app.css'?join('.tmp/staff-visual',pathname):pathname.startsWith('/ajaleye/')?join('public',pathname):null;if(!file){res.setHeader('Content-Type','text/html');res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"></head><body><div id="app"></div><script src="/app.js"></script></body></html>');return}file=resolve(file);res.setHeader('Content-Type',extname(file)==='.css'?'text/css':extname(file)==='.js'?'text/javascript':extname(file)==='.svg'?'image/svg+xml':'image/webp');res.end(await readFile(file))}catch{res.statusCode=404;res.end()}});await new Promise(r=>server.listen(3107,'127.0.0.1',r));
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));const checks=[];
for(const width of [360,390,768,1280,1536]){await page.setViewportSize({width,height:900});for(const route of ['home','orders/new','orders','kitchen','indoor-bar','lounge','reception','laundry','hall','pos','debtors','clarifications','shift','profile','settings']){await page.goto(`http://127.0.0.1:3107/staff/${route}`,{waitUntil:'networkidle'});const state=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,content:!!document.querySelector('.r7-content'),overlaps:[...document.querySelectorAll('.r7-header,.r7-identity,.r7-content')].map(e=>({class:e.className,top:e.getBoundingClientRect().top,bottom:e.getBoundingClientRect().bottom}))}));checks.push({route,width,...state});if(state.scroll>width+1||!state.content)errors.push(`${route} ${width}: ${JSON.stringify(state)}`);await page.screenshot({path:`.tmp/staff-visual/${route.replaceAll('/','-')}-${width}.png`,fullPage:true})}}
await page.setViewportSize({width:1280,height:900});
await page.goto('http://127.0.0.1:3107/staff/home',{waitUntil:'networkidle'});
await page.getByRole('button',{name:'Toggle sidebar',exact:true}).click();
if(!await page.locator('.r7-collapsed').count())errors.push('Desktop sidebar did not collapse');
await page.getByRole('button',{name:'Toggle sidebar',exact:true}).click();
await page.getByRole('button',{name:/End Shift Close your current shift safely/}).click();
if(!await page.getByRole('dialog',{name:'End Shift',exact:true}).isVisible())errors.push('End Shift dialog did not open');
await page.getByRole('dialog',{name:'End Shift',exact:true}).getByRole('button',{name:'Cancel',exact:true}).click();
await page.getByRole('button',{name:'Lock device',exact:true}).click();
if(!await page.getByRole('dialog',{name:'Device locked',exact:true}).isVisible())errors.push('Lock Device dialog did not open');
await page.getByRole('dialog',{name:'Device locked',exact:true}).getByRole('button',{name:'Cancel',exact:true}).click();
await page.setViewportSize({width:390,height:900});
await page.getByRole('button',{name:'More',exact:true}).click();
if(!await page.locator('.r7-sidebar.open').count())errors.push('Mobile navigation did not open');
await page.getByRole('button',{name:'Toggle sidebar',exact:true}).click();

const personalFixture={profile:{id:'fixture-actor',name:'Layout Actor',staffId:'TEST ONLY',role:'STAFF',email:'fixture@example.invalid',permissions:['*'],lastLogin:null,outlets:[{id:'fixture-outlet',name:'Layout Service Area',type:'HOTEL'}]},shift:{id:'fixture-shift',duty:'RECEPTION_POS',terminal:'RCP-01',startedAt:new Date().toISOString(),outlet:'Layout Reception',closeStatus:'ACTIVE'},cash:{opening:5000000,netCash:12000000,drawer:0,unclassified:0,expected:17000000,card:8000000,transfer:4500000,roomCharges:0},orders:{total:4,unpaid:1},production:[],cases:[{id:'fixture-case',reference:'LAYOUT-VAR',order:'LAYOUT-ORD',product:'Jollof Rice',outlet:'Layout Lounge',sales:2,kitchen:3,status:'PENDING_REVIEW',response:null,decision:null,at:new Date().toISOString()}],activity:[]};
await page.route('**/api/staff/verification',r=>r.fulfill({json:{token:'layout-only-not-a-real-token',expiresAt:Date.now()+600000,staff:{id:'fixture-actor',staffId:'TEST ONLY',name:'Layout Actor',shiftId:'fixture-shift'}}}));
await page.route('**/api/staff/personal',r=>r.fulfill({json:personalFixture}));
for(const width of [390,1280]){
 await page.setViewportSize({width,height:900});
 for(const route of ['laundry','hall','pos','debtors','clarifications','shift','profile']){
  await page.goto(`http://127.0.0.1:3107/staff/${route}?sample=1`,{waitUntil:'networkidle'});
  await page.getByLabel('Staff ID',{exact:true}).fill('LAYOUT-NOT-AN-ACCOUNT');
  await page.getByLabel('Staff password',{exact:true}).fill('Layout-only-not-a-password');
  await page.getByRole('button',{name:'Verify Staff',exact:true}).click();
  await page.getByText('Verified — Layout Actor',{exact:false}).waitFor();
  if(route==='profile')await page.getByRole('heading',{name:'Personal Information',exact:true}).waitFor();
  if(route==='shift')await page.getByRole('heading',{name:'Shift Information',exact:true}).waitFor();
  if(route==='clarifications')await page.getByRole('heading',{name:'LAYOUT-VAR — Jollof Rice',exact:true}).waitFor();
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
  if(overflow)errors.push(`Populated ${route} ${width}: horizontal overflow`);
  await page.screenshot({path:`.tmp/staff-visual/${route}-populated-${width}.png`,fullPage:true});
  if(route==='hall'){
   await page.getByRole('button',{name:'＋ New Enquiry',exact:true}).click();
   if(!await page.getByRole('dialog',{name:'New Enquiry'}).isVisible())errors.push('Hall enquiry dialog failed');
   await page.keyboard.press('Escape');
  }
 }
}

await writeFile('.tmp/staff-visual/report.json',JSON.stringify({checks,errors},null,2));console.log(JSON.stringify({screens:checks.length,interactions:21,populatedScreens:14,errors},null,2));await browser.close();server.close();if(errors.length)process.exitCode=1;
