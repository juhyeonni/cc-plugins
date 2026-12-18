#!/usr/bin/env node
// Generates one round of mockup images for `grilling` (reference/mockup.md, #395): three images from the image
// model the config names, written as mockup-1.png to mockup-3.png in --out, one path per line on stdout.
//
//   node mockup.mjs --provider google|openai --model <model> --prompt <file> --out <dir> [--image <file>]...
//
// --image passes a reference image, such as today's screen, to the model. The API key comes from
// the environment only (#395 D7): GEMINI_API_KEY for google, OPENAI_API_KEY for openai. Without
// it, the script calls no API. On any failure it prints nothing on stdout, names why on stderr
// and exits non-zero; images written before the failure stay in --out.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { isMain } from './is-main.mjs'

// Each round makes three images (#395 D5).
export const IMAGES_PER_ROUND = 3
export const KEY_ENV = { google: 'GEMINI_API_KEY', openai: 'OPENAI_API_KEY' }

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }
const mimeOf = (file) => {
  const mime = MIME[extname(file).toLowerCase()]
  if (!mime) throw new Error(`${file}: a reference image must be .png, .jpg, .jpeg or .webp`)
  return mime
}

// The HTTP request for one image: a desktop-shaped, landscape mockup.
export function request({ provider, model, prompt, images, key }) {
  if (provider === 'google') {
    const parts = [{ text: prompt }, ...images.map((i) => ({ inline_data: { mime_type: i.mime, data: i.bytes.toString('base64') } }))]
    return {
      url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      init: {
        method: 'POST',
        headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '16:9' } } }),
      },
    }
  }
  if (provider === 'openai') {
    const headers = { authorization: `Bearer ${key}` }
    if (!images.length) {
      return {
        url: 'https://api.openai.com/v1/images/generations',
        init: { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ model, prompt, n: 1, size: '1536x1024' }) },
      }
    }
    const form = new FormData()
    form.append('model', model)
    form.append('prompt', prompt)
    form.append('size', '1536x1024')
    images.forEach((i, k) => form.append('image[]', new Blob([i.bytes], { type: i.mime }), `reference-${k + 1}${extname(i.file)}`))
    return { url: 'https://api.openai.com/v1/images/edits', init: { method: 'POST', headers, body: form } }
  }
  throw new Error(`no mockup provider ${JSON.stringify(provider)}: use google or openai`)
}

// The image bytes in one response.
export function imageOf(provider, json) {
  const data =
    provider === 'google'
      ? json?.candidates?.[0]?.content?.parts?.map((p) => (p.inlineData ?? p.inline_data)?.data).find(Boolean)
      : json?.data?.[0]?.b64_json
  if (!data) throw new Error(`the ${provider} response holds no image: ${JSON.stringify(json).slice(0, 300)}`)
  return Buffer.from(data, 'base64')
}

export async function generate({ provider, model, prompt, imageFiles = [], out, env = process.env, fetch = globalThis.fetch }) {
  if (!KEY_ENV[provider]) throw new Error(`no mockup provider ${JSON.stringify(provider)}: use google or openai`)
  if (!model) throw new Error('--model names the image model')
  const key = env[KEY_ENV[provider]]
  if (!key) throw new Error(`no API key: ${KEY_ENV[provider]} is not set, so no image API was called`)
  const images = imageFiles.map((file) => ({ file, mime: mimeOf(file), bytes: readFileSync(file) }))
  mkdirSync(out, { recursive: true })
  const paths = []
  for (let n = 1; n <= IMAGES_PER_ROUND; n++) {
    const { url, init } = request({ provider, model, prompt, images, key })
    const res = await fetch(url, init)
    const json = await res.json().catch(() => null)
    if (!res.ok) throw new Error(`${provider} answered HTTP ${res.status} for image ${n}: ${JSON.stringify(json?.error ?? json).slice(0, 300)}`)
    const path = join(out, `mockup-${n}.png`)
    writeFileSync(path, imageOf(provider, json))
    paths.push(path)
  }
  return paths
}

async function main(argv) {
  const { values } = parseArgs({
    args: argv,
    options: { provider: { type: 'string' }, model: { type: 'string' }, prompt: { type: 'string' }, out: { type: 'string' }, image: { type: 'string', multiple: true } },
  })
  if (!values.prompt) throw new Error('--prompt takes the file that holds the prompt')
  if (!values.out) throw new Error('--out takes the directory for the images')
  const prompt = readFileSync(values.prompt, 'utf8').trim()
  if (!prompt) throw new Error(`${values.prompt} is empty`)
  const paths = await generate({ provider: values.provider, model: values.model, prompt, imageFiles: values.image ?? [], out: values.out })
  return paths.join('\n') + '\n'
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (text) => process.stdout.write(text),
    (e) => {
      process.stderr.write(`mockup.mjs: ${e.message}\n`)
      process.exitCode = 1
    },
  )
}
