(function () {
  'use strict'

  var API = '/style-engine/api'
  var $ = function (id) {
    return document.getElementById(id)
  }

  document.documentElement.dataset.scheme = window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light'

  var state = {
    styles: [],
    activeId: '',
    selectedId: null,
    detail: null,
    dirty: false,
    saving: false,
    tab: 'define',
    previewSource: 'template',
    fileTarget: null,
    toastTimer: null,
  }

  function toast(message, isError) {
    var el = $('toast')
    if (!el) return
    el.textContent = message
    el.classList.toggle('is-error', !!isError)
    el.hidden = false
    clearTimeout(state.toastTimer)
    state.toastTimer = setTimeout(
      function () {
        el.hidden = true
      },
      isError ? 5600 : 3600
    )
  }

  async function api(path, options) {
    options = options || {}
    var init = {
      method: options.method || 'GET',
      credentials: 'same-origin',
      headers: {},
    }
    if (options.body !== undefined) {
      init.headers['content-type'] = 'application/json'
      init.body = JSON.stringify(options.body)
    }
    var res = await fetch(API + path, init)
    var data = null
    try {
      data = await res.json()
    } catch (e) {
      data = null
    }
    if (!res.ok || !data || data.ok === false) {
      var message = (data && data.error) || '请求失败（' + res.status + '）'
      var err = new Error(message)
      err.status = res.status
      throw err
    }
    return data
  }

  function setDirty(value) {
    state.dirty = !!value
    var flag = $('dirtyFlag')
    if (flag) flag.hidden = !state.dirty
  }

  function renderActiveChip() {
    var el = $('activeChip')
    if (!el) return
    var active = state.styles.find(function (s) {
      return s.id === state.activeId
    })
    el.textContent = active ? '默认风格：' + active.name : '默认风格：未设置'
  }

  function renderList() {
    var list = $('styleList')
    if (!list) return
    list.innerHTML = ''
    if (!state.styles.length) {
      var empty = document.createElement('div')
      empty.className = 'style-list-empty'
      empty.textContent = '还没有风格。点上方「＋ 新建风格」开始。'
      list.appendChild(empty)
      return
    }
    state.styles.forEach(function (s) {
      var btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'style-item' + (s.id === state.selectedId ? ' is-selected' : '')
      btn.dataset.id = s.id

      var top = document.createElement('div')
      top.className = 'style-item-top'
      var dot = document.createElement('span')
      dot.className = 'dot ' + (s.compiled ? (s.kitStale ? 'is-stale' : 'is-ready') : 'is-draft')
      dot.title = s.compiled ? (s.kitStale ? '套件待重编译' : '已编译，可生成') : '待编译'
      var name = document.createElement('span')
      name.className = 'style-item-name'
      name.textContent = s.name
      top.appendChild(dot)
      top.appendChild(name)
      if (s.active) {
        var activeTag = document.createElement('span')
        activeTag.className = 'mini-tag is-active'
        activeTag.textContent = '默认'
        top.appendChild(activeTag)
      }
      btn.appendChild(top)

      var meta = document.createElement('div')
      meta.className = 'style-item-meta'
      var status = document.createElement('span')
      status.textContent = s.compiled ? (s.kitStale ? '套件待重编译' : '已编译') : '待编译'
      meta.appendChild(status)
      var sources = []
      if (s.brief && s.brief.trim()) sources.push('描述')
      if (s.hasExplicitCss) sources.push('CSS')
      if (s.hasTemplate) sources.push('模板')
      if (s.hasReference) sources.push('参考')
      if (sources.length) {
        var sep = document.createElement('span')
        sep.textContent = '·'
        meta.appendChild(sep)
        var source = document.createElement('span')
        source.textContent = sources.join(' + ')
        meta.appendChild(source)
      }
      btn.appendChild(meta)
      btn.addEventListener('click', function () {
        selectStyle(s.id)
      })
      list.appendChild(btn)
    })
  }

  function confirmDiscard() {
    if (!state.dirty) return true
    return window.confirm('当前修改尚未保存，仍要离开吗？')
  }

  function showEmpty() {
    state.detail = null
    state.selectedId = null
    state.previewSource = 'template'
    state.tab = 'define'
    setDirty(false)
    $('emptyView').hidden = false
    $('editorView').hidden = true
    renderList()
  }

  async function refreshState() {
    var data = await api('/state')
    state.styles = data.styles || []
    state.activeId = data.activeId || ''
    renderList()
    renderActiveChip()
  }

  function fillForm(style) {
    $('fName').value = style.name || ''
    $('fBrief').value = style.brief || ''
    $('fRules').value = style.rules || ''
    $('fCss').value = style.inputCss || ''
    $('fTemplate').value = style.templateHtml || ''
    $('fReference').value = style.referenceHtml || ''
  }

  function collectForm() {
    return {
      name: $('fName').value.trim(),
      brief: $('fBrief').value,
      rules: $('fRules').value,
      css: $('fCss').value,
      templateHtml: $('fTemplate').value,
      referenceHtml: $('fReference').value,
    }
  }

  function addBadge(text, cls) {
    var row = $('badgeRow')
    var b = document.createElement('span')
    b.className = 'badge' + (cls ? ' ' + cls : '')
    b.textContent = text
    row.appendChild(b)
  }

  function isActiveStyle() {
    return !!(state.detail && state.detail.id === state.activeId)
  }

  function renderHeaderBadges() {
    var d = state.detail
    if (!d) return
    var badges = $('badgeRow')
    badges.innerHTML = ''
    if (!d.compiled) addBadge('待编译 · 尚不可生成', 'warn')
    else if (d.kitStale) addBadge('已编译 · 套件待重编译', 'warn')
    else addBadge('已编译 · 可生成', 'ok')
    if (isActiveStyle()) addBadge('当前默认风格', 'accent')
    if (d.brief && d.brief.trim()) addBadge('自然语言描述')
    if (d.rules && d.rules.trim()) addBadge('使用规则')
    if (d.hasExplicitCss) addBadge('额外 CSS')
    if (d.hasTemplate) addBadge('HTML 模板')
    if (d.hasReference) addBadge('参考 HTML')
  }

  function renderBanner() {
    var d = state.detail
    var banner = $('compiledBanner')
    var text = $('bannerText')
    var reBtn = $('recompileBtn')
    if (!d || !banner || !text || !reBtn) return
    var message = ''
    var showRecompile = false
    if (!d.compiled) {
      var hasAny = (d.brief && d.brief.trim()) || d.hasTemplate || d.hasReference || d.hasExplicitCss
      if (d.hasTemplate || d.hasReference) {
        message =
          '还没有可用的 kit.css：模板 / 参考里没有可提取的样式，也还没有额外 CSS。请在上方补充 CSS 后保存，或点右上角「生成风格套件」让对话中的模型整理出一套套件。'
      } else if (hasAny) {
        message =
          '这个风格目前只有自然语言描述，还没有可执行的风格套件。点右上角「生成风格套件」，在新对话里让模型把它编译成 kit.css、template.html 与 rules 后再生成成品。'
      } else {
        message =
          '这个风格还是空的：先填写描述、使用规则、额外 CSS、HTML 模板或参考 HTML；也可以点右上角「生成风格套件」让对话里的模型帮你起草。'
      }
    } else if (d.kitStale) {
      message =
        '材料在上次编译后有修改；当前 kit.css 仍是旧版本，没有被覆盖。点“重新编译套件”按模板 CSS + 参考 CSS + 额外 CSS 重新编译（会替换现有 kit.css）。'
      showRecompile = true
    }
    if (!message) {
      banner.hidden = true
      text.textContent = ''
      banner.classList.remove('is-ok')
      reBtn.hidden = true
      return
    }
    banner.hidden = false
    banner.classList.toggle('is-ok', !!(d.compiled && !d.kitStale))
    text.textContent = message
    reBtn.hidden = !showRecompile
  }

  function renderButtonsState() {
    var d = state.detail
    if (!d) return
    $('activeBtn').disabled = isActiveStyle()
    $('activeBtn').textContent = isActiveStyle() ? '已是默认风格' : '设为默认'
    $('deleteBtn').disabled = false
    $('useBtn').hidden = false
    $('useBtn').textContent = d.compiled ? (d.kitStale ? '用旧套件生成' : '用此风格生成') : '生成风格套件'
  }

  function updateHeader() {
    renderHeaderBadges()
    renderBanner()
    renderButtonsState()
  }

  function renderEditor() {
    var d = state.detail
    if (!d) return
    $('emptyView').hidden = true
    $('editorView').hidden = false
    $('styleTitle').textContent = d.name
    $('styleIdLabel').textContent = 'STYLE · ' + d.id
    fillForm(d)
    setDirty(false)
    updateHeader()
    setTab(state.tab)
  }

  function openNew() {
    if (!confirmDiscard()) return
    state.detail = null
    state.selectedId = null
    state.previewSource = 'template'
    state.tab = 'define'
    renderList()
    $('emptyView').hidden = true
    $('editorView').hidden = false
    $('styleTitle').textContent = '新建风格'
    $('styleIdLabel').textContent = 'NEW STYLE'
    $('badgeRow').innerHTML = ''
    $('compiledBanner').hidden = true
    $('bannerText').textContent = ''
    $('recompileBtn').hidden = true
    $('activeBtn').disabled = true
    $('deleteBtn').disabled = true
    $('useBtn').hidden = true
    fillForm({ name: '', brief: '', rules: '', inputCss: '', templateHtml: '', referenceHtml: '' })
    setDirty(false)
    setTab('define')
    $('fName').focus()
  }

  function setTab(tab) {
    state.tab = tab
    var isDefine = tab === 'define'
    $('tabDefine').classList.toggle('is-active', isDefine)
    $('tabPreview').classList.toggle('is-active', !isDefine)
    $('tabDefine').setAttribute('aria-selected', String(isDefine))
    $('tabPreview').setAttribute('aria-selected', String(!isDefine))
    $('paneDefine').hidden = !isDefine
    $('panePreview').hidden = isDefine
    if (!isDefine) {
      renderKit()
      renderPreview()
    }
  }

  function renderKit() {
    var d = state.detail
    var pre = $('kitPreview')
    var meta = $('kitMeta')
    if (!pre || !meta) return
    if (!d || !d.kitCss || !d.kitCss.trim()) {
      pre.textContent = '（还没有 kit.css —— 这个风格尚未编译出可执行的风格套件。）'
      meta.textContent = '尚未生成'
      return
    }
    pre.textContent = d.kitCss
    meta.textContent = (d.kitStale ? '旧版 · ' : '') + d.kitCss.length.toLocaleString() + ' 字符'
  }

  function renderPreview() {
    var d = state.detail
    var frame = $('previewFrame')
    var empty = $('previewEmpty')
    var sourceBtn = $('previewSourceBtn')
    var hint = $('previewHint')
    if (!frame || !empty) return
    if (!d || !(d.hasTemplate || d.hasReference)) {
      frame.style.visibility = 'hidden'
      empty.hidden = false
      frame.removeAttribute('src')
      if (sourceBtn) sourceBtn.hidden = true
      return
    }
    var both = d.hasTemplate && d.hasReference
    var source = state.previewSource === 'reference' && d.hasReference ? 'reference' : 'template'
    if (!d.hasTemplate) source = 'reference'
    if (sourceBtn) {
      sourceBtn.hidden = !both
      sourceBtn.textContent = source === 'reference' ? '切到 HTML 模板' : '切到参考样张'
    }
    if (hint) {
      hint.textContent =
        (source === 'reference'
          ? '当前预览：参考 HTML 样张（叠加 kit.css）。'
          : '当前预览：HTML 模板（叠加 kit.css）。') + '脚本不会运行。'
      if (d.kitStale) hint.textContent += ' kit.css 仍是旧版本，材料更新尚未重新编译。'
    }
    empty.hidden = true
    frame.style.visibility = 'visible'
    frame.src =
      '/style-engine/preview/' +
      encodeURIComponent(d.id) +
      '?source=' +
      source +
      '&t=' +
      Date.now()
  }

  async function selectStyle(id, opts) {
    opts = opts || {}
    if (!opts.force) {
      if (state.detail && state.detail.id === id) return
      if (!confirmDiscard()) return
    }
    var prevId = state.detail ? state.detail.id : null
    state.selectedId = id
    renderList()
    try {
      var data = await api('/styles/' + encodeURIComponent(id))
      state.detail = data.style
      state.selectedId = data.style.id
      state.styles = data.state.styles || state.styles
      state.activeId = data.state.activeId || state.activeId
      if (prevId !== data.style.id) state.previewSource = 'template'
      setDirty(false)
      renderList()
      renderActiveChip()
      renderEditor()
    } catch (err) {
      state.selectedId = null
      renderList()
      toast('读取风格失败：' + err.message, true)
    }
  }

  async function reloadCurrent(force) {
    if (!force && (state.saving || state.dirty)) return
    var id = state.selectedId || (state.detail ? state.detail.id : null)
    try {
      var data = await api('/state')
      state.styles = data.styles || []
      state.activeId = data.activeId || ''
      if (id && state.styles.some(function (s) { return s.id === id })) {
        var d = await api('/styles/' + encodeURIComponent(id))
        state.detail = d.style
        state.selectedId = id
        state.styles = d.state.styles || state.styles
        state.activeId = d.state.activeId || state.activeId
        setDirty(false)
        renderList()
        renderActiveChip()
        renderEditor()
      } else {
        renderList()
        renderActiveChip()
        if (!state.styles.length && !state.detail) showEmpty()
      }
    } catch (err) {
      if (force) toast('刷新失败：' + err.message, true)
    }
  }

  async function saveCurrent() {
    if (state.saving) return false
    var payload = collectForm()
    if (!payload.name) {
      toast('请先填写风格名称。', true)
      $('fName').focus()
      return false
    }
    var editingId = state.detail ? state.detail.id : null
    var expectedUpdatedAt = editingId && state.detail ? state.detail.updatedAt : undefined
    var btn = $('saveBtn')
    state.saving = true
    btn.disabled = true
    btn.textContent = '保存中…'
    try {
      var body = {
        name: payload.name,
        brief: payload.brief,
        rules: payload.rules,
        css: payload.css,
        templateHtml: payload.templateHtml,
        referenceHtml: payload.referenceHtml,
      }
      if (editingId) {
        body.id = editingId
        if (expectedUpdatedAt) body.expectedUpdatedAt = expectedUpdatedAt
      }
      var data = await api('/styles', { method: 'POST', body: body })
      state.detail = data.style
      state.selectedId = data.style.id
      state.styles = data.state.styles || []
      state.activeId = data.state.activeId || ''
      state.tab = 'define'
      setDirty(false)
      renderList()
      renderActiveChip()
      renderEditor()
      if (data.style.kitStale) {
        toast('材料已保存；已有 kit.css 仍是旧版本，未被覆盖。需要时点“重新编译套件”。')
      } else if (data.style.compiled) {
        toast('已保存，风格套件可用。')
      } else {
        toast('已保存为草稿；还没有可用的风格套件，可补充材料或生成风格套件。')
      }
      return true
    } catch (err) {
      if (err.status === 409) {
        var reload = window.confirm(
          err.message + '\n\n点击“确定”刷新并加载最新版本（会丢弃你当前未保存的修改）；取消则保留当前内容。'
        )
        if (reload) await reloadCurrent(true)
      } else {
        toast('保存失败：' + err.message, true)
      }
      return false
    } finally {
      state.saving = false
      btn.disabled = false
      btn.textContent = '保存材料'
    }
  }

  async function activateCurrent() {
    var d = state.detail
    if (!d || isActiveStyle()) return
    try {
      var data = await api('/styles/' + encodeURIComponent(d.id) + '/active', { method: 'POST' })
      state.styles = data.state.styles || []
      state.activeId = data.state.activeId || d.id
      // 只更新头部状态，不重新填表、不清除未保存的修改。
      renderList()
      renderActiveChip()
      updateHeader()
      toast('已将「' + d.name + '」设为默认风格；未保存的修改仍在表单里。')
    } catch (err) {
      toast('设置失败：' + err.message, true)
    }
  }

  async function recompileCurrent() {
    var d = state.detail
    if (!d) return
    if (state.dirty) {
      var saved = await saveCurrent()
      if (!saved) return
      d = state.detail
    }
    var ok = window.confirm('将按当前已保存的模板 CSS、参考 CSS 和额外 CSS 重新编译 kit.css，并替换现有风格套件。继续吗？')
    if (!ok) return
    try {
      var data = await api('/styles/' + encodeURIComponent(d.id) + '/recompile', {
        method: 'POST',
        body: { expectedUpdatedAt: state.detail.updatedAt },
      })
      state.detail = data.style
      state.styles = data.state.styles || state.styles
      state.activeId = data.state.activeId || state.activeId
      setDirty(false)
      renderList()
      renderActiveChip()
      renderEditor()
      if (data.style.compiled) toast('已按当前材料重新编译 kit.css。')
      else toast('材料里还没有可编译的 CSS，kit.css 为空；请补充 CSS、带样式的模板或参考稿。', true)
    } catch (err) {
      if (err.status === 409) {
        var reload = window.confirm(err.message + '\n\n是否刷新加载最新版本？')
        if (reload) await reloadCurrent(true)
      } else {
        toast('重新编译失败：' + err.message, true)
      }
    }
  }

  async function deleteCurrent() {
    var d = state.detail
    if (!d) return
    if (!window.confirm('删除风格「' + d.name + '」？该风格的档案与套件文件会从本机删除，不可恢复。')) return
    try {
      var data = await api('/styles/' + encodeURIComponent(d.id), { method: 'DELETE' })
      state.styles = data.state.styles || []
      state.activeId = data.state.activeId || ''
      state.detail = null
      state.selectedId = null
      state.previewSource = 'template'
      setDirty(false)
      renderActiveChip()
      renderList()
      toast('已删除风格「' + d.name + '」。')
      if (state.styles.length) {
        await selectStyle(state.styles[0].id, { force: true })
      } else {
        showEmpty()
      }
    } catch (err) {
      toast('删除失败：' + err.message, true)
    }
  }

  async function startFromStyle() {
    if (state.detail && state.dirty) {
      var saved = await saveCurrent()
      if (!saved) return
    }
    var d = state.detail
    if (!d) return
    if (d.compiled && d.kitStale) {
      var proceed = window.confirm('材料有更新，但风格套件还没重新编译。仍用旧的 kit.css 生成吗？点“取消”可先重新编译。')
      if (!proceed) return
    }
    var prompt
    if (d.compiled) {
      prompt = '/style-html 使用我的风格「' + d.name + '」把下面的内容排成 HTML：\n\n'
    } else {
      prompt =
        '/style-html 请先读取风格「' +
        d.name +
        '」的自然语言描述与材料，用 style_engine 的 save_kit 为它设计并保存一套完整的风格套件（kit.css、template.html、rules），然后用一份示例内容按流程 A 生成 HTML 并通过 finalize 验证。\n'
    }
    window.parent.postMessage({ type: 'style-engine:start', prompt: prompt }, location.origin)
    toast(
      d.compiled
        ? '已把草稿填进新对话的输入框，补上内容后发送即可。'
        : '已在新对话里填好“生成风格套件”的草稿，发送即可开始。'
    )
  }

  function refreshPreview() {
    if (state.dirty) toast('预览的是已保存的版本；修改后请先「保存材料」。')
    if (state.tab !== 'preview') {
      setTab('preview')
    } else {
      renderKit()
      renderPreview()
    }
  }

  function togglePreviewSource() {
    state.previewSource = state.previewSource === 'reference' ? 'template' : 'reference'
    renderPreview()
  }

  function bindEvents() {
    $('newBtn').addEventListener('click', openNew)
    $('emptyNewBtn').addEventListener('click', openNew)
    $('saveBtn').addEventListener('click', saveCurrent)
    $('activeBtn').addEventListener('click', activateCurrent)
    $('deleteBtn').addEventListener('click', deleteCurrent)
    $('useBtn').addEventListener('click', startFromStyle)
    $('recompileBtn').addEventListener('click', recompileCurrent)
    $('refreshPreview').addEventListener('click', refreshPreview)
    $('previewSourceBtn').addEventListener('click', togglePreviewSource)
    $('tabDefine').addEventListener('click', function () {
      setTab('define')
    })
    $('tabPreview').addEventListener('click', function () {
      if (state.dirty) toast('预览的是已保存的版本；修改后请先「保存材料」。')
      setTab('preview')
    })

    ;['fName', 'fBrief', 'fRules', 'fCss', 'fTemplate', 'fReference'].forEach(function (id) {
      $(id).addEventListener('input', function () {
        setDirty(true)
      })
    })

    document.querySelectorAll('[data-file]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var target = btn.getAttribute('data-target')
        var kind = btn.getAttribute('data-file')
        state.fileTarget = target
        var picker = $('filePicker')
        picker.accept = kind === 'css' ? '.css,text/css' : '.html,.htm,text/html'
        picker.value = ''
        picker.click()
      })
    })

    $('filePicker').addEventListener('change', async function (e) {
      var file = e.target.files && e.target.files[0]
      var target = state.fileTarget
      e.target.value = ''
      if (!file || !target) return
      if (file.size > 4 * 1024 * 1024) {
        toast('文件超过 4MB，请精简后再上传。', true)
        return
      }
      try {
        var text = await file.text()
        var el = $(target)
        if (!el) return
        el.value = text
        setDirty(true)
        toast('已载入 ' + file.name + '，点「保存材料」后生效。')
      } catch (err) {
        toast('读取文件失败：' + (err && err.message ? err.message : String(err)), true)
      }
    })
  }

  window.addEventListener('message', function (e) {
    if (e.origin !== location.origin) return
    var m = e.data
    if (!m || !m.type) return
    if (m.type === 'style-engine:scheme' && (m.scheme === 'dark' || m.scheme === 'light')) {
      document.documentElement.dataset.scheme = m.scheme
    } else if (m.type === 'style-engine:start-failed') {
      toast('打开新对话失败：' + m.message, true)
    }
  })

  // 从对话或其他窗口回到本页时，在无未保存修改的前提下自动拉取最新数据（例如模型刚编译了风格套件）。
  window.addEventListener('focus', function () {
    if (!state.saving && !state.dirty) reloadCurrent(false)
  })

  async function init() {
    bindEvents()
    try {
      await refreshState()
      if (state.styles.length) {
        await selectStyle(state.styles[0].id, { force: true })
      } else {
        showEmpty()
      }
    } catch (err) {
      showEmpty()
      toast('加载失败：' + (err && err.message ? err.message : String(err)), true)
    }
  }

  init()
})()
