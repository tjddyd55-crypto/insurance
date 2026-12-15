#!/usr/bin/env node
/**
 * LibreOffice smoke — fixtures in /workspace/t1008-share/fixtures (no DB/R2).
 */
import { mkdtemp, readFile, rm, mkdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { PDFDocument } from 'pdf-lib'

import { runSofficeConvert } from './materialShareConversionWorker.js'

const fixtures = '/workspace/t1008-share/fixtures'

async function convertOne(label, inputPath) {
  const tmpRoot = await mkdtemp(path.join(os.tmpdir(), 'ms-smoke-'))
  const profileDir = path.join(tmpRoot, 'profile')
  const outDir = path.join(tmpRoot, 'out')
  await mkdir(profileDir, { recursive: true })
  await mkdir(outDir, { recursive: true })
  const started = Date.now()
  await runSofficeConvert(inputPath, outDir, profileDir, 180_000)
  const base = path.basename(inputPath, path.extname(inputPath))
  const pdfPath = path.join(outDir, `${base}.pdf`)
  const buf = await readFile(pdfPath)
  const pdf = await PDFDocument.load(buf)
  const pages = pdf.getPageCount()
  if (pages < 1) throw new Error(`${label}: page count < 1`)
  const elapsedMs = Date.now() - started
  await rm(tmpRoot, { recursive: true, force: true })
  return { label, pages, bytes: buf.length, elapsedMs, inputPath }
}

function runTimeV(scriptPath, inputPath) {
  const candidates = [
    process.env.GNU_TIME_BIN,
    '/usr/bin/time',
    'time',
  ].filter(Boolean)
  return new Promise((resolve, reject) => {
    const timeBin = candidates[0] ?? 'time'
    const child = spawn(timeBin, ['-v', process.execPath, scriptPath, '--convert-only', inputPath], {
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stderr = ''
    child.on('error', (err) => reject(err))
    child.stderr.on('data', (d) => {
      stderr += String(d)
    })
    child.on('exit', (code) => {
      if (code !== 0) reject(new Error(stderr || `time exit ${code}`))
      else resolve(stderr)
    })
  })
}

const selfPath = fileURLToPath(import.meta.url)

if (process.argv.includes('--convert-only')) {
  const input = process.argv[process.argv.indexOf('--convert-only') + 1]
  const tmpRoot = await mkdtemp(path.join(os.tmpdir(), 'ms-smoke-inner-'))
  const profileDir = path.join(tmpRoot, 'profile')
  const outDir = path.join(tmpRoot, 'out')
  await mkdir(profileDir, { recursive: true })
  await mkdir(outDir, { recursive: true })
  await runSofficeConvert(input, outDir, profileDir, 180_000)
  await rm(tmpRoot, { recursive: true, force: true })
  process.exit(0)
}

const inputs = [
  ['docx', path.join(fixtures, 'smoke-test.docx')],
  ['pptx', path.join(fixtures, 'smoke-test.pptx')],
]

const summary = []
for (const [label, file] of inputs) {
  let base
  try {
    base = await convertOne(label, file)
  } catch (err) {
    console.error(JSON.stringify({ label, ok: false, error: String(err) }))
    process.exitCode = 1
    continue
  }
  let peakRssKb = 'n/a'
  let wallTime = 'n/a'
  let timeError = null
  try {
    const timeOut = await runTimeV(selfPath, file)
    peakRssKb = /Maximum resident set size \(kbytes\):\s*(\d+)/.exec(timeOut)?.[1] ?? peakRssKb
    wallTime = /Elapsed \(wall clock\) time.*:\s*([^\n]+)/.exec(timeOut)?.[1]?.trim() ?? wallTime
  } catch (err) {
    timeError = String(err)
  }
  const row = { ...base, peakRssKb, wallTime, timeError }
  summary.push(row)
  console.log(JSON.stringify(row))
}

console.log('SMOKE_OK', summary.length)