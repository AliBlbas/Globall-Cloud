import {readFileSync} from 'node:fs'
import ts from 'typescript'

const source = readFileSync(new URL('../../supabase/functions/_shared/assured-user.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { target: 'ES2022', module: 'ES2022' } })
export const assuranceUrl = 'data:text/javascript;base64,' + Buffer.from(compiled.outputText).toString('base64')
export const linkAssurance = js => js.replaceAll('../_shared/assured-user.ts', assuranceUrl)
