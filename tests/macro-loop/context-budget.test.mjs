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
  'agents/verifier.md': 18600,
  'skills/execute/SKILL.md': 10050,
  // Counts both runs; a run reads the rules of one, local.md or core.md and the files it names (ADR-0023).
  'skills/goal/SKILL.md': 27400,
  // Counts the two UI reference files, which a run reads only for a visible change (#408).
  'skills/grilling/SKILL.md': 27450,
  'skills/implement/SKILL.md': 13000,
  'skills/init/SKILL.md': 8900,
  'skills/next/SKILL.md': 9725,
  'skills/open-pr/SKILL.md': 14594,
  'skills/quick/SKILL.md': 8950,
  'skills/research/SKILL.md': 11500,
  'skills/spec/SKILL.md': 20350,
  'skills/status/SKILL.md': 7420,
  'skills/triage/SKILL.md': 14584,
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
