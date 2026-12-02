// Disposable local browser QA only; never uses the hosted hotel database.
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { randomBytes, createHash } from 'node:crypto';
import { resolve } from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('../.tmp/browser-tools/node_modules/playwright');
const { PrismaClient } = require(process.env.AJAL_DEMO_E2E_PRISMA_CLIENT || '@prisma/client');
const root = resolve(import.meta.dirname, '..');
const runId = process.env.AJAL_DEMO_E2E_RUN_ID || '';
const base = new URL(process.env.AJAL_DEMO_E2E_BASE_URL || 'http://127.0.0.1:3001');
const dbUrl = new URL(process.env.DATABASE_URL || '');
if (!/^AJAL_TEST_WEEK_[A-Z0-9_-]+$/.test(runId) || !['127.0.0.1','localhost'].includes(base.hostname) || base.protocol !== 'http:' || !['127.0.0.1','localhost'].includes(dbUrl.hostname) || !dbUrl.pathname.startsWith('/ajaleye_test_week_') || process.env.DATABASE_URL !== process.env.AJAL_TEST_WEEK_DATABASE_URL) throw Error('Refused: a dedicated loopback demo app/database is required.');
const access = await readFile(resolve(root, '.tmp/development-test-weeks', `${runId}-local-access.txt`), 'utf8');
const value = label => access.split(/\r?\n/).find(line => line.startsWith(label+':'))?.slice(label.length+1).trim();
const ownerEmail = value('Fictional Owner'), ownerPassword = value('Local password (all fictional test accounts)');
if (!ownerEmail?.endsWith('@example.test') || !ownerPassword) throw Error('Missing fictional demo access.');
const db = new PrismaClient();
const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const checks = [], secrets = [ownerPassword];
const clean = value => secrets.reduce((text, secret) => text.replaceAll(secret, '[REDACTED]'), String(value));
function assert(ok, label) { if (!ok) throw Error(label); checks.push(label); }
async function page() { return (await browser.newContext()).newPage(); }
async function login(p, portal, identifier, password, success = true) {
  await p.goto(new URL(`/${portal}/login`,base).href, { waitUntil:'networkidle' });
  await p.getByLabel(portal === 'owner' ? 'Username or Email' : portal === 'manager' ? 'Staff ID or Email' : 'POS Centre ID', { exact:true }).fill(identifier);
  await p.getByLabel(portal === 'staff' ? 'POS Password' : 'Password', { exact:true }).fill(password);
  await p.getByRole('button', { name:/^Sign In/ }).click();
  if (success) await p.waitForURL(new URL(`/${portal}/${portal === 'staff' ? 'home' : 'dashboard'}`,base).href);
  else await p.getByRole('alert').waitFor();
}
async function change(p, portal, identifier, currentPassword, password) {
  await p.goto(new URL(`/account-password?portal=${portal}`,base).href, { waitUntil:'networkidle' });
  await p.getByLabel(portal === 'staff' ? 'Station ID' : 'Email or account ID', { exact:true }).fill(identifier);
  await p.getByLabel('Temporary or current password', { exact:true }).fill(currentPassword);
  await p.getByLabel('New password', { exact:true }).fill(password);
  await p.getByLabel('Confirm new password', { exact:true }).fill(password);
  await p.getByRole('button', { name:'Save New Password', exact:true }).click();
  await p.getByRole('status').waitFor();
}
try {
  const owner = await page();
  await login(owner, 'owner', ownerEmail, ownerPassword);
  await owner.goto(new URL('/owner/staff',base).href,{waitUntil:'networkidle'});
  await owner.getByLabel('Manager name', {exact:true}).fill('Password Setup Manager');
  const managerEmail = `login-qa-${Date.now()}@example.test`;
  await owner.getByLabel('Manager email', {exact:true}).fill(managerEmail);
  const responsePromise = owner.waitForResponse(r => new URL(r.url()).pathname === '/api/owner/login-accounts' && r.request().method() === 'POST');
  await owner.getByRole('button',{name:'Register Manager & Generate Login',exact:true}).click();
  const response = await responsePromise, issued = await response.json();
  secrets.push(issued.temporaryPassword);
  assert(response.status() === 201 && issued.portal === 'manager', `Owner registers manager and receives a distinct initial password (HTTP ${response.status()}${issued.error ? ': '+issued.error : ''})`);
  assert(issued.account.role === 'MANAGER' && issued.account.passwordChangeRequired, 'Manager requires setup and cannot acquire owner role');
  await owner.getByRole('article', {name:'New temporary login details'}).waitFor();
  await owner.setViewportSize({width:390,height:900});
  assert(await owner.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+2), 'Owner login administration fits mobile viewport');
  const manager = await page();
  await login(manager,'manager',managerEmail,issued.temporaryPassword,false);
  await manager.goto(new URL('/manager/dashboard',base).href,{waitUntil:'networkidle'});
  assert(new URL(manager.url()).pathname === '/manager/login','Initial manager password cannot open the portal');
  const managerPassword = `Qa!${randomBytes(18).toString('base64url')}2aA`; secrets.push(managerPassword);
  await change(manager,'manager',managerEmail,issued.temporaryPassword,managerPassword);
  assert(new URL(manager.url()).pathname === '/account-password','Password setup does not create a signed-in session');
  await login(manager,'manager',managerEmail,managerPassword);
  assert(new URL(manager.url()).pathname === '/manager/dashboard','Manager signs in using only the chosen new password');
  const forbidden = await manager.request.post(new URL('/api/owner/login-accounts',base).href,{data:{kind:'station',stationId:'RCP-01',recoveryEmail:managerEmail}});
  assert(forbidden.status() === 403,'Manager cannot issue privileged station credentials');
  const reissued = await owner.request.post(new URL('/api/owner/login-accounts',base).href,{data:{kind:'manager-reset',userId:issued.account.id}});
  assert(reissued.status() === 201,'Owner can reissue a manager temporary password');
  const reissueBody = await reissued.json(); secrets.push(reissueBody.temporaryPassword);
  await manager.reload({waitUntil:'networkidle'});
  assert(new URL(manager.url()).pathname === '/manager/login','Reissued password invalidates an existing manager session');
  const stationResponse = await owner.request.post(new URL('/api/owner/login-accounts',base).href,{data:{kind:'station',stationId:'LNG-01',recoveryEmail:managerEmail}});
  const station = await stationResponse.json(); secrets.push(station.temporaryPassword);
  assert(stationResponse.status() === 201 && station.identifier === 'LNG-01','Owner configures a POS recovery email and initial password');
  const pos = await page();
  await login(pos,'staff','LNG-01',station.temporaryPassword,false);
  assert(new URL(pos.url()).pathname === '/staff/login','Initial POS password cannot open the station');
  const stationPassword = `Qa!${randomBytes(18).toString('base64url')}3aA`; secrets.push(stationPassword);
  await change(pos,'staff','LNG-01',station.temporaryPassword,stationPassword);
  await login(pos,'staff','LNG-01',stationPassword);
  assert(new URL(pos.url()).pathname === '/staff/home','POS signs in after its initial password is replaced');
  const managerRow = await db.user.findUnique({where:{id:issued.account.id}});
  const token = randomBytes(32).toString('base64url'); secrets.push(token);
  await db.accountPasswordResetToken.create({data:{userId:managerRow.id,passwordVersion:managerRow.passwordVersion,tokenHash:createHash('sha256').update(token).digest('hex'),expiresAt:new Date(Date.now()+60000),deliveryStatus:'SENT'}});
  const recoveredPassword = `Qa!${randomBytes(18).toString('base64url')}4aA`; secrets.push(recoveredPassword);
  await manager.goto(new URL(`/account-password-reset#token=${token}`,base).href,{waitUntil:'networkidle'});
  assert(!manager.url().includes(token),'Email reset token is removed from the address bar');
  await manager.getByLabel('New password',{exact:true}).fill(recoveredPassword);
  await manager.getByLabel('Confirm new password',{exact:true}).fill(recoveredPassword);
  await manager.getByRole('button',{name:'Save New Password',exact:true}).click();
  await manager.getByRole('status').waitFor();
  const replay = await manager.request.post(new URL('/api/account-password/complete',base).href,{data:{token,password:managerPassword,confirmPassword:managerPassword}});
  assert(replay.status() === 400,'Consumed password reset links cannot be replayed');
  await login(manager,'manager',managerEmail,recoveredPassword);
  assert(new URL(manager.url()).pathname === '/manager/dashboard','Recovered password signs in without an initial-password bypass');
  const unavailable = await pos.request.post(new URL('/api/account-password/request',base).href,{data:{portal:'staff',identifier:'LNG-01'}});
  assert(unavailable.status() === 503,'Unconfigured email recovery reports unavailable without pretending to send mail');
  const report={runId,checks,passed:true};
  await writeFile(resolve(root,'.tmp/development-test-weeks',`${runId}-login-setup-e2e-report.json`),JSON.stringify(report,null,2));
  console.log(JSON.stringify({passed:true,checks:checks.length},null,2));
} catch(error) { console.error(clean(error)); process.exitCode=1; }
finally { await browser.close(); await db.$disconnect(); }
