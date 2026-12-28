// 风格引擎 · 浏览器半边
// - 在侧栏加「风格引擎」入口，主区域加载 /style-engine/ 管理页面
// - 把 DSH 的明暗配色转发给插件页面
// - 页面里点「用此风格生成 / 生成风格套件」时，开一个新对话并把草稿填进输入框（不自动发送）
window.__ModuleLoader__.load({
  id: 'dsh-style-engine',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement
    const PANEL = 'style-engine'
    const SRC = '/style-engine/'

    // 侧栏图标：一张带版式分栏的页面
    function EngineIcon(props) {
      const s = (props && props.size) || 18
      return h(
        'svg',
        {
          width: s,
          height: s,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.5,
          strokeLinejoin: 'round',
          strokeLinecap: 'round',
        },
        h('rect', { x: 3, y: 3, width: 18, height: 18, rx: 3 }),
        h('path', { d: 'M3 9h18' }),
        h('path', { d: 'M9 9v12' }),
        h('path', { d: 'M12 13h6' }),
        h('path', { d: 'M12 16.5h4' })
      )
    }

    function apply(ctx) {
      const frames = new Set()
      let scheme = 'light'
      const postScheme = (frame) => {
        if (frame && frame.contentWindow) {
          frame.contentWindow.postMessage({ type: 'style-engine:scheme', scheme }, location.origin)
        }
      }

      ctx.inject(['theme'], (c) => {
        const push = (snap) => {
          scheme = (snap && snap.active && snap.active.colorScheme) || 'light'
          frames.forEach(postScheme)
        }
        push(c.theme.getTheme())
        c.on('theme/change', push)
      })

      function Panel() {
        const ref = React.useRef(null)
        React.useEffect(() => {
          const frame = ref.current
          if (frame) frames.add(frame)
          function onMessage(e) {
            const current = ref.current
            if (!current || e.source !== current.contentWindow || e.origin !== location.origin) return
            const m = e.data
            if (!m || m.type !== 'style-engine:start' || typeof m.prompt !== 'string') return
            try {
              ctx.uiWorkspace.startSession(undefined, { prompt: m.prompt, whenDraftExists: 'replace' })
            } catch (err) {
              console.error('[style-engine] 开新对话失败', err)
              current.contentWindow.postMessage(
                { type: 'style-engine:start-failed', message: String((err && err.message) || err) },
                location.origin
              )
            }
          }
          addEventListener('message', onMessage)
          return () => {
            removeEventListener('message', onMessage)
            if (frame) frames.delete(frame)
          }
        }, [])
        return h('iframe', {
          ref,
          src: SRC,
          title: '风格引擎',
          allow: 'fullscreen',
          onLoad: (e) => postScheme(e.currentTarget),
          style: { width: '100%', height: '100%', border: 0, display: 'block' },
        })
      }

      ctx.slots.inject('sidebar.panellist', () =>
        ctx.slots.register({ name: 'sidebar.panellist', id: PANEL, order: 7, label: '风格引擎' }, EngineIcon)
      )
      ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL }, Panel))
    }

    return { isPlugin: true, inject: ['slots', 'uiWorkspace'], apply }
  },
})
