import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import os from 'node:os'
import test from 'node:test'

import express from 'express'
import multer from 'multer'

import {
  buildMaterialShareTempDiskFilename,
  normalizeMaterialShareOriginalName,
} from './materialShareFilename.js'

function makeApp() {
  const app = express()
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, os.tmpdir()),
    filename: (_req, file, cb) => {
      file.originalname = normalizeMaterialShareOriginalName(file.originalname)
      cb(null, buildMaterialShareTempDiskFilename())
    },
  })
  const upload = multer({ storage, defParamCharset: 'utf8', limits: { fileSize: 1024 * 1024 } })
  app.post('/upload', upload.single('file'), (req, res) => {
    res.json({ name: req.file?.originalname ?? '' })
  })
  return app
}

test('multipart upload round-trips Korean filename through express+multer', async () => {
  const expected = '보험 상담 안내(최종) v2.html'
  const server = http.createServer(makeApp())
  server.listen(0)
  await once(server, 'listening')
  const { port } = server.address()

  try {
    const form = new FormData()
    form.append('file', new Blob(['<p>ok</p>'], { type: 'text/html' }), expected)

    const res = await fetch(`http://127.0.0.1:${port}/upload`, { method: 'POST', body: form })
    assert.equal(res.status, 200)
    const json = await res.json()
    assert.equal(json.name, expected)
  } finally {
    server.close()
  }
})

test('latin1 mojibake filename repaired on upload boundary', async () => {
  const kor = '한글파일.pdf'
  const mojibake = Buffer.from(kor, 'utf8').toString('latin1')

  const server = http.createServer(makeApp())
  server.listen(0)
  await once(server, 'listening')
  const { port } = server.address()

  try {
    const form = new FormData()
    form.append('file', new Blob(['%PDF'], { type: 'application/pdf' }), mojibake)

    const res = await fetch(`http://127.0.0.1:${port}/upload`, { method: 'POST', body: form })
    const json = await res.json()
    assert.equal(json.name, kor)
  } finally {
    server.close()
  }
})