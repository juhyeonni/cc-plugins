import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { generate, imageOf, request } from '../../plugins/macro-loop/scripts/mockup.mjs'

const SCRIPT = resolve(dirname(fileURLToPath(import.meta.url)), '../../plugins/macro-loop/scripts/mockup.mjs')
const PNG = Buffer.from('89504e470d0a1a0a', 'hex')
const tmp = () => mkdtempSync(join(tmpdir(), 'mockup-'))

// A stand-in for fetch that answers every call with one image and records the calls.
function fakeFetch(provider) {
  const calls = []
  const body = provider === 'google' ? { candidates: [{ content: { parts: [{ text: 'here' }, { inlineData: { data: PNG.toString('base64') } }] } }] } : { data: [{ b64_json: PNG.toString('base64') }] }
  const fetch = async (url, init) => {
    calls.push({ url, init })
    return { ok: true, status: 200, json: async () => body }
  }
  return { fetch, calls }
}

test('#395 AC7: without the API key in the environment, no image API is called and the key is named', async () => {
  for (const [provider, key] of [['google', 'GEMINI_API_KEY'], ['openai', 'OPENAI_API_KEY']]) {
    const { fetch, calls } = fakeFetch(provider)
    await assert.rejects(generate({ provider, model: 'm', prompt: 'p', out: tmp(), env: {}, fetch }), new RegExp(`${key} is not set, so no image API was called`))
    assert.equal(calls.length, 0)
  }
})

test('#395 AC7: the script with no key prints nothing on stdout and exits non-zero', () => {
  const dir = tmp()
  writeFileSync(join(dir, 'prompt.txt'), 'a dashboard')
  const r = spawnSync(process.execPath, [SCRIPT, '--provider', 'google', '--model', 'gemini-3.1-flash-image', '--prompt', join(dir, 'prompt.txt'), '--out', join(dir, 'out')], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH },
  })
  assert.notEqual(r.status, 0)
  assert.equal(r.stdout, '')
  assert.match(r.stderr, /GEMINI_API_KEY is not set/)
  assert.ok(!existsSync(join(dir, 'out')))
})

test('#395 D5: one round writes three images, one request each, with the key in a header and never in the URL', async () => {
  for (const provider of ['google', 'openai']) {
    const out = tmp()
    const { fetch, calls } = fakeFetch(provider)
    const paths = await generate({ provider, model: 'model-x', prompt: 'a jobs dashboard', out, env: { GEMINI_API_KEY: 'secret', OPENAI_API_KEY: 'secret' }, fetch })
    assert.deepEqual(paths, [1, 2, 3].map((n) => join(out, `mockup-${n}.png`)))
    assert.deepEqual(readFileSync(paths[0]), PNG)
    assert.equal(calls.length, 3)
    for (const c of calls) assert.ok(!c.url.includes('secret'))
  }
})

test('#395 D2: a reference image, such as today\'s screen, goes into the request', () => {
  const images = [{ file: 'today.png', mime: 'image/png', bytes: PNG }]
  const google = JSON.parse(request({ provider: 'google', model: 'm', prompt: 'p', images, key: 'k' }).init.body)
  assert.deepEqual(google.contents[0].parts[1], { inline_data: { mime_type: 'image/png', data: PNG.toString('base64') } })
  const openai = request({ provider: 'openai', model: 'm', prompt: 'p', images, key: 'k' })
  assert.equal(openai.url, 'https://api.openai.com/v1/images/edits')
  assert.ok(openai.init.body.getAll('image[]').length === 1)
})

test('#395: an unknown provider, or a response without an image, is an error', async () => {
  await assert.rejects(generate({ provider: 'midjourney', model: 'm', prompt: 'p', out: tmp(), env: {} }), /no mockup provider/)
  assert.throws(() => imageOf('google', { candidates: [{ content: { parts: [{ text: 'no' }] } }] }), /holds no image/)
  assert.throws(() => imageOf('openai', { data: [] }), /holds no image/)
})
