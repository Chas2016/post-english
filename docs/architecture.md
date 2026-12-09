# 扩展架构 · Extension architecture

[简体中文 README](../README.md) · [English README](../README.en.md) · [参与贡献 / Contributing](../CONTRIBUTING.md)

这是原生 JavaScript 编写的 Chrome Manifest V3 扩展。加载包含 `manifest.json` 的目录即可运行，不需要构建。
Post English is a plain JavaScript Chrome Manifest V3 extension. Load the folder containing `manifest.json`; no build is needed.

## 从哪一层开始改？ / Where should a change start?

| 入口 / Entry point | 职责 / Responsibility |
| --- | --- |
| [manifest.json](../manifest.json) | 声明脚本加载范围、扩展页面和后台入口。 Declares script scope, extension pages, and the worker entry point. |
| [popup](../popup/popup.html) · [options](../options/options.html) · [compose](../compose/compose.html) | 分别负责当前页控制、扩展设置和写帖界面。 Handle current-page controls, extension settings, and post composition, respectively. |
| [content.js](../content.js) | 在网页中识别正文、处理划选、渲染页内翻译。 Finds page text, handles selections, and renders translations in the page. |
| [x-context.js](../x-context.js) · [x-learning.js](../x-learning.js) · [x-learning-ui.js](../x-learning-ui.js) | 分别负责提取 X 帖文上下文、发起学习请求、呈现学习卡片。 Extract X post context, send learning requests, and render learning cards, respectively. |
| [background.js](../background.js) | MV3 service worker。处理消息、模型调用、缓存、用量和学习记录，不直接操作网页 DOM。 Handles messages, model calls, caches, usage, and learning records without touching the page DOM. |

## 一次 X 学习操作 / One X learning action

1. 点击「帮我读懂」或「学这句」后，页面脚本提取可确认的帖文上下文，通过 `chrome.runtime.sendMessage` 发送 `X_LEARN_EXPLAIN`。 The X scripts collect available post context and send `X_LEARN_EXPLAIN` when the learner asks for help.
2. 后台校验输入，先查启用的缓存；未命中时向配置的模型发送请求，校验返回结果后交给页面渲染。 The worker validates input, checks the cache when enabled, then calls the configured provider on a miss and validates the response before returning it.
3. 收藏和答题进度写入 `chrome.storage.local` 的 `xLearnItems`，不直接调用模型。用新帖出复习题才经 `X_LEARN_REVIEW` 走模型请求路径；学习缓存 `xLearnCache` 与收藏分开保存。 Saving an expression or recording an answer updates local `xLearnItems` without calling a model. Generating a question from a new post uses the `X_LEARN_REVIEW` request path; `xLearnCache` is stored separately from saved expressions.

权限与数据去向详见 [隐私说明 / Privacy](../PRIVACY.md)。

## 最短测试路线 / Quick verification

- **改页面识别或渲染 / Page parsing or rendering:** 用 Node.js 24+ 运行 `npm test`，确认 Chromium 本地 HTML 用例已执行而非跳过。 Run `npm test` on Node.js 24+ and check that the local HTML tests ran in Chromium. 如有必要，按[贡献指南](../CONTRIBUTING.md)指定 `CHROME_BIN`。 Set `CHROME_BIN` as shown in the [contribution guide](../CONTRIBUTING.md) if needed.
- **改消息、服务商或存储 / Messages, providers, or storage:** 同样运行 `npm test`，优先复用后台测试的模拟响应。 Run the same suite and use the worker tests’ mocked responses. 无需真实 API Key 或 X 登录。 No real API key or X sign-in is required.
- **改安装包内容 / Package contents:** 运行 `npm run package`，确认解压的目录能在 Chrome 中加载。 Run `npm run package` and load the extracted folder in Chrome.
