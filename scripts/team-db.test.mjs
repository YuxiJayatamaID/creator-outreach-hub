import test from 'node:test'
import assert from 'node:assert/strict'
import { PGlite } from '@electric-sql/pglite'
import { readFile } from 'node:fs/promises'
test('a dedicated pilot writer sees only the current identity and stale revisions cannot win', async () => {
  const db = new PGlite()
  try {
    await db.exec(await readFile(new URL('../server/sql/team-preview.sql', import.meta.url), 'utf8'))
    await db.exec('SET ROLE outreach_preview_app')
    const save = async (id, rev) =>
      db.query('select outreach_preview.save_profile($1,$2,$3::jsonb) as version', [
        id,
        rev,
        JSON.stringify({ onboarded: true }),
      ])
    assert.equal((await save('alpha', 0)).rows[0].version, 1)
    assert.equal((await save('alpha', 0)).rows[0].version, null)
    const read = async (id) =>
      (await db.query('select outreach_preview.read_profile($1) as profile', [id])).rows[0].profile
    assert.deepEqual(await read('alpha'), { revision: 1, settings: { onboarded: true } })
    assert.deepEqual(await read('beta'), { revision: 0, settings: {} })
    assert.equal((await save('beta', 0)).rows[0].version, 1)
    assert.equal((await save('alpha', 1)).rows[0].version, 2)
    assert.equal((await read('beta')).revision, 1)
    const reserve = async (who) =>
      (await db.query('select outreach_preview.claim_ai($1,1) as ok', [who])).rows[0].ok
    assert.equal(await reserve('alpha'), true)
    assert.equal(await reserve('alpha'), false)
    assert.equal(await reserve('beta'), true)
    await assert.rejects(db.query('select * from outreach_preview.preferences'), /permission denied/)
    await assert.rejects(
      db.query("select outreach_preview.save_profile('alpha',2,'{\"messages\":[]}'::jsonb)"),
      /invalid profile/,
    )
  } finally {
    await db.close()
  }
})
