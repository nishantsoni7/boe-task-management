// Makes the keys that switch phone alerts on, once. Run by the owner:
//
//   node scripts/setup-phone-alerts.mjs
//
// It prints no key. It writes two files OUTSIDE the repository (which is public):
//   vercel.env   for Vercel > Settings > Environment Variables > Import .env (Production)
//   vault.sql    for the database: the address to call and the same shared secret
// Delete both afterwards. Running it again makes new keys, and every phone must
// then turn alerts on again, so it refuses while the old files are still there.

import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import webpush from 'web-push'

const APP = 'https://boeone.vercel.app'
const dir = process.argv[2] ?? join(homedir(), 'BOE-Development', 'temporary', 'phone-alerts')
const envFile = join(dir, 'vercel.env')
const sqlFile = join(dir, 'vault.sql')

if (existsSync(envFile) || existsSync(sqlFile)) {
  console.error(`Keys are already in ${dir}. Use those, or delete them first.`)
  process.exit(1)
}

const { publicKey, privateKey } = webpush.generateVAPIDKeys()
const secret = randomBytes(32).toString('hex')

mkdirSync(dir, { recursive: true })
writeFileSync(envFile, [
  `NEXT_PUBLIC_VAPID_PUBLIC_KEY=${publicKey}`,
  `VAPID_PRIVATE_KEY=${privateKey}`,
  `VAPID_SUBJECT=${APP}`,
  `PUSH_DISPATCH_SECRET=${secret}`,
  '',
].join('\n'))
writeFileSync(sqlFile, `begin;
delete from vault.secrets where name in ('push_dispatch_url', 'push_dispatch_secret');
select vault.create_secret('${APP}/api/push/dispatch', 'push_dispatch_url') is not null as url_saved;
select vault.create_secret('${secret}', 'push_dispatch_secret') is not null as secret_saved;
commit;
`)
console.log(`Two files are ready in ${dir}`)
