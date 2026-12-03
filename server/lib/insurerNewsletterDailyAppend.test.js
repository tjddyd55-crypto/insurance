import test from 'node:test'
import assert from 'node:assert/strict'
import { lockAndFindTodaysInsurerNewsletter, planInsurerNewsletterAppend, mergeDailyNewsletterBody } from './insurerNewsletterDailyAppend.js'
test('daily lookup locks GA and company before scoped Seoul-day lookup', async () => {
  const calls = []; const existing = {id:'today'}
  const client = { query: async (sql,params) => { calls.push({sql,params}); return {rows: calls.length === 2 ? [existing] : []} } }
  assert.equal(await lockAndFindTodaysInsurerNewsletter(client, 7, 19), existing)
  assert.match(calls[0].sql,/pg_advisory_xact_lock/)
  assert.deepEqual(calls[0].params,[7,19])
  assert.match(calls[1].sql,/Asia\/Seoul/)
  assert.match(calls[1].sql,/n\.ga_id = \$1 AND n\.company_id = \$2/)
  assert.match(calls[1].sql,/deleted_at IS NULL/)
  assert.match(calls[1].sql,/FOR UPDATE/)
})
test('append starts after last existing sort order and skips repeated object keys', async () => {
  const client = {query:async()=>({rows:[{object_key:'old',sort_order:0},{object_key:'old2',sort_order:5}]})}
  const incoming = [{objectKey:'old'},{objectKey:'new'},{objectKey:'new'},{objectKey:'new2'}]
  assert.deepEqual(await planInsurerNewsletterAppend(client,'id',incoming),{startOrder:6,attachments:[incoming[1],incoming[3]]})
})
test('original body remains on image-only uploads', () => {
  assert.equal(mergeDailyNewsletterBody('original',''),'original')
  assert.equal(mergeDailyNewsletterBody('original','new'),'original\n\nnew')
  assert.equal(mergeDailyNewsletterBody('original','original'),'original')
})
