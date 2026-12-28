---
name: style-html
description: 根据用户自定义的 HTML 风格档案生成 HTML。用户说“用我的某套风格排版 / 按我定义的风格生成 HTML / 把这篇文章排成网页”，或要新建、修改、编译风格（自然语言描述、CSS、HTML 模板、参考 HTML 文件）时使用。风格不内置，全部来自 style_engine 风格档案。
---

# 风格驱动 HTML 生成

这个插件不内置任何视觉风格。颜色、字体、间距、版式与组件规则全部来自用户的风格档案：`kit.css`（锁定的风格套件）、`template.html`（骨架）或 `reference.html`（已排版样张）、`brief.md`（自然语言描述）和 `rules.md`（使用规则）。**必须按照所选风格档案执行，不得套用内置模板或自由发明新风格。**

## 工具：`style_engine`

所有风格管理都走 `style_engine`，不要直接修改插件数据目录里的文件。

- `list`：列出全部风格档案（id、名称、是否已编译、来源）。
- `get`：读取一个风格的信息、自然语言描述、规则与文件路径（`style` 可填名称/id；省略用当前默认风格）。返回的 `paths` 里有 `kit.css`、`template.html`、`reference.html`、`brief.md`、`rules.md` 的绝对路径，用 `read` 读取。
- `save`：新建或更新风格档案。可同时提供任意组合的材料：`name`、`brief`（自然语言描述/注意事项）、`css`、`templateHtml`、`referenceHtml`，或用 `templatePath`、`referencePath`、`cssPath` 指向用户给的文件。插件会把模板/参考 HTML 里的 `<style>` 自动提取进风格套件的 `kit.css`，并保存其余材料。更新已有风格时带 `id`。**注意：更新一个已有 kit.css 的风格时，save 默认只保存材料、不覆盖旧套件，并把 `kitStale` 标为 true；若要让新材料立即成为生效套件，传 `recompile: true`（按模板 CSS + 参考 CSS + 额外 CSS 重新编译），或改用 `save_kit` 写完整套件。**
- `save_kit`：把一个风格的自然语言描述（或对参考样张的理解）编译成可执行的风格套件：`css`（完整 `kit.css`：token 变量 + 组件 class）、`templateHtml`（使用这些 class 的 HTML 骨架/示例）、`rules`（版式节奏、组件清单、禁止项、图片/字体处理）。这是唯一让“只有自然语言描述”的风格变成可用套件的办法。`css` 会替换现有 `kit.css`；如果只传 `templateHtml` / `rules` 而不传 `css`，已有 `kit.css` 会保留，不会清空。
- `finalize`：把风格的 `kit.css` 注入成品 HTML 的 `<style data-style-kit>` 并校验（`path` + `style`）。**生成交付前必须调用；只有 finalize 成功才算完成。**
- `activate` / `delete`：设为默认风格 / 删除风格。

## 流程 A：用户要求按某个风格生成 HTML

1. `style_engine list` 找到用户指定的风格（名称或 id），没有指定就用当前激活风格；找不到时先问用户或按流程 C 建档。用 `get` 取得该风格。
2. 如果返回的 `compiled` 为 `false`：它还没有可用的 CSS 套件。**不要直接凭描述自由排版**——先按流程 B 把它编译成 `kit.css` + `templateHtml` + `rules`，再回到流程 A。如果返回 `kitStale: true`：材料在上次编译后被改过，当前 `kit.css` 仍是旧版本；把这点告诉用户，并先按流程 B 用 `save_kit` 把新材料并入套件（或经用户确认仍用旧套件生成）。
3. 用 `read` 读取（存在就一定要读）：
   - `paths.kitCss`：了解已有颜色/字体/间距变量与 class 体系；
   - `paths.templateHtml`（若有）：这是结构骨架，成品必须沿用它的 DOM 结构与 class；
   - `paths.referenceHtml`（若有）：已排版好的样张，学习它的版式语言、class 用法和层次；**不要照抄样张里的示例文案**，只借结构；
   - `paths.brief` 与 `paths.rules`：用户对风格的文字描述与注意事项，全部要遵守。
4. 生成一个完整的单文件 HTML：
   - 内容完整替换，但版式服从用户风格：优先复制模板/参考的 DOM 结构与 class；需要新增内容块时，只用 `kit.css` 中已有的 class 和 CSS 变量（`var(--...)`），绝不自创配色、字体、圆角、阴影、间距体系或新的视觉语言。
   - **不要写任何 `<style>` 标签**（`finalize` 会自动注入唯一的 `<style data-style-kit>`）；不要写内联 `style` 里套件之外的颜色、字体。确需补充新样式时，先通过 `save_kit` 把它并入该风格的 `kit.css`，或在回复里说明并询问用户。
   - 图片、链接、字体引用沿用套件或用户资源；不要擅自换字体/换配色。
5. 把成品写到用户可访问的绝对路径（通常是工作区的 `.html` 文件），调用 `style_engine action:"finalize"`（`path`=成品路径，`style`=风格名或 id）。
6. 若 finalize 抛错：按错误逐项修正（删除额外 `<style>`、把越界颜色换成套件 class/变量、复用模板 class 等）后再次 finalize，直到通过。有警告时也检查是否偏离风格并尽量修正。
7. 交付时告诉用户：所用的风格名、成品路径、finalize 已通过；不要声称验证了你没有验证的东西。

## 流程 B：把自然语言描述编译成风格套件

当用户只有描述/注意事项（或风格 `compiled: false`，或需要把新规则并入套件）：

1. `get` 读取 `brief` 与 `rules`；如有 `referenceHtml` 也读取，提炼它的视觉语言。若描述太模糊，先问用户 1–3 个关键问题（配色倾向、字体气质、疏密、参考对象），不要默默猜一个完全相反的风格。
2. 设计一套**具体、可复用**的视觉系统，通过 `save_kit` 一次写入：
   - `css`：完整的 `kit.css`。至少包含：
     - `:root` token：背景/纸色、主文字/次要文字、强调色、线条、卡片底色、字体族（标题/正文/等宽）、字号阶梯、行高、间距节奏、圆角、阴影等；
     - 基础样式（`body`、标题、段落、链接、图片、代码等）；
     - 组件/版式 class 体系（如容器、页头、章节、卡片、网格、引语、数据大字、标签、表格、页脚等，按这套风格命名合理即可）；
     - 响应式/移动端处理。
   - `templateHtml`：一份完整的 HTML 骨架/示例（`<html>`、`<body>` 与使用上述 class 的示例内容），不要写 `<style>`（CSS 放 `css`）；它用于预览与后续生成时复用结构。
   - `rules`：简洁的 Markdown 使用规则：版式节奏、组件清单及用途、允许的变体、禁止项、图片/字体处理、响应式注意事项。
3. 套件必须能承载一般内容，而不是只排死一份样张；模板里保留用户可替换的示例区块。
4. 保存后回复用户：已生成哪些文件、风格的核心 token/版式特征，然后可继续按流程 A 生成实际成品。

## 流程 C：用户提供 CSS / HTML 模板 / 已排版参考文件（可任意组合）

1. 用户在对话里粘贴内容或给出文件路径时，调用 `save`：
   - 用户给 CSS 文件/文本 → `cssPath` 或 `css`；
   - 用户给可填内容的 HTML 模板 → `templatePath` 或 `templateHtml`；
   - 用户给已经排好版的 HTML 成品/样张 → `referencePath` 或 `referenceHtml`；
   - 用户的自然语言注意事项 → `brief`（或 `rules`）。
   - 这些字段**可以同时提供**；插件会把 HTML 里的 `<style>` 提取进 `kit.css`，并保留模板、参考、描述与规则，后续生成时一起遵守。
2. 保存后检查返回的 `compiled` 与 `kitStale`：若为 `false`（例如只给了描述，或 HTML 里没有 `<style>` 也没给 CSS），按流程 B 用 `save_kit` 补齐套件，或告诉用户在「风格引擎」页面补充 CSS。若更新的是已有套件的风格且 `kitStale: true`，说明旧 `kit.css` 未被覆盖：需要立即生效时，在材料都已提供的前提下重新 `save` 并传 `recompile: true`，或直接 `save_kit` 写完整套件；并把状态告诉用户。
3. 告诉用户风格名与来源、是否已编译，以及可在侧栏「风格引擎」继续查看/编辑/设为默认。

## 硬约束

- 没有风格档案或风格未编译时，**不要**偷偷改用某种默认审美直接生成；先建档/编译或向用户说明需要补充材料。
- 不把其他插件的内置风格混进来；不随意新增配色、字体或改写用户定义的版式。
- 成品只允许出现风格套件的 `<style data-style-kit>`；finalize 会拒绝额外的 `<style>`、模板/参考之外的外链样式表/预加载样式与新增 `<script>`，也会拒绝套件之外的内联颜色（等价色如 `#fff` 与 `rgb(255,255,255)` 视为同色）。
- 自然语言注意事项是软指引，必须遵守；`kit.css` 的 class/变量与 finalize 校验是硬约束。
- 成品交付前 `finalize` 必须成功。不要绕过 finalize 把校验失败的 HTML 说成已完成。
- 不使用 `rm` 等命令删除风格；删除只用 `style_engine action:"delete"` 并经用户确认。
