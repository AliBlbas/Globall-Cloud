import {readFileSync} from 'node:fs'
import ts from 'typescript'

const source = readFileSync(new URL('../../supabase/functions/_shared/assured-user.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { target: 'ES2022', module: 'ES2022' } })
export const assuranceUrl = 'data:text/javascript;base64,' + Buffer.from(compiled.outputText).toString('base64')
const receipts = readFileSync(new URL('../../supabase/functions/_shared/receipt-credits.ts', import.meta.url), 'utf8')
const linked = ts.transpileModule(receipts, {compilerOptions:{target:'ES2022',module:'ES2022'}})
const receiptsUrl = 'data:text/javascript;base64,'+Buffer.from(linked.outputText).toString('base64')
const serviceKey = readFileSync(new URL('../../supabase/functions/_shared/service-key.ts', import.meta.url), 'utf8')
const built = ts.transpileModule(serviceKey, {compilerOptions:{target:'ES2022',module:'ES2022'}})
const serviceKeyUrl = 'data:text/javascript;base64,'+Buffer.from(built.outputText).toString('base64')
const market = readFileSync(new URL('../../supabase/functions/_shared/iqd-market.ts', import.meta.url), 'utf8')
const fx = ts.transpileModule(market, {compilerOptions:{target:'ES2022',module:'ES2022'}})
export const marketUrl = 'data:text/javascript;base64,' + Buffer.from(fx.outputText).toString('base64')
const sharedUrl = name => {
  const text = readFileSync(new URL('../../supabase/functions/_shared/' + name, import.meta.url), 'utf8')
  return 'data:text/javascript;base64,' + Buffer.from(ts.transpileModule(text, {compilerOptions:{target:'ES2022',module:'ES2022'}}).outputText).toString('base64')
}
const phoneUrl = sharedUrl('phone.ts'), ownLoginUrl = sharedUrl('own-login.ts')
export const linkAssurance = js => js.replaceAll('../_shared/iqd-market.ts',marketUrl)
  .replaceAll('../_shared/service-key.ts', serviceKeyUrl)
  .replaceAll('../_shared/assured-user.ts', assuranceUrl)
  .replaceAll('../_shared/receipt-credits.ts',receiptsUrl)
  .replaceAll('../_shared/phone.ts',phoneUrl)
  .replaceAll('../_shared/own-login.ts',ownLoginUrl)
