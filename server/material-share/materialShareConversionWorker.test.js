import assert from 'node:assert/strict'
import { chmod, mkdtemp, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  commitConversionIfMaterialActive,
  finishConversionJob,
  isMaterialShareDbSchemaNotReadyError,
  MAX_ATTEMPTS,
  reclaimStaleProcessingJobs,
  runSofficeConvert,
} from './materialShareConversionWorker.js'

test('42P01 is treated as schema not ready', () => {
  assert.equal(isMaterialShareDbSchemaNotReadyError({ code: '42P01' }), true)
  assert.equal(isMaterialShareDbSchemaNotReadyError({ code: '23505' }), false)
})

test('missing soffice marks failed with korean message', async () => {
  const prev = process.env.SOFFICE_PATH
  process.env.SOFFICE_PATH = '/nonexistent/soffice-binary-xyz'
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'ms-off-'))
  try {
    await assert.rejects(
      () => runSofficeConvert('/tmp/in.docx', path.join(tmp, 'out'), path.join(tmp, 'profile'), 2000),
      /설치/,
    )
  } finally {
    if (prev === undefined) delete process.env.SOFFICE_PATH
    else process.env.SOFFICE_PATH = prev
  }
})

test('slow fake soffice times out', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'ms-slow-'))
  const script = path.join(tmp, 'slow.sh')
  await writeFile(script, '#!/bin/sh\nsleep 5\n')
  await chmod(script, 0o755)
  const prev = process.env.SOFFICE_PATH
  process.env.SOFFICE_PATH = script
  try {
    await assert.rejects(
      () =>
        runSofficeConvert(path.join(tmp, 'in.doc'), path.join(tmp, 'out'), path.join(tmp, 'profile'), 300),
      /시간 초과/,
    )
  } finally {
    if (prev === undefined) delete process.env.SOFFICE_PATH
    else process.env.SOFFICE_PATH = prev
  }
})

test('fake soffice script writes minimal pdf to outdir', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'ms-ok-'))
  const outDir = path.join(tmp, 'out')
  const profile = path.join(tmp, 'profile')
  const { mkdir } = await import('node:fs/promises')
  await mkdir(outDir, { recursive: true })
  await mkdir(profile, { recursive: true })
  const inputPath = path.join(tmp, 'input.docx')
  await writeFile(inputPath, Buffer.from('PK'))

  const fakeSoffice = path.join(tmp, 'soffice-wrap.sh')
  await writeFile(
    fakeSoffice,
    `#!/bin/sh
outdir=""
input=""
while [ $# -gt 0 ]; do
  case "$1" in
    --outdir) outdir="$2"; shift 2 ;;
    --convert-to) shift 2 ;;
    -env:*) shift ;;
    *) input="$1"; shift ;;
  esac
done
base=$(basename "$input" .docx)
cat > "$outdir/$base.pdf" <<'PDFEOF'
%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/MediaBox[0 0 3 3]/Parent 2 0 R>>endobj
trailer<</Size 4/Root 1 0 R>>
%%EOF
PDFEOF
`,
  )
  await chmod(fakeSoffice, 0o755)

  const prev = process.env.SOFFICE_PATH
  process.env.SOFFICE_PATH = fakeSoffice
  try {
    await runSofficeConvert(inputPath, outDir, profile, 5000)
    const { readFile } = await import('node:fs/promises')
    const pdf = await readFile(path.join(outDir, 'input.pdf'))
    assert.match(pdf.toString('ascii'), /^%PDF/)
  } finally {
    if (prev === undefined) delete process.env.SOFFICE_PATH
    else process.env.SOFFICE_PATH = prev
  }
})

test('finishConversionJob respects attempts limit messaging', async () => {
  const calls = []
  const pool = {
    query: async (sql, params) => {
      calls.push(params)
      return { rows: [] }
    },
  }
  await finishConversionJob(pool, 1, 'failed', '변환 실패')
  assert.equal(calls[0][1], 'failed')
  assert.equal(calls[0][2], '변환 실패')
})

test('finishConversionJob SQL casts pdf, thumb, and page_count parameters', async () => {
  let sql = ''
  const pool = {
    query: async (q) => {
      sql = String(q)
      return { rows: [] }
    },
  }
  await finishConversionJob(pool, 1, 'done', null, {
    pdfKey: 'k/pdf',
    thumbKey: 'k/thumb',
    pageCount: 3,
  })
  assert.match(sql, /COALESCE\(\$4::text, pdf_storage_key\)/)
  assert.match(sql, /COALESCE\(\$5::text, thumb_storage_key\)/)
  assert.match(sql, /CASE WHEN \$5::text IS NOT NULL THEN 'done'/)
  assert.match(sql, /CASE WHEN \$5::text IS NOT NULL THEN NOW\(\)/)
  assert.match(sql, /COALESCE\(\$6::int, page_count\)/)
})

test('reclaimStaleProcessingJobs marks max attempts as failed', async () => {
  let sql = ''
  const pool = {
    query: async (q, params) => {
      sql = String(q)
      assert.equal(params[1], MAX_ATTEMPTS)
      return { rows: [] }
    },
  }
  await reclaimStaleProcessingJobs(pool)
  assert.match(sql, /conversion_attempts >= \$2/)
  assert.match(sql, /'failed'/)
})

test('commitConversionIfMaterialActive returns false when material deleted', async () => {
  const pool = {
    query: async () => ({ rows: [] }),
  }
  const ok = await commitConversionIfMaterialActive(pool, 1, 2, {
    pdfKey: 'k/pdf',
    thumbKey: 'k/thumb',
    pageCount: 1,
  })
  assert.equal(ok, false)
})

test('commitConversionIfMaterialActive SQL casts pdf, thumb, and page_count parameters', async () => {
  let sql = ''
  const pool = {
    query: async (q) => {
      sql = String(q)
      return { rows: [{ id: 2 }] }
    },
  }
  const ok = await commitConversionIfMaterialActive(pool, 1, 2, {
    pdfKey: 'k/pdf',
    thumbKey: 'k/thumb',
    pageCount: 1,
  })
  assert.equal(ok, true)
  assert.match(sql, /pdf_storage_key = \$3::text/)
  assert.match(sql, /thumb_storage_key = \$4::text/)
  assert.match(sql, /CASE WHEN \$4::text IS NOT NULL THEN 'done'/)
  assert.match(sql, /CASE WHEN \$4::text IS NOT NULL THEN NOW\(\)/)
  assert.match(sql, /page_count = \$5::int/)
})