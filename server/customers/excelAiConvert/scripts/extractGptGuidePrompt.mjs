import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../../../../')
const tsPath = path.join(repoRoot, 'src/features/customers/config/customerExcelGptGuideContent.ts')
const outPath = path.join(__dirname, '../customerExcelGptGuidePrompt.js')

const ts = fs.readFileSync(tsPath, 'utf8')
const match = ts.match(
  /export const CUSTOMER_EXCEL_GPT_GUIDE_PROMPT = `([\s\S]*?)`\n\nexport const CUSTOMER_EXCEL_GPT_COPY_SUCCESS/,
)
if (!match) {
  console.error('Could not extract CUSTOMER_EXCEL_GPT_GUIDE_PROMPT from TS SSOT')
  process.exit(1)
}
const prompt = match[1]
const escaped = prompt.replace(/\\/g, '\\\\').replace(/`/g, '\\`')
const out = `/**
 * SSOT mirror of CUSTOMER_EXCEL_GPT_GUIDE_PROMPT (customerExcelGptGuideContent.ts).
 * Do not edit by hand — run: node customers/excelAiConvert/scripts/extractGptGuidePrompt.mjs
 */
export const CUSTOMER_EXCEL_GPT_GUIDE_PROMPT = \`${escaped}\`;
`
fs.writeFileSync(outPath, out)
console.log(`Wrote ${outPath} (${Buffer.byteLength(prompt)} bytes)`)