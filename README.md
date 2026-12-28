# 风格引擎 · dsh-style-engine

一个**风格中立**的 DeepSeek Harness（DSH）插件：它不内置任何设计流派或版式模板。你用 CSS / HTML 模板、已经排好版的参考 HTML、自然语言描述来定义 HTML 风格，生成时插件把对应的风格套件注入成品并做越界校验。

## 为什么是“风格引擎”

- 不预设杂志风、瑞士风或任何审美；没有你的风格档案就不生成。
- 风格可以同时用多种材料组合定义：**CSS / HTML 模板 + 参考 HTML 样张 + 自然语言描述 + 使用规则**。
- 明确的样式由锁定的 `kit.css` 管控；自然语言描述与规则作为生成时的必须遵守的指引。
- 多个风格档案可保存、编辑、设为默认、预览样张。

## 功能

- 侧栏「风格引擎」管理页面：建立、编辑、预览、删除风格；上传 `.css` / `.html` 材料或直接粘贴。
- 对话技能 `/style-html`：按某个风格把内容排成 HTML；只有自然语言描述时，先把描述编译成 `kit.css + template.html + rules.md`。
- 工具 `style_engine`：`list` / `get` / `save` / `save_kit` / `activate` / `finalize` / `delete`，供模型在对话里直接管理风格。
- 生成校验 `finalize`：
  - 自动注入唯一的 `<style data-style-kit>`（即该风格的 `kit.css`）；
  - 拒绝成品里额外的 `<style>` 块；
  - 拒绝套件之外的内联颜色（`#fff` 与 `rgb(255,255,255)` 等价识别）；
  - 拒绝模板 / 参考之外的外链样式表与新增 `<script>`；
  - 警告未使用套件 class、未复用模板 class、内联字体不在套件中。
- 保护已编译套件：修改材料不会静默覆盖 `kit.css`，标记为待重编译，由你确认“重新编译套件”。
- 并发保护：保存时校验 `updatedAt`，避免旧页面覆盖另一会话里刚生成的套件。
- 深浅色跟随 DSH 主题；所有数据保存在本机 `~/.dsh/style-engine/`。

## 要求

- DeepSeek Harness `0.4.0-rc.1` 及同版本线（0.4.x）；已在 DSH 0.4.0-rc.1 验证。
- Node.js 24+（DSH 桌面/网页端的宿主环境）。
- 无第三方 npm 依赖；不使用安装期脚本。

## 安装

在 DSH 插件市场 / `dshmarket` 收录前，可以直接从 GitHub 源码安装（网页版）：

```bash
dsh plugin --profile web add github:elunytroien/dsh-style-engine
```

桌面版：在「插件」页点「添加插件」，填入 GitHub 仓库或本地目录安装（桌面版不能用命令行）。

> 仓库主页：<https://github.com/elunytroien/dsh-style-engine>。插件进入社区目录后也可以在 dshmarket 里搜索“风格引擎”或 `dsh-style-engine` 安装。

## 使用

1. 左侧打开「风格引擎」→「＋ 新建风格」，填名称。
2. 按需提供材料，可任意组合：
   - **自然语言描述 / 注意事项**：希望的气质、节奏、禁忌；
   - **使用规则（Markdown）**：模型生成及编译套件时遵守的细则；
   - **额外 CSS**：粘贴或上传 `.css`；
   - **HTML 模板**：可填内容的骨架（其中的 `<style>` 会被提取进套件）；
   - **参考 HTML 文件**：已经按目标风格排好版的页面（提取样式并作为样张）。
3. 点「保存材料」。首次保存（或还没有套件）时会自动编译 `kit.css`。已有套件后再改材料不会覆盖旧套件；需要时点「重新编译套件」。
4. 只有自然语言描述时，点右上角「生成风格套件」——会在新对话里填好草稿，由模型用 `style_engine save_kit` 把描述编译成 `kit.css`、`template.html`、`rules.md`。
5. 生成 HTML：页面点「用此风格生成」，或在对话里输入：

   ```text
   /style-html 用「我的风格名」把下面的内容排成 HTML：
   ……
   ```
6. 交付前技能会调用 `style_engine finalize`；校验暴露的越界项改完后重新校验，直到通过。

更完整的使用说明见 [docs/DETAIL.md](docs/DETAIL.md)。

## 数据与隐私

- 风格档案在本机 `$DSH_HOME/style-engine/`（默认 `~/.dsh/style-engine/`）：`style.json`、`brief.md`、`rules.md`、`input.css`、`template.html`、`reference.html`、`kit.css` 等。
- 插件本身不发起对外网络请求，不上传风格或会话内容。生成页面中的外部字体 / 图片由你的 HTML 与材料决定。
- 预览在 sandbox iframe 中渲染并附带严格 CSP；样张里的脚本不会运行。

## 开发与测试

```bash
node --test test/core.test.mjs
```

当前版本有 17 项核心逻辑测试（组合输入编译、套件保护与重编译、finalize 注入 / 校验 / 防绕过、并发保护等）。`scripts/sync.sh` 可在测试通过后一键提交并推送更新。

### 目录

| 路径 | 说明 |
| --- | --- |
| `lib/core.js` | 风格存储、输入编译、套件注入与校验（纯 Node 内置模块） |
| `lib/index.js` | Host 插件入口：技能、工具、HTTP API、预览与管理页面服务 |
| `lib/tools.js` | 模型工具 `style_engine` |
| `lib/client.js` | 浏览器半边：侧栏图标、iframe 页面、主题同步、开新对话草稿 |
| `gallery/` | 侧栏管理页面（原生 HTML / CSS / JS） |
| `skills/style-html/SKILL.md` | 对话技能工作流 |
| `locale/`、`docs/`、`icon.svg` | 插件展示元数据与详情页 |
| `test/core.test.mjs` | 核心测试 |

## 限制

- 输出为单个 HTML 文件；不负责部署、托管或下载远程字体 / 图片。
- 风格套件只覆盖可机械校验的样式边界；自然语言描述的语义遵守由模型执行，不能 100% 自动验证。
- 预览只渲染保存过的模板 / 参考样张；未保存的编辑不会实时预览。
## License

[MIT](LICENSE)
