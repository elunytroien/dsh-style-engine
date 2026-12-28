import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  compileInputs,
  deleteStyle,
  finalizeHtml,
  getActiveId,
  getStyle,
  getStyleByRef,
  listStyleSummaries,
  previewDocument,
  recompileStyle,
  resolveStyle,
  saveKit,
  saveStyle,
  setActive,
  stripStyleTags,
} from '../lib/core.js'

const TMP = mkdtempSync(join(tmpdir(), 'style-engine-test-'))
process.env.STYLE_ENGINE_HOME = TMP
test.after(() => rmSync(TMP, { recursive: true, force: true }))

const TEMPLATE = `<!doctype html>
<html><head><meta charset="utf-8"><style>
:root{--ink:#123456;--accent:#ff5500;--paper:#faf7f0}
body{margin:0;font-family:Georgia,serif;color:var(--ink);background:var(--paper)}
.hero{padding:48px;border-bottom:1px solid #d8d2c4}
.hero h1{font-size:48px;letter-spacing:-.02em}
.btn{display:inline-block;background:var(--accent);color:#fff;border-radius:6px}
</style></head><body><main class="hero"><h1 class="title">标题占位</h1><p>正文占位</p><a class="btn">按钮</a></main></body></html>`

const REFERENCE = `<!doctype html><html><head><style>
.card{background:#ffffff;color:#123456;border-radius:4px}
.quote{font-style:italic;color:#666666}
</style></head><body><article class="card"><blockquote class="quote">样张内容</blockquote></article></body></html>`

const OUT = join(TMP, 'out')
function writeOut(name, html) {
  const p = join(OUT, name)
  writeFileSync(p, html, 'utf8')
  return p
}
import { mkdirSync } from 'node:fs'
mkdirSync(OUT, { recursive: true })

test('stripStyleTags 提取并移除 <style> 块', () => {
  const r = stripStyleTags('<p>a</p><style>.x{color:red}</style><style media="print">.y{}</style>')
  assert.equal(r.html.includes('<style'), false)
  assert.match(r.css, /\.x\{color:red\}/)
  assert.match(r.css, /\.y\{\}/)
})

test('compileInputs 组合模板 + 参考 + 显式 CSS，样式顺序正确', () => {
  const r = compileInputs({ templateHtml: TEMPLATE, referenceHtml: REFERENCE, css: '.footer{color:#222222}' })
  assert.ok(r.kitCss.indexOf('.hero') >= 0)
  assert.ok(r.kitCss.indexOf('.card') > r.kitCss.indexOf('.hero'))
  assert.ok(r.kitCss.indexOf('.footer') > r.kitCss.indexOf('.card'))
  assert.equal(r.templateHtml.includes('<style'), false)
  assert.equal(r.referenceHtml.includes('<style'), false)
})

test('saveStyle: 三种方式组合成一个风格档案并自动编译', () => {
  const style = saveStyle({
    name: '组合风格',
    brief: '保持大留白，标题要有社论气质；不要渐变色。',
    css: '.footer{color:#222222;padding:24px}',
    templateHtml: TEMPLATE,
    referenceHtml: REFERENCE,
  })
  assert.equal(style.compiled, true)
  assert.equal(style.name, '组合风格')
  assert.match(style.brief, /大留白/)
  assert.equal(style.hasTemplate, true)
  assert.equal(style.hasReference, true)
  assert.equal(style.hasExplicitCss, true)
  assert.ok(style.kitCss.includes('.hero'))
  assert.ok(style.kitCss.includes('.card'))
  assert.ok(style.kitCss.includes('.footer'))
  assert.equal(style.templateHtml.includes('<style'), false)
  assert.equal(style.referenceHtml.includes('<style'), false)
  assert.equal(getActiveId(), style.id)
  assert.ok(style.id.match(/^[a-z0-9-]+$/))
})

test('finalizeHtml 注入唯一 kit 样式块并允许重复执行', () => {
  const style = getStyleByRef('组合风格')
  const file = writeOut('ok.html', `<!doctype html><html><head><title>成品</title></head><body>
    <main class="hero"><h1 class="title">真实标题</h1><p style="color:var(--ink)">正文</p>
    <a class="btn" style="color:#ffffff">按钮</a></main>
    <article class="card"><p class="quote" style="color:#666666">引语</p></article>
    <footer class="footer">页脚</footer></body></html>`)
  const r1 = finalizeHtml(file, '组合风格')
  assert.equal(r1.ok, true)
  const html1 = readFileSync(file, 'utf8')
  assert.equal((html1.match(/data-style-kit/g) || []).length, 1)
  assert.ok(html1.includes(style.kitCss.trim()))
  const r2 = finalizeHtml(file, style.id)
  assert.equal(r2.ok, true)
  const html2 = readFileSync(file, 'utf8')
  assert.equal((html2.match(/<style data-style-kit>/g) || []).length, 1)
  assert.equal(html2.includes('真实标题'), true)
})

test('finalizeHtml 拦截额外 <style> 与越界颜色且不改写文件', () => {
  const file = writeOut('bad.html', `<!doctype html><html><head><style>.mine{color:#ff0000}</style></head>
    <body><main class="hero" style="color:#abcdef;background:rgb(1,2,3)">x</main></body></html>`)
  const before = readFileSync(file, 'utf8')
  assert.throws(
    () => finalizeHtml(file, '组合风格'),
    (err) => /额外的 <style>|不属于风格套件/.test(err.message) && /#abcdef/.test(err.message) && /rgb\(1,2,3\)/.test(err.message)
  )
  assert.equal(readFileSync(file, 'utf8'), before)
})

test('表单更新：只改名称/描述时保留已有 kit.css', () => {
  const before = getStyleByRef('组合风格')
  const after = saveStyle({
    id: before.id,
    name: '组合风格·改名',
    brief: '新的说明',
    css: before.inputCss,
    templateHtml: before.templateHtml,
    referenceHtml: before.referenceHtml,
  })
  assert.equal(after.name, '组合风格·改名')
  assert.equal(after.brief, '新的说明')
  assert.equal(after.kitCss, before.kitCss)
})

test('表单更新：保存材料不覆盖已有 kit，显式重新编译后才替换套件', () => {
  const created = saveStyle({
    name: '更新保留测试',
    brief: '初版描述',
    css: '.explicit-old{color:#777777}',
    templateHtml: '<!doctype html><html><head><style>.tpl{color:#111111}</style></head><body><div class="tpl">x</div></body></html>',
    referenceHtml: '<!doctype html><html><head><style>.ref{color:#222222}</style></head><body><div class="ref">y</div></body></html>',
  })
  assert.ok(created.kitCss.indexOf('.tpl') >= 0 && created.kitCss.indexOf('.ref') >= 0)
  const oldKit = created.kitCss
  const editedCss = saveStyle({
    id: created.id,
    name: created.name,
    brief: created.brief,
    css: '.explicit-new{color:#888888}',
    templateHtml: created.templateHtml,
    referenceHtml: created.referenceHtml,
    expectedUpdatedAt: created.updatedAt,
  })
  assert.equal(editedCss.kitCss, oldKit)
  assert.equal(editedCss.kitStale, true)
  assert.equal(editedCss.inputCss, '.explicit-new{color:#888888}')
  const recompiled = recompileStyle(created.id)
  assert.ok(recompiled.kitCss.indexOf('.tpl') >= 0)
  assert.ok(recompiled.kitCss.indexOf('.ref') >= 0)
  assert.ok(recompiled.kitCss.indexOf('.explicit-new') >= 0)
  assert.equal(recompiled.kitCss.indexOf('.explicit-old'), -1)
  assert.equal(recompiled.kitStale, false)

  const editedTemplate = saveStyle({
    id: created.id,
    name: created.name,
    brief: created.brief,
    css: recompiled.inputCss,
    templateHtml: recompiled.templateHtml.replace('>x<', '>edited<'),
    referenceHtml: recompiled.referenceHtml,
    expectedUpdatedAt: recompiled.updatedAt,
  })
  assert.equal(editedTemplate.kitStale, true)
  assert.ok(editedTemplate.templateHtml.includes('>edited<'))
  const recompiled2 = recompileStyle(created.id)
  assert.ok(recompiled2.kitCss.indexOf('.tpl') >= 0)
  assert.ok(recompiled2.kitCss.indexOf('.ref') >= 0)
  assert.equal(recompiled2.kitStale, false)
})

test('saveKit 只给模板时不覆盖已有套件；编辑材料也不覆盖手动套件', () => {
  const s = saveStyle({ name: '手动套件保护', brief: '描述' })
  const kit1 = saveKit({
    style: s.id,
    css: '.manual{color:#111111;padding:24px}',
    templateHtml: '<!doctype html><html><head></head><body><div class="manual">x</div></body></html>',
    rules: '只用套件里的 class',
  })
  assert.ok(kit1.kitCss.includes('.manual'))
  assert.equal(kit1.kitSource, 'manual')

  const kit2 = saveKit({
    style: s.id,
    templateHtml: '<!doctype html><html><head></head><body><div class="manual">edited</div></body></html>',
  })
  assert.equal(kit2.kitCss, kit1.kitCss)
  assert.equal(kit2.kitSource, 'manual')

  const edited = saveStyle({
    id: s.id,
    name: s.name,
    brief: s.brief,
    css: '.extra{color:#222222}',
    templateHtml: kit2.templateHtml,
    referenceHtml: kit2.referenceHtml,
    expectedUpdatedAt: kit2.updatedAt,
  })
  assert.equal(edited.kitCss, kit1.kitCss)
  assert.equal(edited.kitStale, true)
})

test('expectedUpdatedAt 冲突时拒绝保存', () => {
  const s = saveStyle({ name: '并发冲突测试', brief: 'v1' })
  assert.throws(
    () => saveStyle({ id: s.id, name: s.name, brief: 'v2', expectedUpdatedAt: '1999-01-01T00:00:00.000Z' }),
    /其他会话里已被更新/
  )
})

test('只有参考 HTML 的风格也能编译出套件', () => {
  const s = saveStyle({ name: '参考风格', referenceHtml: REFERENCE })
  assert.equal(s.compiled, true)
  assert.ok(s.kitCss.includes('.card'))
  assert.equal(s.referenceHtml.includes('<style'), false)
  assert.ok(previewDocument(s.id).includes('.card'))
})

test('只有自然语言描述时未编译，saveKit 后可生成并校验', () => {
  const s = saveStyle({ name: '只有描述', brief: '高对比黑白排版，无圆角，宽栏网格' })
  assert.equal(s.compiled, false)
  assert.equal(previewDocument(s.id), null)
  const file0 = writeOut('draft.html', '<!doctype html><html><body><div class="wrap">x</div></body></html>')
  assert.throws(() => finalizeHtml(file0, s.id), /还没有可用的 CSS 套件/)

  const kit = saveKit({
    style: s.id,
    css: ':root{--ink:#111111;--paper:#ffffff}.wrap{max-width:960px;margin:0 auto;color:var(--ink);background:var(--paper)}',
    templateHtml: '<!doctype html><html><head><meta charset="utf-8"></head><body><div class="wrap"><h1>标题</h1><p>正文</p></div></body></html>',
    rules: '只用简单黑白色；不要装饰线条；留白充足。',
  })
  assert.equal(kit.compiled, true)
  assert.match(kit.rules, /黑白色/)
  assert.equal(kit.kitCss.includes('.wrap'), true)
  assert.equal(previewDocument(kit.id).includes('data-style-kit'), true)
  const r = finalizeHtml(file0, s.id)
  assert.equal(r.ok, true)
  assert.ok(readFileSync(file0, 'utf8').includes(':root{--ink:#111111'))
})

test('saveKit 把模板里的 <style> 并入 kit.css', () => {
  const s = saveStyle({ name: '补充套件', brief: 'x' })
  const kit = saveKit({
    style: s.id,
    templateHtml: '<!doctype html><html><head><style>.box{color:#334455}</style></head><body><div class="box">x</div></body></html>',
  })
  assert.equal(kit.compiled, true)
  assert.ok(kit.kitCss.includes('.box'))
  assert.equal(kit.templateHtml.includes('<style'), false)
})

test('activate / delete / list 状态正确', () => {
  const all = listStyleSummaries()
  assert.ok(all.length >= 4)
  const target = all.find((x) => x.name === '参考风格')
  setActive(target.id)
  assert.equal(getActiveId(), target.id)
  assert.equal(resolveStyle('').id, target.id)
  const removed = deleteStyle(target.id)
  assert.equal(removed.id, target.id)
  assert.notEqual(getActiveId(), target.id)
  assert.equal(getStyle(target.id), null)
  const still = listStyleSummaries().find((x) => x.id === target.id)
  assert.equal(still, undefined)
})

test('finalizeHtml 拒绝相对路径', () => {
  assert.throws(() => finalizeHtml('relative.html', '组合风格·改名'), /绝对路径/)
})

test('finalizeHtml 拦截成品新引入的外部样式表', () => {
  const file = writeOut(
    'foreign-link.html',
    '<!doctype html><html><head><link rel="stylesheet" href="https://cdn.example.com/other.css"></head><body><main class="hero">x</main></body></html>'
  )
  assert.throws(() => finalizeHtml(file, '组合风格·改名'), /风格材料之外的样式表/)
})

test('finalizeHtml 颜色等价(color vs hex)与示例代码、data-* 属性不误报', () => {
  const file = writeOut(
    'color-equal.html',
    `<!doctype html><html><head></head><body>
      <main class="hero" style="color: rgb(255, 255, 255)" data-color="#ff0000">
        <pre><code><div style="color:#ff0000">示例代码里的颜色不算正文样式</div></code></pre>
      </main></body></html>`
  )
  const r = finalizeHtml(file, '组合风格·改名')
  assert.equal(r.ok, true)
})

test('finalizeHtml 拦截无引号外链、preload as=style 与新增脚本', () => {
  const linkFile = writeOut(
    'unquoted-link.html',
    '<!doctype html><html><head><link rel=stylesheet href=https://cdn.example.com/a.css></head><body><main class="hero">x</main></body></html>'
  )
  assert.throws(() => finalizeHtml(linkFile, '组合风格·改名'), /风格材料之外的样式表/)

  const preloadFile = writeOut(
    'preload-style.html',
    '<!doctype html><html><head><link rel="preload" as="style" href="https://cdn.example.com/b.css"></head><body><main class="hero">x</main></body></html>'
  )
  assert.throws(() => finalizeHtml(preloadFile, '组合风格·改名'), /风格材料之外的样式表/)

  const scriptFile = writeOut(
    'script.html',
    '<!doctype html><html><head></head><body><main class="hero">x</main><script>document.body.style.background="#ff0000"</script></body></html>'
  )
  assert.throws(() => finalizeHtml(scriptFile, '组合风格·改名'), /风格材料之外的 <script>/)
})
