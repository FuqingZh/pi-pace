# pi-speed 设计决策

2026-12-27 · 已采用的本地实现。用户操作见 [README](../README.md)，供应商回执的差异见 [Fast 兼容性记录](fast-mode.md)。

## 已定范围

- 已决定独立实现，不 fork 或导入上游代码。以下项目仅用作设计与行为参考。本项目采用 [MIT 许可](../LICENSE)。
- TypeScript，优先使用 Pi 原生 API，不引入运行时依赖、遥测、模型探测请求、后台进程或独立分词器。用 TS 表声明模型能力，另行校验 Provider、API、认证与端点。用户偏好沿用 Pi 的 JSON 习惯，可选 `~/.pi/agent/extensions/speed.json`，默认 `{"defaultMode":"standard","show":true}`。
- 唯一命令入口：`/speed` 看详情；`/speed standard|fast|ultrafast` 选档；`/speed show|hide` 控制显示。无 auto、无 /fast 别名、无键盘快捷键。standard 表示本扩展不注入加速，不覆盖其他来源指定的 tier。
- 使用 `ctx.ui.setStatus()`；不替换 Footer，不改模型正文，不插入历史消息。Pi Web 0.25.0 将 status 映射到输入框下方，Widget 则需点击展开。手机优先显示短文本。
- 默认不加速。拒绝不合资格的显式加速请求；模型切换导致资格丢失时不自动降级到另一付费档。实际请求模型不符、存在显式 tier 或 speed、实验性 persistent reasoning、资格不明时不改请求。保留推理强度与供应商原有参数。
- 区分用户选档、本扩展实际注入的值和响应明确返回的档位。未知写 unknown；不能从闪电图标、耗时或 SDK 的请求值回退推断服务端兑现。优先验证 OpenAI Responses 的 OAuth 和 API Key 两条路径，其他 Provider 依据证据逐一开放。

## 计量口径

每次 `before_provider_request` 开新窗口。重新触发此 hook 的重试会重置窗口；SDK 在一次 hook 后的内部重试可能包含在同一次响应里。使用 `performance.now()`，不把整个 Agent 任务当成一次生成。

| 指标 | 起止点或算法 | 解释 |
| --- | --- | --- |
| 首个输出延迟 | 请求 hook → 首个非空 thinking/text/tool 参数增量 | 是客户端观测值，不是服务端实际首 token 时间 |
| 首段文本延迟 | 请求 hook → 首个非空 text delta | 纯工具调用无此值；不把推理摘要当正文 |
| 实时速率 | 当前正文或工具参数段的新增 token / 实际经过秒数 | 字符估算标 `~`；符合条件的 Google 正文用候选 token 差分，见[用量判定](estimation.md) |
| 响应平均吞吐量 | 最终 `usage.output × 1000 / durationMs` | 底栏标 `Ø`，含供应商计入的推理与工具参数。优先用 Pi 的响应时长；若退回本地时间，标明测量范围 |
| 纯文本生成速率（未提供） | 首个文本块到最后文本块期间的可归属文本 token / 区间秒数 | 只有分子与区间匹配、样本足够时才报。首块可能含多个 token；不可把完整 output 除以纯文本时长 |

底部示例：`⚡~ 132.0 t/s` 表示选档与实时估算，`Ø 126.0 t/s` 表示请求结束后的整体吞吐。两个数字的统计范围不同，后者不是前者的精确校正。不要将 delta 数当 token 数。隐藏推理、工具参数、缓存、缺失 usage、单块响应、错误、中止和零时长需要明确的缺省行为；无数据时宁可不报数值。

正文和工具参数分段估算，按事件驱动，至少间隔 500 ms 采样，EMA α=0.35，首样本直接赋值。待机常驻 `··· t/s`，不再存储波形样本。仅在底栏可见且响应未结束、尚无有效读数时，每 300 ms 轮换一个高亮点。定时器只在等待期间引用上下文；显示读数、隐藏、请求结束、切换模型、重载或关闭时清理。

## 取舍与重新评估条件

- **入口与依赖**：不从其他 Fast 插件分叉。这里还需要处理用量、速率、主题和重载，长期同步上游的收益有限。TS 由宿主加载；[原型测试](benchmarks.md) 中预编译入口改动后重载曾读到旧代码。字符循环不值得引入 Rust、WASM 或独立进程。
- **只做一件事的底栏**：保留宿主 Footer 与其他扩展。标准档也显示三点，便于区分待机和隐藏。取消五格波形：峰值归一化叠加平滑让稳定流看似一直满格，浅色块在部分终端难以区分。主题不可用时用等宽符号；不以闪电颜色猜测实际加速。
- **计量**：采用固定字符权重 A，仅处理新片段，每个活跃会话保存常数规模状态，不存内容、历史曲线或持久化统计。混排实验中自适应 C 对平均误差改善很小，P95 反而变差，隐藏推理还会污染后续校准。只有能获得同口径标签和更好的跨类型验证结果才重评。参考词表只用于[隔离基准](estimation.md)。
- **界限**：按 [Jcode 计时案例](jcode.md) 将计数与时长配对。状态栏只报最近一次响应，工具执行时保留上次结果。切换会话按宿主 session manager 隔离；重载重新读取配置，不恢复命令选档。对有响应 ID 的事件，过滤被替换的活跃响应与当前响应不匹配的迟到事件。请求 hook 无通用 ID，缺失、复用或先后次序不明时无法保证归属。
- **发布**：采用 MIT，遵循 SemVer。npm 版本 `X.Y.Z` 对应 Git 标签和 GitHub Release `vX.Y.Z`；1.0 前破坏性变更提升次版本号。更新 [变更记录](../CHANGELOG.md)，用 `npm pack --dry-run` 核对文件，先测试打包产物再发布同一份包。Pi 提供宿主 SDK，采用可选 peer，不让 npm 另装一份。只分发运行源码、包描述、双语 README、变更记录与许可证。
- **验证范围**：已覆盖浏览器窄屏模拟、独立 SDK 进程的并发 PSS 采样、修改源码后重载。见[测试记录](benchmarks.md)。不等于 Android 真机、长期运行的 Web 工作进程或个人账户的加速对照。

## 已检查的参考

- Diego：请求资格、已有字段保护和会话隔离。<https://github.com/diegopetrucci/pi-extensions/tree/b0fa031a91fbc31f2e2e3d8a39813b2918e07573/extensions/fast>
- JVM：显式开关和 persistent reasoning 保护。不引入其安装遥测。<https://github.com/jvm/pi-mono/tree/f1087d2595a5b9cf224421191289134e83561f9f/packages/pi-fast>
- pi-speedometer：单调时钟、结束写状态、清理定时器；同样注册 /speed，避免共装。<https://github.com/cpepper96/pi-speedometer/blob/34442defb466cfd768790bb145550f49442ca5b4/extensions/pi-speedometer.ts>
- pi-tps：增量长度、节流与平滑；不复制固定英文比例、瀑布图或混合推理与正文时长的口径。<https://github.com/summertime-wu/pi-tps/blob/0e1b4e2b274fb2170c980a6e87f9a4baebac4737/extensions/pi-tps.ts>
- Pi 事件与 Web 映射：<https://github.com/earendil-works/pi/blob/v1.12.0/packages/coding-agent/docs/extensions.md> 和 <https://github.com/agegr/pi-web/blob/v0.25.0/docs/extensions.md>
