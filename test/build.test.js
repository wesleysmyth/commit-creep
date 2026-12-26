// The single file is what people download, so it has to behave like the modules.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { singleFile } from '../scripts/build.js'

const CLI = fileURLToPath(new URL('../cli.js', import.meta.url))

test('the single file runs alone and prints the same as the modules', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'commit-creep-build-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const file = join(folder, 'commit-creep.mjs')
  writeFileSync(file, singleFile())
  assert.doesNotMatch(singleFile(), /from '\.{1,2}\//)
  for (const args of [['--help'], ['guard', '--print', '--max', '40', folder], [folder]]) {
    const [one, other] = [file, CLI].map((script) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' }))
    assert.deepEqual([one.status, one.stdout, one.stderr], [other.status, other.stdout, other.stderr], args[0])
  }
})
