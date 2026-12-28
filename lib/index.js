// 风格引擎 · Host 半边：
// - 把 style-html skill 注册进 ctx.skills
// - 注册 style_engine 工具（风格管理、套件写入、HTML 注入校验）
// - 提供 /style-engine/ 管理页面、/style-engine/api/* 接口与 /style-engine/preview/<id> 样张预览
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, extname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  deleteStyle,
  getStyle,
  previewDocument,
  recompileStyle,
  saveStyle,
  setActive,
  styleState,
} from './core.js'
import { TOOLS } from './tools.js'

export const name = 'style-engine'
export const inject = ['webServer', 'skills', 'tools']

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const GALLERY = join(ROOT, 'gallery')
const BASE = '/style-engine'
const SKILL_DIR = join(ROOT, 'skills', 'style-html')
const SKILL_FILE = join(SKILL_DIR, 'SKILL.md')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
}

function sendJson(res, status, body) {
  const data = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(data),
  })
  res.end(data)
}

function sendText(res, status, text, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' })
  res.end(text)
}

function readJson(req, max = 24 * 1024 * 1024) {
  return new Promise((resolvePromise, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > max) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }))
        req.destroy()
      } else {
        chunks.push(chunk)
      }
    })
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8')
        resolvePromise(text ? JSON.parse(text) : {})
      } catch {
        reject(Object.assign(new Error('JSON 格式错误'), { status: 400 }))
      }
    })
    req.on('error', reject)
  })
}

function safeGalleryFile(rel) {
  const cleaned = normalize(rel).replace(/^([/\\])+/, '')
  const file = resolve(GALLERY, cleaned)
  if (file !== GALLERY && !file.startsWith(GALLERY + sep)) return null
  try {
    return statSync(file).isFile() ? file : null
  } catch {
    return null
  }
}

function serveFile(req, res, file) {
  let st
  try {
    st = statSync(file)
  } catch {
    return sendText(res, 404, 'Not found')
  }
  const type = MIME[extname(file).toLowerCase()] || 'application/octet-stream'
  res.writeHead(200, {
    'content-type': type,
    'content-length': st.size,
    'cache-control': 'no-store',
  })
  if (req.method === 'HEAD') return res.end()
  createReadStream(file).pipe(res)
}

function sendPreview(res, html) {
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'content-security-policy':
      "sandbox; default-src 'none'; img-src data: https: http:; style-src 'unsafe-inline' https: http:; font-src data: https: http:; script-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
    'x-content-type-options': 'nosniff',
  })
  res.end(html)
}

function parseSkillFile(file) {
  let text = ''
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return null
  }
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  if (!m) return null
  const field = (key) => {
    const hit = m[1].match(new RegExp(`^${key}:\\s*(.+)$`, 'm'))
    return hit ? hit[1].trim().replace(/^(["'])(.*)\1$/, '$2') : ''
  }
  const name = field('name')
  const description = field('description')
  if (!name || !description) return null
  return { name, description, body: text.slice(m[0].length) }
}

function createSkillProvider() {
  const parsed = parseSkillFile(SKILL_FILE)
  if (!parsed) return { name: 'style-engine', async list() { return [] }, async get() { return undefined } }
  const candidate = {
    name: parsed.name,
    description: parsed.description,
    path: SKILL_FILE,
    invocation: { modelInvocable: true, userInvocable: true },
    source: 'bundled',
    provider: 'style-engine',
    rank: 600,
    locator: SKILL_FILE,
    resourceBase: { kind: 'directory', path: SKILL_DIR },
  }
  return {
    name: 'style-engine',
    async list() {
      return [candidate]
    },
    async get(c) {
      if (!c || c.name !== candidate.name) return undefined
      const fresh = parseSkillFile(SKILL_FILE)
      if (!fresh) return undefined
      const { rank, locator, ...summary } = candidate
      return { ...summary, description: fresh.description, content: fresh.body }
    },
  }
}

async function handle(req, res) {
  const url = new URL(req.url || '/', 'http://style-engine.local')
  let rest
  try {
    rest = decodeURIComponent(url.pathname.slice(BASE.length)) || '/'
  } catch {
    return sendText(res, 400, 'Bad path')
  }

  // ---------- API ----------
  if (rest.startsWith('/api/')) {
    try {
      if (rest === '/api/state' && (req.method === 'GET' || req.method === 'HEAD')) {
        return sendJson(res, 200, { ok: true, ...styleState() })
      }

      if (rest === '/api/styles' && req.method === 'POST') {
        const body = await readJson(req)
        const style = saveStyle({
          id: body.id || undefined,
          name: body.name,
          brief: body.brief,
          css: body.css,
          templateHtml: body.templateHtml,
          referenceHtml: body.referenceHtml,
          rules: body.rules,
          recompile: body.recompile === true,
          expectedUpdatedAt: body.expectedUpdatedAt || undefined,
        })
        return sendJson(res, 200, { ok: true, style, state: styleState() })
      }

      let m = rest.match(/^\/api\/styles\/([a-z0-9-]+)$/)
      if (m && req.method === 'GET') {
        const style = getStyle(m[1])
        if (!style) return sendJson(res, 404, { ok: false, error: '风格不存在' })
        return sendJson(res, 200, { ok: true, style, state: styleState() })
      }

      if (m && req.method === 'DELETE') {
        const removed = deleteStyle(m[1])
        return sendJson(res, 200, { ok: true, removed, state: styleState() })
      }

      m = rest.match(/^\/api\/styles\/([a-z0-9-]+)\/active$/)
      if (m && req.method === 'POST') {
        const style = setActive(m[1])
        return sendJson(res, 200, { ok: true, activeId: style.id, state: styleState() })
      }

      m = rest.match(/^\/api\/styles\/([a-z0-9-]+)\/recompile$/)
      if (m && req.method === 'POST') {
        const body = await readJson(req)
        const style = recompileStyle(m[1], { expectedUpdatedAt: body.expectedUpdatedAt || undefined })
        return sendJson(res, 200, { ok: true, style, state: styleState() })
      }

      return sendJson(res, 404, { ok: false, error: '接口不存在' })
    } catch (err) {
      return sendJson(res, err.status || 400, { ok: false, error: err.message || String(err) })
    }
  }

  // ---------- 样张预览（在 sandbox iframe 里查看） ----------
  const pm = rest.match(/^\/preview\/([a-z0-9-]+)$/)
  if (pm && (req.method === 'GET' || req.method === 'HEAD')) {
    const source = url.searchParams.get('source') === 'reference' ? 'reference' : 'template'
    const html = previewDocument(pm[1], source)
    if (html == null) {
      const placeholder =
        '<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;display:grid;place-items:center;min-height:100vh;font:14px/1.7 -apple-system,"PingFang SC",sans-serif;color:#6b665d;background:#f5f3ee;text-align:center;padding:24px}</style></head><body><div>还没有可预览的模板或参考 HTML。<br>在“定义”里填入模板/参考文件，或先在对话里生成风格套件。</div></body></html>'
      return sendPreview(res, placeholder)
    }
    return sendPreview(res, html)
  }

  // ---------- 管理页面静态资源 ----------
  if (req.method !== 'GET' && req.method !== 'HEAD') return sendText(res, 405, 'Method not allowed')
  const rel = rest === '/' ? 'index.html' : rest.replace(/^\/+/, '')
  const file = safeGalleryFile(rel)
  if (!file) return sendText(res, 404, 'Not found')
  return serveFile(req, res, file)
}

export function apply(ctx) {
  ctx.effect(() => ctx.skills.registerProvider(() => createSkillProvider()))

  ctx.effect(() => {
    const disposers = TOOLS.map((tool) => ctx.tools.register(tool))
    return () => {
      for (const off of disposers) {
        if (typeof off === 'function') off()
      }
    }
  })

  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'prefix',
      path: BASE,
      async handler(req, res) {
        try {
          await handle(req, res)
        } catch (err) {
          if (!res.headersSent) sendText(res, 500, String(err && err.message ? err.message : err))
          else res.end()
        }
      },
    }),
  )
}
