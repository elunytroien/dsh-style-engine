// 风格引擎的核心数据层：风格档案存储、风格套件编译、HTML 注入与校验。
// 这个文件只使用 Node 内置模块，便于在 Host 插件里复用，也便于单独测试。
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { randomBytes } from 'node:crypto'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'

const ID_RE = /^[a-z0-9][a-z0-9-]{1,63}$/
const styleRe = () => /<style\b([^>]*)>([\s\S]*?)<\/style>/gi

export function dataDir() {
  if (process.env.STYLE_ENGINE_HOME) return resolve(process.env.STYLE_ENGINE_HOME)
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  return join(home, 'style-engine')
}

export function stylesRoot() {
  return join(dataDir(), 'styles')
}

function ensure() {
  mkdirSync(stylesRoot(), { recursive: true })
}

function str(v) {
  return typeof v === 'string' ? v : v == null ? '' : String(v)
}

function nowIso() {
  return new Date().toISOString()
}

function readIf(file) {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}

function writeIf(file, text) {
  writeFileSync(file, text ?? '', 'utf8')
}

function styleDir(id) {
  return join(stylesRoot(), id)
}

function readMeta(id) {
  if (!ID_RE.test(id)) return null
  const file = join(styleDir(id), 'style.json')
  if (!existsSync(file)) return null
  try {
    const meta = JSON.parse(readFileSync(file, 'utf8'))
    if (!meta || typeof meta !== 'object') return null
    return { ...meta, id: meta.id || id }
  } catch {
    return null
  }
}

function configPath() {
  return join(dataDir(), 'config.json')
}

export function getActiveId() {
  try {
    const config = JSON.parse(readFileSync(configPath(), 'utf8'))
    return config && config.activeId && readMeta(config.activeId) ? config.activeId : ''
  } catch {
    return ''
  }
}

function writeActive(id) {
  ensure()
  writeFileSync(configPath(), JSON.stringify({ activeId: id || '' }, null, 2) + '\n', 'utf8')
}

function newStyleId(name) {
  ensure()
  const base =
    str(name)
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 28) || 'style'
  for (let i = 0; i < 20; i++) {
    const id = `${base}-${randomBytes(2).toString('hex')}`
    if (!existsSync(styleDir(id))) return id
  }
  return `style-${Date.now().toString(36)}`
}

/** 把 HTML 里的 <style> 块提取出来并从 HTML 正文里移除。 */
export function stripStyleTags(html) {
  const cssParts = []
  const stripped = str(html).replace(styleRe(), (_m, _attrs, body) => {
    if (str(body).trim()) cssParts.push(str(body).trim())
    return ''
  })
  return { html: stripped, css: cssParts.join('\n\n') }
}

/**
 * 从用户提供的 CSS / HTML 模板 / 参考 HTML 编译出锁定的风格套件：
 * - CSS 来源顺序：模板内 <style> → 参考 HTML 内 <style> → 显式 CSS（后者可覆盖前者）。
 * - 模板和参考 HTML 中原来的 <style> 块会被移走，预览/注入时统一由 kit.css 提供。
 */
export function compileInputs({ css = '', templateHtml = '', referenceHtml = '' } = {}) {
  const template = stripStyleTags(templateHtml)
  const reference = stripStyleTags(referenceHtml)
  const parts = []
  if (template.css.trim()) parts.push(template.css.trim())
  if (reference.css.trim()) parts.push(reference.css.trim())
  if (str(css).trim()) parts.push(str(css).trim())
  return {
    kitCss: parts.join('\n\n').trim(),
    templateHtml: template.html.trim(),
    referenceHtml: reference.html.trim(),
  }
}

export function listStyleSummaries() {
  ensure()
  const active = getActiveId()
  const items = []
  let entries = []
  try {
    entries = readdirSync(stylesRoot(), { withFileTypes: true })
  } catch {
    entries = []
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || !ID_RE.test(entry.name)) continue
    const meta = readMeta(entry.name)
    if (!meta) continue
    const dir = styleDir(entry.name)
    const kitCss = readIf(join(dir, 'kit.css')).trim()
    const templateHtml = readIf(join(dir, 'template.html')).trim()
    const referenceHtml = readIf(join(dir, 'reference.html')).trim()
    const inputCss = readIf(join(dir, 'input.css')).trim()
    items.push({
      id: meta.id || entry.name,
      name: str(meta.name) || entry.name,
      brief: str(meta.brief),
      compiled: kitCss.length > 0,
      active: entry.name === active,
      hasTemplate: templateHtml.length > 0,
      hasReference: referenceHtml.length > 0,
      hasExplicitCss: inputCss.length > 0,
      kitStale: Boolean(meta.kitStale),
      kitSource: str(meta.kitSource || ''),
      updatedAt: str(meta.updatedAt || meta.createdAt),
    })
  }
  items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  return items
}

export function getStyle(id) {
  const meta = readMeta(str(id))
  if (!meta) return null
  const dir = styleDir(meta.id)
  const kitCss = readIf(join(dir, 'kit.css'))
  const templateHtml = readIf(join(dir, 'template.html'))
  const referenceHtml = readIf(join(dir, 'reference.html'))
  const inputCss = readIf(join(dir, 'input.css'))
  const templateCss = readIf(join(dir, 'template.css'))
  const referenceCss = readIf(join(dir, 'reference.css'))
  const rules = readIf(join(dir, 'rules.md'))
  return {
    id: meta.id,
    name: str(meta.name) || meta.id,
    brief: str(meta.brief),
    createdAt: str(meta.createdAt),
    updatedAt: str(meta.updatedAt),
    compiled: kitCss.trim().length > 0,
    hasTemplate: templateHtml.trim().length > 0,
    hasReference: referenceHtml.trim().length > 0,
    hasExplicitCss: inputCss.trim().length > 0,
    kitSource: str(meta.kitSource || ''),
    kitStale: Boolean(meta.kitStale),
    kitCss,
    templateHtml,
    referenceHtml,
    inputCss,
    templateCss,
    referenceCss,
    rules,
    dir,
    paths: {
      dir,
      meta: join(dir, 'style.json'),
      brief: join(dir, 'brief.md'),
      inputCss: join(dir, 'input.css'),
      kitCss: join(dir, 'kit.css'),
      templateHtml: join(dir, 'template.html'),
      referenceHtml: join(dir, 'reference.html'),
      templateCss: join(dir, 'template.css'),
      referenceCss: join(dir, 'reference.css'),
      rules: join(dir, 'rules.md'),
    },
  }
}

/** 用 id、名称或当前激活风格解析出风格 meta。 */
export function resolveStyle(style) {
  const query = str(style).trim()
  if (query) {
    const direct = readMeta(query)
    if (direct) return direct
    const all = listStyleSummaries()
    const exact = all.find((s) => s.name === query)
    if (exact) return readMeta(exact.id)
    const lower = all.find((s) => s.name.toLowerCase() === query.toLowerCase())
    if (lower) return readMeta(lower.id)
    throw new Error(
      `找不到风格「${query}」。现有风格：${all.map((s) => `${s.name}（${s.id}）`).join('、') || '（无）'}`,
    )
  }
  const active = getActiveId()
  if (!active) {
    throw new Error('没有指定风格，也没有当前激活的风格。先用 style_engine list 查看现有风格，或指定 style。')
  }
  return readMeta(active)
}

export function getStyleByRef(style) {
  const meta = resolveStyle(style)
  return getStyle(meta.id)
}

function loadTextFile(filePath, label) {
  const raw = str(filePath).trim()
  if (!raw) return undefined
  const abs = resolve(raw)
  let st
  try {
    st = statSync(abs)
  } catch {
    throw new Error(`${label}文件不存在：${abs}`)
  }
  if (!st.isFile()) throw new Error(`${label}不是文件：${abs}`)
  if (st.size > 4 * 1024 * 1024) throw new Error(`${label}超过 4MB：${abs}`)
  return readFileSync(abs, 'utf8')
}

/**
 * 新建或更新风格档案。
 * 传入 id 且存在时是更新；字段 undefined 表示沿用已有值，空字符串表示清空。
 */
export function saveStyle(input = {}) {
  ensure()
  const idIn = str(input.id).trim()
  const existing = idIn && readMeta(idIn) ? getStyle(idIn) : null
  if (idIn && !existing) {
    throw new Error(`要更新的风格不存在：${idIn}。新建风格时不要传 id。`)
  }
  if (existing && input.expectedUpdatedAt && str(input.expectedUpdatedAt) !== existing.updatedAt) {
    const err = new Error(
      '这个风格在其他会话里已被更新（例如刚编译了风格套件）。请刷新后再保存，以免覆盖新版本。',
    )
    err.status = 409
    throw err
  }
  const creating = !existing
  const name =
    input.name !== undefined ? str(input.name).trim() : existing ? existing.name : ''
  if (!name) throw new Error('风格名称不能为空')

  const id = existing ? existing.id : newStyleId(name)
  const now = nowIso()
  const briefIn = input.brief !== undefined ? str(input.brief) : existing ? existing.brief : ''

  const cssFromPath =
    input.cssPath !== undefined && str(input.cssPath).trim()
      ? loadTextFile(input.cssPath, 'CSS ')
      : undefined
  const templateFromPath =
    input.templatePath !== undefined && str(input.templatePath).trim()
      ? loadTextFile(input.templatePath, 'HTML 模板')
      : undefined
  const referenceFromPath =
    input.referencePath !== undefined && str(input.referencePath).trim()
      ? loadTextFile(input.referencePath, '参考 HTML ')
      : undefined

  const cssIn =
    cssFromPath !== undefined
      ? cssFromPath
      : input.css !== undefined
        ? str(input.css)
        : existing
          ? existing.inputCss
          : ''
  const templateIn =
    templateFromPath !== undefined
      ? templateFromPath
      : input.templateHtml !== undefined
        ? str(input.templateHtml)
        : existing
          ? existing.templateHtml
          : ''
  const referenceIn =
    referenceFromPath !== undefined
      ? referenceFromPath
      : input.referenceHtml !== undefined
        ? str(input.referenceHtml)
        : existing
          ? existing.referenceHtml
          : ''

  const dir = styleDir(id)
  mkdirSync(dir, { recursive: true })

  // 模板/参考/额外 CSS 的材料单独保存；kit.css 是锁定的生效套件，不会在保存材料时被静默覆盖。
  const template = stripStyleTags(templateIn)
  const reference = stripStyleTags(referenceIn)
  const templateStored = template.html.trim()
  const referenceStored = reference.html.trim()
  const inputCssStored = cssIn
  let templateCssStored
  if (!templateStored) templateCssStored = ''
  else if (template.css.trim()) templateCssStored = template.css.trim()
  else templateCssStored = existing ? existing.templateCss : ''
  let referenceCssStored
  if (!referenceStored) referenceCssStored = ''
  else if (reference.css.trim()) referenceCssStored = reference.css.trim()
  else referenceCssStored = existing ? existing.referenceCss : ''

  const inputsChanged =
    creating ||
    templateStored !== (existing ? existing.templateHtml : '') ||
    referenceStored !== (existing ? existing.referenceHtml : '') ||
    inputCssStored !== (existing ? existing.inputCss : '') ||
    templateCssStored !== (existing ? existing.templateCss : '') ||
    referenceCssStored !== (existing ? existing.referenceCss : '')

  let kitCss = existing ? existing.kitCss : ''
  let kitSource = existing ? existing.kitSource : ''
  let kitStale = existing ? Boolean(existing.kitStale) : false
  const shouldCompile = creating || !kitCss.trim() || input.recompile === true
  if (shouldCompile) {
    kitCss = [templateCssStored, referenceCssStored, inputCssStored]
      .map((s) => s.trim())
      .filter(Boolean)
      .join('\n\n')
      .trim()
    kitSource = kitCss ? 'inputs' : ''
    kitStale = false
  } else if (inputsChanged) {
    // 已有套件时，保存材料只更新材料与标记；用户要显式点“重新编译套件”才会替换 kit.css。
    kitStale = true
  }

  const meta = {
    id,
    name,
    brief: briefIn,
    createdAt: existing ? existing.createdAt : now,
    updatedAt: now,
    kitSource,
    kitStale,
  }
  writeFileSync(join(dir, 'style.json'), JSON.stringify(meta, null, 2) + '\n', 'utf8')
  writeIf(join(dir, 'brief.md'), briefIn)
  writeIf(join(dir, 'input.css'), inputCssStored)
  writeIf(join(dir, 'template.html'), templateStored)
  writeIf(join(dir, 'reference.html'), referenceStored)
  writeIf(join(dir, 'template.css'), templateCssStored)
  writeIf(join(dir, 'reference.css'), referenceCssStored)
  writeIf(join(dir, 'kit.css'), kitCss)
  if (input.rules !== undefined) writeIf(join(dir, 'rules.md'), str(input.rules))

  if (!getActiveId()) writeActive(id)
  return getStyle(id)
}

/**
 * 写入/更新某个风格的编译套件。主 agent 用它把自然语言描述编译成具体的 CSS 与模板。
 * css 是完整 kit.css；templateHtml 是骨架模板（若有 <style> 会并入套件）；rules 是使用规则。
 */
export function saveKit(input = {}) {
  const meta = resolveStyle(input.style || input.id || '')
  const existing = getStyle(meta.id)
  const dir = existing.dir
  let templateStored = existing.templateHtml
  let templateCssStored = existing.templateCss
  let kitCss = existing.kitCss
  let embeddedCss = ''

  if (input.templateHtml !== undefined) {
    const t = stripStyleTags(input.templateHtml)
    templateStored = t.html.trim()
    embeddedCss = t.css.trim()
    if (!templateStored) templateCssStored = ''
    else if (embeddedCss) templateCssStored = embeddedCss
  }
  if (input.css !== undefined) {
    // save_kit 的 css 是模型编译好的完整套件；若同时给了带 <style> 的模板，模板里的 CSS 先并入。
    kitCss = [embeddedCss, str(input.css).trim()].filter(Boolean).join('\n\n').trim()
  } else if (embeddedCss) {
    // 只给了带样式的模板：保留已有 kit.css，并把它并入，而不是覆盖旧套件。
    kitCss = [existing.kitCss.trim(), embeddedCss].filter(Boolean).join('\n\n').trim()
  }

  const nextMeta = {
    ...meta,
    id: existing.id,
    name: existing.name,
    brief: existing.brief,
    createdAt: existing.createdAt,
    updatedAt: nowIso(),
    kitSource: kitCss.trim() ? 'manual' : '',
    kitStale: false,
  }
  writeFileSync(join(dir, 'style.json'), JSON.stringify(nextMeta, null, 2) + '\n', 'utf8')
  writeIf(join(dir, 'template.html'), templateStored)
  writeIf(join(dir, 'template.css'), templateCssStored)
  writeIf(join(dir, 'kit.css'), kitCss)
  if (input.rules !== undefined) writeIf(join(dir, 'rules.md'), str(input.rules))
  return getStyle(existing.id)
}

/** 显式地按当前材料（模板 CSS + 参考 CSS + 额外 CSS）重新编译 kit.css。 */
export function recompileStyle(style, input = {}) {
  const meta = resolveStyle(style)
  const existing = getStyle(meta.id)
  if (input.expectedUpdatedAt && str(input.expectedUpdatedAt) !== existing.updatedAt) {
    const err = new Error(
      '这个风格在其他会话里已被更新（例如刚编译了风格套件）。请刷新后再重新编译，以免覆盖新版本。',
    )
    err.status = 409
    throw err
  }
  const kitCss = [existing.templateCss, existing.referenceCss, existing.inputCss]
    .map((s) => s.trim())
    .filter(Boolean)
    .join('\n\n')
    .trim()
  const nextMeta = {
    ...meta,
    id: existing.id,
    name: existing.name,
    brief: existing.brief,
    createdAt: existing.createdAt,
    updatedAt: nowIso(),
    kitSource: kitCss ? 'inputs' : '',
    kitStale: false,
  }
  writeFileSync(join(existing.dir, 'style.json'), JSON.stringify(nextMeta, null, 2) + '\n', 'utf8')
  writeIf(join(existing.dir, 'kit.css'), kitCss)
  return getStyle(existing.id)
}

export function setActive(style) {
  const meta = resolveStyle(style)
  writeActive(meta.id)
  return getStyle(meta.id)
}

export function deleteStyle(style) {
  const meta = resolveStyle(style)
  const wasActive = getActiveId() === meta.id
  rmSync(styleDir(meta.id), { recursive: true, force: true })
  if (wasActive) {
    const first = listStyleSummaries()[0]
    writeActive(first ? first.id : '')
  }
  return { id: meta.id, name: meta.name }
}

export function styleState() {
  return { styles: listStyleSummaries(), activeId: getActiveId(), dataDir: dataDir() }
}

const KIT_STYLE_RE = /<style\b[^>]*\bdata-style-kit\b[^>]*>[\s\S]*?<\/style>/gi

/** 把锁定的 kit.css 作为唯一的风格样式块注入 HTML。 */
export function injectKit(html, kitCss) {
  const css = str(kitCss)
  const tag = `<style data-style-kit>\n${css}\n</style>`
  let out = str(html).replace(KIT_STYLE_RE, '')
  if (/<\/head\s*>/i.test(out)) return out.replace(/<\/head\s*>/i, `${tag}\n</head>`)
  if (/<head\b[^>]*>/i.test(out)) return out.replace(/<head\b[^>]*>/i, (m) => `${m}\n${tag}`)
  if (/<html\b[^>]*>/i.test(out)) {
    return out.replace(/<html\b[^>]*>/i, (m) => `${m}\n<head>\n<meta charset="utf-8">\n${tag}\n</head>`)
  }
  return `<!doctype html>\n<html>\n<head>\n<meta charset="utf-8">\n${tag}\n</head>\n<body>\n${out}\n</body>\n</html>`
}

/** 生成可放在 sandbox iframe 里查看的样张 HTML；source 可选 'template' 或 'reference'。 */
export function previewDocument(id, source = 'template') {
  const style = getStyle(id)
  if (!style) return null
  const raw =
    source === 'reference'
      ? style.referenceHtml.trim() || style.templateHtml.trim()
      : style.templateHtml.trim() || style.referenceHtml.trim()
  if (!raw) return null
  return injectKit(raw, style.kitCss)
}

function normHex(hex) {
  let s = hex.toLowerCase()
  if (s.length === 4) return '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]
  if (s.length === 5) return '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3] + s[4] + s[4]
  return s
}

function canonNumber(raw) {
  const n = Number(raw)
  return Number.isFinite(n) ? String(Math.round(n * 1000) / 1000) : String(raw).toLowerCase()
}

function canonColorFn(fn) {
  const m = str(fn).match(/^([a-zA-Z]+)\((.*)\)$/s)
  if (!m) return str(fn).replace(/\s+/g, '').toLowerCase()
  const parts = m[2]
    .split(/[,\s/]+/)
    .filter(Boolean)
    .map((p) => {
      const mm = p.match(/^([+-]?(?:\d+\.?\d*|\.\d+))([a-z%]*)$/i)
      if (mm) return canonNumber(mm[1]) + (mm[2] || '').toLowerCase()
      return p.toLowerCase()
    })
  return m[1].toLowerCase() + '(' + parts.join(',') + ')'
}

function rgbToHex(fn) {
  const m = str(fn).match(/^rgba?\((.*)\)$/i)
  if (!m) return ''
  const parts = m[1].split(/[,\s/]+/).filter(Boolean)
  if (parts.length < 3) return ''
  const nums = parts.slice(0, 3).map((p) => (p.endsWith('%') ? parseFloat(p) * 2.55 : Number(p)))
  if (nums.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) return ''
  let alpha = ''
  if (parts.length >= 4) {
    const a = parseFloat(parts[3])
    if (!Number.isFinite(a)) return ''
    if (a < 0.999) alpha = Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, '0')
  }
  return '#' + nums.map((n) => Math.round(n).toString(16).padStart(2, '0')).join('') + alpha
}

function colorTokens(text) {
  const out = []
  for (const m of str(text).matchAll(/#[0-9a-fA-F]{3,8}\b/g)) {
    if ([3, 4, 6, 8].includes(m[0].length - 1)) out.push({ raw: m[0], hex: normHex(m[0]), fn: '' })
  }
  for (const m of str(text).matchAll(/\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\s*\([^)]*\)/gi)) {
    out.push({ raw: m[0], hex: rgbToHex(m[0]), fn: canonColorFn(m[0]) })
  }
  return out
}

function parseTagAttrs(tag) {
  const body = str(tag)
    .replace(/^<\s*\/?\s*[a-zA-Z0-9-]+/, '')
    .replace(/\/?>\s*$/, '')
  const attrs = {}
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  let m
  while ((m = re.exec(body))) attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? ''
  return attrs
}

function isStylesheetLink(tag) {
  const attrs = parseTagAttrs(tag)
  const rel = str(attrs.rel).toLowerCase().split(/\s+/)
  return rel.includes('stylesheet') || str(attrs.as).toLowerCase() === 'style'
}

function normalizeBlock(text) {
  return str(text).replace(/\s+/g, ' ').trim()
}

/**
 * 把风格套件注入生成的 HTML（自动写入唯一的 <style data-style-kit>）并校验是否越界：
 * - 错误：额外的 <style> 块、风格套件之外的颜色（内联 style / SVG 属性里的 hex 与颜色函数）
 * - 警告：内联字体不在套件中、没有使用套件里的 class、没有复用模板的 class
 * 有错误时不改文件，抛出带明细的错误，让生成方修正后重试。
 */
export function finalizeHtml(filePath, styleRef) {
  const p = str(filePath).trim()
  if (!p || !isAbsolute(p)) throw new Error('path 必须是要套用风格的 HTML 文件绝对路径')
  let st
  try {
    st = statSync(p)
  } catch {
    throw new Error(`文件不存在：${p}`)
  }
  if (!st.isFile()) throw new Error(`不是文件：${p}`)
  const meta = resolveStyle(styleRef)
  const style = getStyle(meta.id)
  if (!style.compiled) {
    throw new Error(
      `风格「${style.name}」还没有可用的 CSS 套件（compiled: false）。先用 style_engine save_kit 把自然语言描述或材料编译成 kit.css 与 template.html，再 finalize。`,
    )
  }

  const html = readFileSync(p, 'utf8')
  const errors = []
  const warnings = []

  for (const m of html.matchAll(styleRe())) {
    if (!/\bdata-style-kit\b/i.test(m[1])) {
      errors.push(
        '发现不属于风格套件的 <style> 块：请删除它；确实需要的样式请先用 style_engine save_kit 并入风格套件，而不是写在成品里。',
      )
    }
  }

  // 外部样式表：只允许模板/参考 HTML 原本就引用的那些，防止成品偷偷引入别的 CSS 框架或字体表。
  // 用属性解析覆盖无引号属性、rel 多值与 <link rel=preload as=style>。
  const allowedSheets = new Set()
  for (const source of [style.templateHtml, style.referenceHtml]) {
    for (const m of str(source).matchAll(/<link\b[^>]*>/gi)) {
      if (!isStylesheetLink(m[0])) continue
      const href = parseTagAttrs(m[0]).href
      if (href) allowedSheets.add(href)
    }
  }
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    if (!isStylesheetLink(m[0])) continue
    const href = parseTagAttrs(m[0]).href || '(无 href)'
    if (!allowedSheets.has(href)) {
      errors.push(
        `成品引入了风格材料之外的样式表：${href}。请删除它；需要的话请把该样式表放进模板/参考，或用 save_kit 把它的样式并入套件。`,
      )
    }
  }

  // 脚本：成品只允许原样保留模板/参考里已有的 <script>，禁止引入新脚本（脚本可注入样式）。
  const allowedScripts = new Set()
  for (const source of [style.templateHtml, style.referenceHtml]) {
    for (const m of str(source).matchAll(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi)) {
      allowedScripts.add(normalizeBlock(m[0]))
    }
  }
  for (const m of html.matchAll(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi)) {
    if (!allowedScripts.has(normalizeBlock(m[0]))) {
      errors.push('成品引入了风格材料之外的 <script>：请删除它；需要脚本请放进模板/参考。')
    }
  }

  const paletteText = [style.kitCss, style.templateHtml, style.referenceHtml, style.inputCss].join('\n')
  const allowedHex = new Set()
  const allowedFns = new Set()
  for (const token of colorTokens(paletteText)) {
    if (token.hex) allowedHex.add(token.hex)
    if (token.fn) allowedFns.add(token.fn)
  }

  const bodyOnly = html.replace(styleRe(), '')
  // 只扫描真实样式属性：排除 pre/code/script/textarea 里的示例代码与样式文本；要求属性名前有空白，避免命中 data-style/data-color。
  const scan = bodyOnly.replace(/<(pre|code|script|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
  const attrChunks = []
  for (const m of scan.matchAll(/\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    attrChunks.push(m[1] ?? m[2] ?? '')
  }
  for (const m of scan.matchAll(/\s(?:fill|stroke|stop-color|color|bgcolor)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    attrChunks.push(m[1] ?? m[2] ?? '')
  }
  const unknownColors = new Set()
  const badFonts = new Set()
  const lowerPalette = paletteText.toLowerCase()
  for (const chunk of attrChunks) {
    for (const token of colorTokens(chunk)) {
      const ok = (token.hex && allowedHex.has(token.hex)) || (token.fn && allowedFns.has(token.fn))
      if (!ok) unknownColors.add(token.raw.trim())
    }
    for (const m of chunk.matchAll(/font-family\s*:\s*([^;]+)/gi)) {
      const value = m[1].trim()
      if (value.includes('var(')) continue
      const first = value.split(',')[0].replace(/["']/g, '').trim().toLowerCase()
      if (first && !lowerPalette.includes(first)) badFonts.add(first)
    }
  }
  if (unknownColors.size) {
    errors.push(
      `成品里出现了风格套件之外的颜色：${[...unknownColors].slice(0, 8).join('、')}。请改用套件里的 class 或 CSS 变量；确实需要新增色请先并入 kit.css。`,
    )
  }
  if (badFonts.size) {
    warnings.push(`内联样式里的字体不在风格套件中：${[...badFonts].slice(0, 5).join('、')}`)
  }

  const kitClasses = new Set()
  for (const m of style.kitCss.matchAll(/\.(-?[_a-zA-Z]+[_a-zA-Z0-9-]*)/g)) kitClasses.add(m[1])
  const usedClasses = new Set()
  for (const m of bodyOnly.matchAll(/\bclass(?:Name)?\s*=\s*["']([^"']*)["']/gi)) {
    for (const c of m[1].split(/\s+/)) if (c) usedClasses.add(c)
  }
  if (kitClasses.size && ![...kitClasses].some((c) => usedClasses.has(c))) {
    warnings.push('成品没有用到风格套件里的任何 CSS class：请确认它确实遵循了套件里的版式，而不是重新设计了一套。')
  }
  const tplClasses = new Set()
  for (const m of (style.templateHtml || style.referenceHtml).matchAll(/\bclass\s*=\s*["']([^"']*)["']/gi)) {
    for (const c of m[1].split(/\s+/)) if (c) tplClasses.add(c)
  }
  if (tplClasses.size && ![...tplClasses].some((c) => usedClasses.has(c))) {
    warnings.push('成品没有复用模板/参考样张里的任何 class：结构可能与用户定义的风格版式不一致。')
  }

  if (errors.length) {
    throw new Error(
      `风格校验未通过（${style.name}），文件未修改：\n- ${errors.join('\n- ')}\n请修正后再次调用 style_engine action: finalize。`,
    )
  }

  const out = injectKit(html, style.kitCss)
  writeFileSync(p, out, 'utf8')
  return {
    ok: true,
    path: p,
    style: { id: style.id, name: style.name },
    warnings,
    bytes: Buffer.byteLength(out, 'utf8'),
    cssBytes: Buffer.byteLength(style.kitCss, 'utf8'),
  }
}
