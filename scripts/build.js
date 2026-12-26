// Puts the web page and the single-file command into _site. No bundler: the modules
// only use named exports and unique names, so joining them is enough.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const read = (file) => readFileSync(root + file, 'utf8')

export function singleFile() {
  const nodeImports = []
  const parts = ['lib/core.js', 'lib/card.js', 'lib/git.js', 'lib/guard.js', 'cli.js'].map((file) =>
    read(file)
      .replace(/^#!.*\n/, '')
      .replace(/^import .* from '(.+)'\n/gm, (line, from) => {
        if (from.startsWith('node:')) nodeImports.push(line)
        return ''
      }),
  )
  const { version } = JSON.parse(read('package.json'))
  return [
    '#!/usr/bin/env node\n',
    `// commit-creep ${version}, MIT license, https://github.com/wesleysmyth/commit-creep\n`,
    ...mergeImports(nodeImports),
    ...parts.map((part) => `\n${part.trim()}\n`),
  ].join('')
}

/** Two modules may import the same name, which is an error inside one file. */
function mergeImports(lines) {
  const names = new Map()
  for (const line of lines) {
    const [, list, from] = /^import \{ (.*) \} from '(.+)'/.exec(line)
    names.set(from, new Set([...(names.get(from) ?? []), ...list.split(', ')]))
  }
  return [...names].map(([from, list]) => `import { ${[...list].join(', ')} } from '${from}'\n`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = `${root}_site/`
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out)
  cpSync(`${root}site`, out, { recursive: true })
  for (const file of ['core.js', 'card.js']) cpSync(`${root}lib/${file}`, out + file)
  writeFileSync(`${out}commit-creep.mjs`, singleFile())
  console.log(`Built ${out}`)
}
