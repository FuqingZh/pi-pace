# 实时速率估算与流式用量

2026-12-26 · Node 26.15.1、Python 3.13.5、Pi SDK 1.11.0。**已采用 A 估算正文与工具参数，C 仅用于对照。**以下是本机合成回放，不是账户实测、模型计费误差或 Fast 提速幅度。

## 比较方法

- **A**：调用实际的 `textUnits()` 和 `Meter.delta()`。ASCII、基本汉字和其余字符权重分别为 0.28、0.65、0.8。精度基准把工具参数片段当成独立正文流送入相同算法；运行时用 `toolcall_delta`，由扩展测试另行验证分段。工具返回值、执行时间、隐藏推理都不在样本里。
- **C**：每个模拟会话从系数 1 开始，预测本次请求时冻结系数。只在收到上一次完整响应的参考计数后更新：`k += 0.1 × (参考总量 / A 全文估值 − k)`。默认每次都能拿到与估算范围一致的参考总量，真实接口未必能做到。另测 `C_split`，为正文和工具各维护一个系数。
- **整段**：包含首块和尾块，误差为 `abs(估算 / 参考 − 1)`。这是诊断用的字符计量误差，**不是底栏的 Ø**。Ø 始终使用最终回执和对应时长。
- **实时**：先对全文做一次参考分词，再按 token 边界切分。首块约 4 token，不参与实时计时；之后每 500 ms 约 24 token，若切到半个 UTF-8 字符则顺延，不足一窗的末尾不报速。参考和估计都用 α=0.35 的 EMA，以比较同一时间范围。每个有效窗口等权，长样本占比更高。没有模拟网络抖动、推理停顿或重试，真实时间误差可能不同。
- **语料**：10 组各 20 个固定切片，包括中英文 Python 教程、Pi 文档和扩展示例、公开代码、构造的工具参数。Write、Edit 和 Shell 按紧凑 JSON 计量。Codemode 是包含中文文本的 JS，参考按原始 JS 分词，估算按 Pi 输出的 JSON 包装及转义计数。切片不是完整任务，未覆盖短命令、所有语言、函数名或协议开销。没有读用户会话或发送模型请求。
- **顺序**：随机混排 10 次（种子 42–51），每次重置系数。这是同一批 200 个样本的重排，不是 2,000 个独立样本。主参考 `o200k_base` 共 35,842 token、1,368 个实时窗口；交叉参考 `cl100k_base` 共 36,447 token、1,388 个窗口。两者都不是对 GPT-6.3 Astra 内部词表的认定。

## 结果

表中为绝对百分比误差，越低越好。P95 是误差分位数，并非置信区间。两轮复跑的非耗时结果一致。

| 混排 / 参考 | 方法 | 整段均值 | 实时均值 | 实时中位 | 实时 P95 |
| --- | --- | ---: | ---: | ---: | ---: |
| o200k | A | 15.88% | 18.23% | 16.06% | 41.17% |
| o200k | C | 16.41% | 18.00% | 15.02% | 44.12% |
| o200k | C 分组 | 15.72% | 17.22% | 14.25% | 43.39% |
| cl100k | A | 17.44% | 19.87% | 17.72% | 42.60% |
| cl100k | C | 17.98% | 19.71% | 17.30% | 47.51% |
| cl100k | C 分组 | 17.64% | 19.36% | 16.88% | 46.81% |

| o200k 混排，实时平均误差 | A | C | C 分组 |
| --- | ---: | ---: | ---: |
| 中文教程 | 23.60% | 19.96% | 22.65% |
| 英文教程 | 18.12% | 24.59% | 19.76% |
| 中文与代码混排 | 16.52% | 14.14% | 16.19% |
| Markdown | 23.06% | 31.52% | 25.38% |
| TypeScript Write | 15.28% | 12.43% | 11.69% |
| Python Write | 18.78% | 25.17% | 28.29% |
| Rust Write | 11.04% | 10.13% | 10.78% |
| Shell 参数 | 26.98% | 22.54% | 20.72% |
| Edit JSON | 16.06% | 12.47% | 11.25% |
| Codemode | 17.78% | 13.96% | 13.04% |

**顺序和回执质量影响更大。** o200k 下，A 的实时平均误差始终为 18.23%。连续按类别排列，C 降到 14.17%；每 8 个请求重置一次，C 为 18.07%；只允许每 4 个请求中的一个更新，C 为 18.05%。人为把校准回执放大 50% 模拟未剔除的隐藏输出，C 升到 49.41%。50% 是压力测试设定，不是观测到的推理占比。混合语言、工具包裹、摘要和重复增量都会破坏单一比例。即使按正文和工具拆分，Python 与 TS 的偏差方向仍可能相反。

**计算开销不是选择 A 的主要原因。** 独立字符循环按最多 24 个 Unicode 码点一块，共 4,955 块，预热 16 轮后交替计时 21 对，每次 10 遍。两次运行、两个参考的中位数范围：A 约 0.67–0.70 μs/块，C 约 0.69–0.77 μs/块。只计字符扫描、累加、缩放和每响应一次的标量更新，不含分词、I/O、SDK、UI、回执资格判断或持久化。差异很小，不应作为真实性能承诺。

## 中间用量能否替代估算

[usage.ts](../benchmarks/usage.ts) 将模拟 SSE 送进真实 `ModelRuntime.streamSimple()`，分别记录原始回调、读取增量当时的 `partial.usage.output` 和最终值。未连接实际服务。对比 npm `@earendil-works/pi-ai` 1.11.0 与 1.12.0 的 `dist/api/` 下六个相关 JS 文件，以下适配器逐字节一致；最初回放使用 1.11.0，发布前在 1.12.0 重放同一组断言也通过。SDK 的 `onProviderStreamEvent` 通过 `pi-coding-agent/dist/core/sdk.js` 转发为 `provider_stream_event`，扩展从这里读取服务档位和符合下列条件的 Google 用量。

| 路径 | 证据与限制 | 建议 |
| --- | --- | --- |
| OpenAI Responses | `openai-responses.js`、`openai-responses-shared.js` 在 completed / incomplete 读取用量。标准文本和工具增量没有保证周期计数。逐事件回放 `0,0,0,0 → 30`。模拟代理额外在 in_progress 提供 5，原始回调能看到，标准化增量仍为 0 | 不依赖中间值。正文和参数用 A，结尾取回执 |
| Codex Responses | `openai-codex-responses.js` 归一化 done / completed / incomplete，再走共享解析器。仅源码核对，未验证 OAuth 线上流 | 不把 OAuth 视为支持实时计数的证据 |
| OpenAI Chat Completions | `openai-completions.js` 接受 `chunk.usage` 等。官方 `include_usage` 是结束前追加整次请求统计，并不使每块都带计数 | 兼容代理须单独验证 |
| Anthropic Messages | `anthropic-messages.js` 读取 message_start 和累计 message_delta。模拟初值 1，正文两次均看到 1，终值 21。协议没有保证正文期间连续更新 | 初值和尾值不能冒充实时采样 |
| Google GenerateContent | `google-generative-ai.js` 支持逐块 usageMetadata。注入候选数 3、8、14，加各块累计推理数 2，得到 5、10、16。此路径的工具参数也可能一次性序列化送出 | 有条件可用；需验证具体模型的频率、范围和顺序，不能推广到其他 Google API |

**两个容易误判的情况：**

1. 同一 OpenAI 回放一次性发送整批 SSE 时，最后一个参数增量读到 30，此时原始完成事件已经到达。`partial` 可引用后续更新的消息，不能把它当作逐帧不可变的计数快照。OpenAI 自定义工具还会将原始 JS 包装为 JSON 属性，结束时可补发闭合片段。不要同时累计原始事件、标准化 delta 和完整工具参数。
2. 旧版 `Meter.observe()` 去重，但 `observedRate` 使用自请求开始的累计平均，且只检查观测时间是否达到 500 ms。重放 Anthropic 初值 1，模拟首块在 1 秒、下一块在 1.5 秒，字符估算约 28 t/s，却选中了 1 t/s。这是旧快照覆盖新估算的反例，不是线上实测。新版已移除这条计数路径；[回归测试](../tests/usage.test.ts) 断言同一输入显示 `~ 28.0 t/s`。

### 当前用量判定

- [快照筛选](../src/usage.ts)：仅对 `google-generative-ai`、`google-vertex` 的非终态、单候选、单正文片段读取正整数 `candidatesTokenCount`，不加推理数。需匹配 API、提供方、模型和增量的 `responseId`。不从可变的 `partial.usage` 推断中间用量。这里验证了合成帧，未验证具体线上模型的发帧频率。
- 至少两次递增计数，用本地接收时间算 `Δtokens × 1000 / Δms`。不足 500 ms 继续积累，超过 1,000 ms 重新取基线。重复值不续时，倒退重新计时。字符估算并行保留，快照不合格或读数超过 1 秒时，下一次采样回到 `~`。没有流事件时不额外轮询。
- [分段计时](../src/metrics.ts)：切换正文、工具参数、推理或内容序号，隐藏后恢复以及新请求都重新采样。没有时间间隔的单块输入不报实时速率。工具执行和返回值不计入。最终 Ø 使用整次响应的回执和对应时长，`Usage.reasoning` 已包含于 `output`，不重复相加。

协议与源码：[OpenAI Responses](https://developers.openai.com/api/reference/resources/responses/streaming-events)、[Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create)、[Anthropic SSE](https://platform.claude.com/docs/en/build-with-claude/streaming)、[Google UsageMetadata](https://ai.google.dev/api/generate-content)、[Pi 1.12.0 适配器](https://github.com/earendil-works/pi/tree/v1.12.0/packages/ai/src/api)、[Pi SDK 事件转发](https://github.com/earendil-works/pi/blob/v1.11.0/packages/coding-agent/src/core/sdk.ts)。

## 复测

从开发仓库根目录运行，需先装开发依赖 `npm ci --ignore-scripts`。单独做 SDK 回放不需要 Python 或词表：

```sh
node --permission --allow-fs-read='*' --allow-fs-write='/tmp/*' benchmarks/usage.ts
```

精度基准是独立开发工具。下面的准备步骤下载公开语料、Python 包和两个参考词表，不访问模型账户。脚本只处理固定文件，校验合成语料摘要。扩展入口不依赖这些文件，npm 包也不包含基准脚本。

```sh
(
  set -eu
  d=$(mktemp -d)
  trap 'rm -rf "$d"' EXIT
  export UV_CACHE_DIR="$d/cache" TIKTOKEN_CACHE_DIR="$d/bpe" POLARS_MAX_THREADS=2
  uv venv --python 3.13 "$d/.venv"
  py="$d/.venv/bin/python"
  uv pip install --python "$py" --only-binary=:all: tiktoken==0.12.0 polars==1.35.2
  "$py" -c 'import tiktoken as t; [t.get_encoding(n) for n in ("o200k_base", "cl100k_base")]'
  base=https://raw.githubusercontent.com
  zh=$base/python/python-docs-zh-cn/c15f8db678b08afb8e0506b7ca2c18bec9348d8f/tutorial
  curl -fsSL "$zh/introduction.po" -o "$d/zh.po"
  curl -fsSL "$zh/controlflow.po" -o "$d/more.po"
  curl -fsSL "$base/python/cpython/v3.13.5/Lib/textwrap.py" -o "$d/py.txt"
  curl -fsSL "$base/rust-lang/rust/1.85.0/library/core/src/str/iter.rs" -o "$d/rust.txt"
  curl -fsSL "$base/git/git/v2.48.1/git-submodule.sh" -o "$d/sh.txt"
  "$py" benchmarks/accuracy.py "$d"
)
```
