// Explicit one-time issuance for the existing owner and shared station accounts.
// Individual staff action PINs and manager identities are never changed here.
import { PrismaClient } from '@prisma/client';
import { hash } from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile, appendFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const db = new PrismaClient();
try {
  const args = process.argv.slice(2), propertyId = args[args.indexOf('--property-id') + 1];
  if (!args.includes('--property-id') || !propertyId) throw Error('Supply --property-id explicitly.');
  const stations = ['RCP-01','IBR-01','LNG-01','KIT-01'];
  const users = await db.user.findMany({ where: { propertyId, active: true, OR: [{ role: 'OWNER' }, { staffId: { in: stations } }] }, select: { id: true, name: true, email: true, staffId: true, role: true, passwordVersion: true } });
  if (users.filter(u => u.role === 'OWNER').length !== 1 || stations.some(id => !users.some(u => u.staffId === id)) || users.length !== 5) throw Error('Expected exactly one owner and four configured stations.');
  const marker = 'INITIAL_LOGIN_PASSWORDS_20261202';
  if (await db.auditLog.count({ where: { propertyId, action: marker } })) { console.log('Initial login passwords already issued; no accounts changed.'); }
  else if (!args.includes('--execute')) console.log(JSON.stringify({ dryRun: true, propertyId, accounts: users.map(u => ({ role: u.role, stationId: u.staffId })), changes: 'Issue distinct temporary passwords; require change before access; invalidate prior sessions. Staff PINs unchanged.' }, null, 2));
  else {
    const rows = await Promise.all(users.map(async user => { const password = `Aj!${randomBytes(18).toString('base64url')}9aA`; return { user, password, hash: await hash(password, 12) }; }));
    const directory = resolve('.tmp'); await mkdir(directory, { recursive: true });
    const path = resolve(directory, `initial-login-credentials-${new Date().toISOString().replaceAll(':','-')}.txt`);
    const text = ['PRIVATE — Ajaleye initial login credentials', 'Status: PENDING database confirmation', 'Each temporary password must be changed BEFORE signing in.', 'Choose Set / change login password on the relevant login page.', 'The owner registers managers in Owner > Staff > Manager, POS & Kitchen Logins.', '', ...rows.map(({ user, password }) => {
      const portal = user.role === 'OWNER' ? 'owner' : user.staffId === 'KIT-01' ? 'kitchen' : 'staff';
      return `${user.name}\nLogin ID: ${user.role === 'OWNER' ? user.email : user.staffId}\nTemporary password: ${password}\nSetup: https://ajaleyeapp.vercel.app/account-password?portal=${portal}\nLogin: https://ajaleyeapp.vercel.app/${portal}/login\n`;
    })].join('\n');
    await writeFile(path, text, { mode: 0o600, flag: 'wx' });
    await db.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('ajaleye:initial-login-passwords'))`;
      if (await tx.auditLog.count({ where: { propertyId, action: marker } })) throw Error('Already issued concurrently; pending file is not valid.');
      for (const row of rows) {
        const updated = await tx.user.updateMany({ where: { id: row.user.id, propertyId, passwordVersion: row.user.passwordVersion }, data: { passwordHash: row.hash, passwordChangeRequired: true, passwordVersion: { increment: 1 }, failedLogins: 0, lockedUntil: null } });
        if (updated.count !== 1) throw Error('Account changed concurrently; issuance rolled back.');
        await tx.accountPasswordResetToken.updateMany({ where: { userId: row.user.id, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      await tx.auditLog.create({ data: { propertyId, userId: users.find(u => u.role === 'OWNER').id, module: 'Account Administration', action: marker, status: 'Success', description: 'Issued first-use passwords for the owner and four shared stations. Private action PINs unchanged.' } });
    });
    await appendFile(path, '\nStatus: CONFIRMED — database issuance completed successfully.\n');
    console.log(`Issued five distinct initial passwords. Private credential file: ${path}`);
  }
} finally { await db.$disconnect(); }
