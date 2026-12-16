import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LguplusFaxProvider } from './lguplusProvider.js'
import { lguplusRealSendAllowed } from './lguplusGates.js'
import {
  providers,
  realSendAllowedFor,
  REAL_FAX_PROVIDERS,
  KNOWN_FAX_PROVIDERS,
  STUB_FAX_PROVIDERS,
} from './provider.js'
import { work } from './service.js'

const NOT_IMPLEMENTED = 'LG U+ 팩스 연동은 아직 구현되지 않았습니다 (연동 가이드 대기).'

function lguplusEnv(over = {}) {
  return {
    FAX_PROVIDER: 'lguplus',
    FAX_FEATURE_ENABLED: 'true',
    FAX_REAL_SEND_ENABLED: 'true',
    NODE_ENV: 'test',
    ...over,
  }
}

test('lguplus stub capabilities and NOT_IMPLEMENTED on operations', async () => {
  const p = new LguplusFaxProvider()
  const caps = p.getCapabilities()
  assert.equal(caps.real, false)
  assert.equal(caps.stub, true)
  assert.equal(p.normalizeStatus('SUCCESS'), 'SUCCESS')
  assert.equal(p.normalizeStatus('nope'), 'UNKNOWN')
  for (const fn of [() => p.estimateCost(1, 10), () => p.getBalance()]) {
    assert.throws(fn, (err) => {
      assert.equal(err.code, 'NOT_IMPLEMENTED')
      assert.equal(err.faxHttpStatus, 501)
      assert.equal(err.message, NOT_IMPLEMENTED)
      return true
    })
  }
  for (const promise of [
    p.sendFax({ id: 'x', recipient: '0212345678', bytes: Buffer.from('a') }),
    p.getFaxStatus({ id: 'x' }),
  ]) {
    await assert.rejects(promise, (err) => {
      assert.equal(err.code, 'NOT_IMPLEMENTED')
      assert.equal(err.faxHttpStatus, 501)
      assert.equal(err.message, NOT_IMPLEMENTED)
      return true
    })
  }
})

test('lguplus never allows real send', () => {
  const config = { provider: 'lguplus', realSend: true, enabled: true }
  const env = lguplusEnv()
  assert.equal(lguplusRealSendAllowed(config, env), false)
  assert.equal(realSendAllowedFor(config, env), false)
  assert(!REAL_FAX_PROVIDERS.includes('lguplus'))
  assert(STUB_FAX_PROVIDERS.includes('lguplus'))
  assert(KNOWN_FAX_PROVIDERS.includes('lguplus'))
  assert(providers.has('lguplus'))
})

test('FAX_PROVIDER=lguplus does not run real send worker', async () => {
  const prev = { ...process.env }
  Object.assign(process.env, lguplusEnv())
  let sendCalled = false
  const pool = {
    connect: async () => {
      throw new Error('work should not touch DB for lguplus env')
    },
  }
  const original = providers.get('lguplus').sendFax
  providers.get('lguplus').sendFax = async () => {
    sendCalled = true
    return { providerId: 'bad', status: 'ACCEPTED' }
  }
  try {
    await work(pool)
    assert.equal(sendCalled, false)
  } finally {
    providers.get('lguplus').sendFax = original
    Object.assign(process.env, prev)
  }
})