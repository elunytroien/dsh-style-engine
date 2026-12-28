// 给模型用的 style_engine 工具：管理用户自定义的 HTML 风格档案、保存编译好的风格套件、
// 并把风格套件注入/校验生成的 HTML。风格不由插件内置，全部来自用户定义的数据。
import {
  deleteStyle,
  finalizeHtml,
  getStyleByRef,
  listStyleSummaries,
  saveKit,
  saveStyle,
  setActive,
  styleState,
} from './core.js'

const text = (value) => [{ type: 'text', text: value }]

const PARAMS = {
  type: 'object',
  additionalProperties: false,
  required: ['action'],
  properties: {
    action: {
      type: 'string',
      enum: ['list', 'get', 'save', 'save_kit', 'activate', 'finalize', 'delete'],
      description:
        'list：列出所有风格；get：读取一个风格的信息与文件路径；save：新建/更新风格档案（可含 CSS、HTML 模板、参考 HTML、自然语言描述）；save_kit：写入编译好的 kit.css / 模板 / 规则；activate：设为当前风格；finalize：给 HTML 注入风格套件并校验；delete：删除风格。',
    },
    style: {
      type: 'string',
      description: '风格 id 或名称。get/activate/save_kit/finalize/delete 可填；省略时使用当前激活风格（save_kit/get/delete 建议明确指定）。',
    },
    id: { type: 'string', description: 'save 更新已有风格时填它；新建时不要填。' },
    name: { type: 'string', description: '风格名称。save 新建时必填。' },
    brief: { type: 'string', description: '自然语言风格描述/注意事项（可与其他材料同时提供）。' },
    css: {
      type: 'string',
      description:
        'save：用户额外提供的 CSS；save_kit：模型编译出的完整风格套件 CSS（kit.css）。save_kit 会用它替换现有 kit.css。',
    },
    templateHtml: {
      type: 'string',
      description: 'HTML 模板来源（骨架/占位）。里面的 <style> 会被自动提取到风格套件。',
    },
    referenceHtml: {
      type: 'string',
      description: '已经按目标风格排版好的参考 HTML 文件内容。可以和模板、CSS、自然语言描述同时提供。',
    },
    templatePath: { type: 'string', description: 'HTML 模板文件的绝对路径（save 时可用，避免把大段 HTML 塞进参数）。' },
    referencePath: { type: 'string', description: '参考 HTML 文件的绝对路径（save 时可用）。' },
    cssPath: { type: 'string', description: 'CSS 文件的绝对路径（save 时可用）。' },
    rules: { type: 'string', description: 'save_kit 时的风格使用规则（Markdown）；save 时也可直接提供。' },
    recompile: {
      type: 'boolean',
      description:
        'save 更新已有风格时是否按当前模板/参考/额外 CSS 立即重新编译 kit.css（默认 false：保留现有套件，只标记 kitStale）。新建或还没有套件时会自动编译。',
    },
    path: { type: 'string', description: 'finalize：要套用风格并校验的 HTML 文件绝对路径。' },
  },
}

function summaryText(style) {
  const sources = []
  if (style.brief.trim()) sources.push('描述')
  if (style.hasExplicitCss) sources.push('CSS')
  if (style.hasTemplate) sources.push('模板')
  if (style.hasReference) sources.push('参考 HTML')
  const stateText = style.compiled ? (style.kitStale ? ' 已编译（套件待重编译）' : ' 已编译') : ' 待编译'
  return `「${style.name}」(${style.id})${stateText} · 来源：${sources.join(' + ') || '无'}${style.active ? ' · 当前默认' : ''}`
}

export const styleEngineTool = {
  name: 'style_engine',
  description:
    '管理用户自定义的 HTML 排版风格（风格档案与风格套件），并按所选风格注入/校验 HTML。风格由用户通过 CSS、HTML 模板、已排版的参考 HTML 和自然语言描述（可同时组合）定义，不内置任何审美风格。生成 HTML 前用 get/save 获取风格；自然语言描述需要先编译成具体风格套件时用 save_kit；交付前必须用 finalize 注入风格套件并通过校验。',
  parameters: PARAMS,
  timeoutMs: 120_000,
  output: {
    schema: { type: 'object' },
    render: (_args, value) => text(value && typeof value.text === 'string' ? value.text : JSON.stringify(value)),
  },
  async execute(args) {
    const action = args.action

    if (action === 'list') {
      const state = styleState()
      const styles = state.styles
      const lines = styles.length
        ? styles.map((s) => `- ${summaryText(s)}`).join('\n')
        : '（还没有任何风格档案。请用户在侧栏「风格引擎」新建，或用 style_engine save 创建。）'
      return {
        ok: true,
        action,
        activeId: state.activeId,
        styles,
        text: `风格档案（${styles.length} 个）：\n${lines}`,
      }
    }

    if (action === 'get') {
      const style = getStyleByRef(args.style || '')
      return {
        ok: true,
        action,
        style: {
          id: style.id,
          name: style.name,
          brief: style.brief,
          compiled: style.compiled,
          hasTemplate: style.hasTemplate,
          hasReference: style.hasReference,
          hasExplicitCss: style.hasExplicitCss,
          kitStale: style.kitStale,
          kitSource: style.kitSource,
          updatedAt: style.updatedAt,
        },
        paths: style.paths,
        rules: style.rules,
        text: [
          `风格：${summaryText({ ...style, active: false })}`,
          style.brief.trim() ? `自然语言描述：\n${style.brief.trim()}` : '自然语言描述：（空）',
          style.rules.trim() ? `使用规则（rules.md）：\n${style.rules.trim()}` : '使用规则：（空）',
          style.kitStale
            ? '注意：材料在上次编译后被修改过，当前 kit.css 仍是旧版本（kitStale=true）。如需让新材料生效，先用 save_kit 更新套件（或在 save 时传 recompile:true）。'
            : '',
          `文件路径（用 read 工具读取；生成前至少读 brief/rules（有内容时）与模板或参考 HTML，不要照抄样张内容）：`,
          `- kit.css：${style.paths.kitCss}`,
          `- template.html：${style.paths.templateHtml}${style.hasTemplate ? '' : '（不存在）'}`,
          `- reference.html：${style.paths.referenceHtml}${style.hasReference ? '' : '（不存在）'}`,
          `- brief.md：${style.paths.brief}`,
          `- rules.md：${style.paths.rules}`,
          style.compiled
            ? '该风格已编译出风格套件，可以按流程生成 HTML 并调用 finalize。'
            : '该风格尚未编译出 kit.css：先用 save_kit 把描述/材料编译成完整的 kit.css、template.html、rules，再生成成品。',
        ].filter(Boolean).join('\n\n'),
      }
    }

    if (action === 'save') {
      const style = saveStyle({
        id: args.id || undefined,
        name: args.name,
        brief: args.brief,
        css: args.css,
        templateHtml: args.templateHtml,
        referenceHtml: args.referenceHtml,
        cssPath: args.cssPath,
        templatePath: args.templatePath,
        referencePath: args.referencePath,
        rules: args.rules,
        recompile: args.recompile === true,
      })
      return {
        ok: true,
        action,
        style: {
          id: style.id,
          name: style.name,
          compiled: style.compiled,
          hasTemplate: style.hasTemplate,
          hasReference: style.hasReference,
          hasExplicitCss: style.hasExplicitCss,
          kitStale: style.kitStale,
          kitSource: style.kitSource,
        },
        paths: style.paths,
        text: [
          `已保存风格 ${summaryText({ ...style, active: false })}。`,
          style.compiled
            ? style.kitStale
              ? '材料已保存，但已有 kit.css 未被覆盖（kitStale=true）。要让新材料生效：用 save_kit 写入完整的新套件（save_kit 的 css 会替换 kit.css），或再次 save 并传 recompile:true 按模板/参考/额外 CSS 重新编译。'
              : '已编译出 kit.css。生成 HTML 时读取模板/参考与规则，成品交付前调用 finalize。'
            : '尚未提取到 CSS：该风格只有描述或材料不含样式。可以用 save_kit 根据描述编译一套风格套件（kit.css + template.html + rules），或在侧栏补充 CSS。',
        ].join(' '),
      }
    }

    if (action === 'save_kit') {
      if (args.css === undefined && args.templateHtml === undefined && args.rules === undefined) {
        throw new Error('save_kit 至少需要 css、templateHtml、rules 之一')
      }
      const style = saveKit({
        style: args.style || args.id || '',
        css: args.css,
        templateHtml: args.templateHtml,
        rules: args.rules,
      })
      return {
        ok: true,
        action,
        style: { id: style.id, name: style.name, compiled: style.compiled },
        paths: style.paths,
        text: style.compiled
          ? `已写入风格「${style.name}」的风格套件（kit.css ${style.kitCss.length} 字符${style.hasTemplate ? '，模板已更新' : ''}）。现在可以按流程生成 HTML 并调用 finalize。`
          : `已保存，但 kit.css 仍为空：请提供完整的 css（含颜色、字体、版式与组件 class）。`,
      }
    }

    if (action === 'activate') {
      const style = setActive(args.style || '')
      return {
        ok: true,
        action,
        activeId: style.id,
        text: `已把「${style.name}」设为当前默认风格。`,
      }
    }

    if (action === 'finalize') {
      const result = finalizeHtml(args.path || '', args.style || '')
      const warnings = result.warnings.length
        ? `\n警告（请自行复核）：\n- ${result.warnings.join('\n- ')}`
        : ''
      return {
        ...result,
        action,
        text: `已把风格「${result.style.name}」的套件注入 ${result.path}（${result.bytes} 字节，kit.css ${result.cssBytes} 字节）并通过校验。${warnings}`,
      }
    }

    if (action === 'delete') {
      const removed = deleteStyle(args.style || '')
      return {
        ok: true,
        action,
        removed,
        text: `已删除风格「${removed.name}」。`,
      }
    }

    throw new Error(`未知 action：${action}`)
  },
}

export const TOOLS = [styleEngineTool]
