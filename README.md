# commit-creep

**See how long your commit messages have become.**

![Next.js: the typical commit message had 31 words in 2024 and has 149 now. One paragraph for every six months, one dash for every word.](site/preview.png)

**[Type any public repository](https://wesleysmyth.github.io/commit-creep/)** and see its picture. Or run it on your own history, including private repositories (Node 18.3 or later, nothing to install, nothing leaves your computer):

```bash
curl -O https://wesleysmyth.github.io/commit-creep/commit-creep.mjs
node commit-creep.mjs          # everybody in this repository
node commit-creep.mjs --me     # only you
```

Measured on 129 of the most starred code projects on GitHub: in **58 of them the typical commit message has at least doubled** since 2024. In 31 it hardly changed. In 8 of the 58, a merge setting probably caused part of the rise.

| Words in the typical commit message | 2024 | Now |
| --- | ---: | ---: |
| pytorch/pytorch | 33 | 151 |
| vercel/next.js | 31 | 149 |
| electron/electron | 13 | 84 |
| golang/go | 33 | 68 |
| microsoft/vscode | 9 | 45 |
| rust-lang/rust | 7 | 7 |
| vitejs/vite | 7 | 8 |
| microsoft/TypeScript | 9 | 8 |

[All 129 projects](https://wesleysmyth.github.io/commit-creep/)

## Keep them short

A hook can send long messages back. Coding agents read its answer and write a shorter one.

```bash
node commit-creep.mjs guard            # the limit comes from your own history
node commit-creep.mjs guard --max 40   # or from you
node commit-creep.mjs guard --remove
```

The default limit is the length that nine in ten messages of 2024 stayed under, templates included, and never less than 30 words. With fewer than 10 commits from 2024 it comes from newer ones, so better choose your own. The hook is a few lines of `sh` in this clone's `.git/hooks`. It doesn't touch a hook that is already there, and it can't see messages that GitHub writes when it squashes a pull request.

Tried with Claude Code (Haiku, Sonnet and Opus, three runs each, always the same staged change, no word about length in the task):

| | Words in the message | Median |
| --- | ---: | ---: |
| without the hook | 9 to 57 | 45 |
| with a limit of 30 | 10 to 29 | 18 |

Seven of the nine messages were sent back once. No run tried to skip the hook. Nine runs are a small test, so watch what your agent does.

`node commit-creep.mjs rule` prints one line with your numbers for `AGENTS.md` or `CLAUDE.md`.

## What is counted

The median number of words in the subject and body of commits by people on the current branch. Left out:

- merge commits and bots
- hidden HTML comments
- every body line that occurs in five or more commits: templates, checklists, sign-offs, `Co-Authored-By`

The last rule matters. Flutter copies a long checklist into every commit. Count it, and the typical message has over 300 words. Without it, 92.

## What this can't tell you

- **It shows length, not cause.** People may write more, let an agent write, or both. Commits that an agent makes under a person's name count as that person's.
- **Merge settings can look like growth.** When a project starts to copy pull request text into squash commits, messages get longer overnight. Bun did in summer 2025. `commit-creep` warns when it sees such a jump.
- **Longer isn't worse.** Go's typical message had 33 words in 2024 already. Its [contribution guide](https://go.dev/doc/contribute#commit_messages) asks for an explanation.
- **A big repository typed into the page is estimated** from up to 500 commits of the last six months, 300 of each half of 2024 and 200 of every other period. Tested on the 129 projects: for nine in ten, the growth was within a third of the full count. The command reads every commit.

## Everything it can do

```
commit-creep [folder or owner/name]   the report (default: this folder)
  --me                                only your own commits
  --svg <file>                        save the picture as SVG
  --json                              the numbers as JSON
commit-creep guard                    the hook: --max <words>, --print, --remove
commit-creep rule                     one line for AGENTS.md or CLAUDE.md
```

To measure the 129 projects again: `node scripts/projects.js`. It reads the commit messages of 150 repositories without their files, about 1.3 GB.

MIT license
