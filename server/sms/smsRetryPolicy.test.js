import test from 'node:test'
import assert from 'node:assert/strict'
import { loadConfirmedRetrySources } from './smsRetryPolicy.js'

test('retry refuses empty selection without querying', async () => {
  await assert.rejects(loadConfirmedRetrySources({query(){throw Error('unexpected query')}}, {tenantId:1,userId:'u'}, 5, []), /sms_retry_not_confirmed/)
})
test('retry query scopes historical failed rows and excludes claimed and uncertain rows', async () => {
  const executor={async query(sql,args){
    assert.match(sql,/c\.user_id = \$3/)
    assert.match(sql,/r\.status = 'failed'/)
    assert.match(sql,/r\.retry_claimed_at IS NULL/)
    assert.match(sql,/r\.provider_message_id IS NULL/)
    assert.deepEqual(args,[5,1,'u',[8]])
    return {rows:[{id:12,customer_id:8}],rowCount:1}
  }}
  assert.deepEqual(await loadConfirmedRetrySources(executor,{tenantId:1,userId:'u'},5,[8]),new Map([[8,12]]))
  await assert.rejects(loadConfirmedRetrySources({async query(){return {rows:[],rowCount:0}}},{tenantId:1,userId:'u'},5,[8]), /sms_retry_not_confirmed/)
})
