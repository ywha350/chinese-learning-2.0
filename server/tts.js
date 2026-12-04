import { createHash, randomUUID } from 'node:crypto'
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises'
import path from 'node:path'
import course from '../src/course.json' with { type: 'json' }

const lines = new Map(course.flatMap(day => day.lines.map(line => [line.id, line.zh])))
const model = 'qwen3-tts-flash'
const voice = 'Cherry'
const pending = new Map()

async function getAudio(text, config) {
  const hash = createHash('sha256').update(JSON.stringify([model, voice, text])).digest('hex')
  const directory = path.resolve('.tts-cache')
  const file = path.join(directory, hash + '.wav')
  try { return await readFile(file) }
  catch (error) { if (error.code !== 'ENOENT') throw error }
  if (pending.has(hash)) return pending.get(hash)
  const task = async () => {
    const env = config()
    if (!env.DASHSCOPE_API_KEY) throw Object.assign(new Error('API key missing'), {status:503})
    const host = env.DASHSCOPE_REGION === 'beijing' ? 'dashscope.aliyuncs.com' : 'dashscope-intl.aliyuncs.com'
    const response = await fetch('https://' + host + '/api/v1/services/aigc/multimodal-generation/generation', {
      method: 'POST', signal: AbortSignal.timeout(45000),
      headers: { Authorization: 'Bearer ' + env.DASHSCOPE_API_KEY, 'Content-Type':'application/json' },
      body: JSON.stringify({ model, input: { text, voice, language_type:'Chinese' } })
    })
    if (!response.ok) throw new Error('Synthesis failed')
    const result = await response.json()
    const url = new URL(result.output.audio.url)
    url.protocol = 'https:'
    const audio = await fetch(url, {signal:AbortSignal.timeout(30000)})
    if (!audio.ok) throw new Error('Audio download failed')
    const bytes = Buffer.from(await audio.arrayBuffer())
    if (bytes.toString('ascii',8,12) !== 'WAVE') throw new Error('Invalid WAV')
    await mkdir(directory, {recursive:true})
    const temporary = file + '.' + randomUUID()
    await writeFile(temporary, bytes)
    await rename(temporary, file)
    return bytes
  }
  pending.set(hash, task().finally(() => pending.delete(hash)))
  return pending.get(hash)
}

export function qwenTts(config) {
  const install = server => {
    server.middlewares.use('/api/tts', async (req,res) => {
      const end = status => { res.statusCode=status; res.end() }
      if (req.method !== 'GET') return end(405)
      if (req.headers['sec-fetch-site'] === 'cross-site') return end(403)
      const text = lines.get(req.url.slice(1))
      if (!text) return end(404)
      try {
        const data = await getAudio(text, config)
        const range = req.headers.range
        res.setHeader('Content-Type','audio/wav')
        res.setHeader('Accept-Ranges','bytes')
        res.setHeader('Cache-Control','private, max-age=86400')
        if (!range) return res.end(data)
        const match = /^bytes=(\d+)-(\d*)$/.exec(range)
        const start = match ? Number(match[1]) : -1
        const last = Math.min(match?.[2] ? Number(match[2]) : data.length-1, data.length-1)
        if (start < 0 || start > last) {
          res.setHeader('Content-Range','bytes */'+data.length)
          return end(416)
        }
        res.statusCode=206
        res.setHeader('Content-Range','bytes '+start+'-'+last+'/'+data.length)
        res.setHeader('Content-Length',last-start+1)
        res.end(data.subarray(start,last+1))
      } catch (error) { end(error.status || 502) }
    })
  }
  return { name:'qwen-tts', configureServer:install, configurePreviewServer:install }
}
