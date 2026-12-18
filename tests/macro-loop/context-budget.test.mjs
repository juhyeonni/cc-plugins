// Each skill's and the verifier's load set (budget.mjs) held to a budget, in characters (#175).
// A PR that shrinks a skill lowers its budget here.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadSet, overBudget } from './budget.mjs'

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), '../../plugins/macro-loop')

const BUDGETS = {
  'agents/security-reviewer.md': 3176,
  'agents/verifier.md': 19040,
  // Counts every input's files; a run reads only its own: local.md, or core.md and the files it needs (ADR-0023, #409).
  'skills/goal/SKILL.md': 32600,
  // Counts the two UI reference files, which a run reads only for a visible change (#408).
  'skills/grilling/SKILL.md': 27450,
  'skills/implement/SKILL.md': 13000,
  'skills/init/SKILL.md': 8900,
  'skills/open-pr/SKILL.md': 14594,
  'skills/research/SKILL.md': 11500,
  'skills/spec/SKILL.md': 20350,
  'skills/triage/SKILL.md': 14530,
  'skills/verify/SKILL.md': 15200,
}

function fakePlugin(skillText) {
  const root = mkdtempSync(join(tmpdir(), 'plugin-'))
  mkdirSync(join(root, 'skills/a'), { recursive: true })
  mkdirSync(join(root, 'agents'))
  mkdirSync(join(root, 'reference'))
  writeFileSync(join(root, 'skills/a/SKILL.md'), skillText)
  writeFileSync(join(root, 'skills/a/RULES.md'), 'r'.repeat(10))
  writeFileSync(join(root, 'reference/github.md'), 'g'.repeat(100))
  return root
}

test('a load set is the file, the references it names and the files it links', () => {
  const root = fakePlugin('Read `${CLAUDE_PLUGIN_ROOT}/reference/github.md`, then [RULES](RULES.md).')
  assert.deepEqual(loadSet(root, 'skills/a/SKILL.md'), ['skills/a/SKILL.md', 'reference/github.md', 'skills/a/RULES.md'])
})

test('every skill and the verifier is within its budget', () => {
  assert.deepEqual(overBudget(PLUGIN, BUDGETS), [])
})

test('#409 AC3: goal says what each input does and names the file it reads for it, and each file exists', () => {
  const goal = 'skills/goal/SKILL.md'
  const set = loadSet(PLUGIN, goal)
  for (const f of ['reference/local.md', 'reference/one-issue.md', 'reference/run.md']) assert.ok(set.includes(f), f)
  for (const f of set) assert.ok(existsSync(join(PLUGIN, f)), f)
  const row = (input) => readFileSync(join(PLUGIN, goal), 'utf8').split('\n').find((l) => l.startsWith(`| ${input} |`)) ?? ''
  assert.match(row('Words'), /new goal.*local\.md/)
  assert.match(row('One tracking Issue'), /Resume/)
  assert.match(row('One ordinary Issue'), /reference\/one-issue\.md/)
  assert.match(row('Several Issues'), /reference\/run\.md/)
})

test('#408 AC2: grilling loads both UI reference files, and only for a visible change', () => {
  const files = loadSet(PLUGIN, 'skills/grilling/SKILL.md')
  for (const ref of ['reference/ui-placement.md', 'reference/mockup.md']) {
    assert.ok(files.includes(ref), ref)
    assert.ok(existsSync(join(PLUGIN, ref)), ref)
  }
  assert.match(readFileSync(join(PLUGIN, 'skills/grilling/SKILL.md'), 'utf8'), /Read `ui-placement\.md` and `mockup\.md` only for a visible change/)
})

test('a load set over its budget is named, with how far over', () => {
  const root = fakePlugin('x'.repeat(40) + ' [RULES](RULES.md)')
  assert.deepEqual(overBudget(root, { 'skills/a/SKILL.md': 50 }), ['skills/a/SKILL.md loads 68 characters, 18 over its budget of 50'])
})

test('a skill or agent file without a budget fails, by name', () => {
  const root = fakePlugin('hi')
  writeFileSync(join(root, 'agents/helper.md'), 'agent')
  assert.deepEqual(overBudget(root, { 'skills/a/SKILL.md': 100 }), ['agents/helper.md has no budget'])
})
