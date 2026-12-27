# Jcode：速度计量与基准测试参考

2026-12-26 · 对照 [1jehuang/jcode 源码快照](https://github.com/1jehuang/jcode/tree/c2d2a8be4c161ed7fbd450a2faa14650d0debb1a)。下文是源码和测试审阅，未在本机运行 Jcode 或复现其对外公布的成绩。Jcode 的远程事件不是 Pi 的 Extension API；借用测量方法，不移植整套会话记账。

## TPS：让计数与时间属于同一次观测

Jcode 的远程 TUI 路径不是把字符数除以固定系数，也不是每次重绘都用「现在」减去起点。它记录活跃流式时长，输出计数改变时一起保存累计输出和当时的时长。显示时取这对值相除。该路径可以跨一次用户任务中的多次模型调用累计；pi-speed 第一版只报单次模型响应，不混算不同模型或档位。

| Jcode 的行为与证据 | pi-speed 的取舍 |
| --- | --- |
| [快照与暂停](https://github.com/1jehuang/jcode/blob/c2d2a8be4c161ed7fbd450a2faa14650d0debb1a/crates/jcode-tui/src/tui/app/misc_ui.rs#L49-L90)、[速率判断](https://github.com/1jehuang/jcode/blob/c2d2a8be4c161ed7fbd450a2faa14650d0debb1a/crates/jcode-tui/src/tui/app/misc_ui.rs#L443-L454)：耗时须大于 100 ms、输出须为正、覆盖完整，否则没有 TPS | 只在计数和时间范围一致时显示实测值；100 ms 是 Jcode 的保护阈值，不代表 Pi 必须照抄。实时估算仍按 500 ms 采样 |
| [工具参数与工具执行](https://github.com/1jehuang/jcode/blob/c2d2a8be4c161ed7fbd450a2faa14650d0debb1a/crates/jcode-tui/src/tui/app/remote/server_events.rs#L403-L447)：模型生成工具参数仍计时，实际工具执行停表，但允许结算迟到的 usage | 生成参数算模型输出，不算可见正文。生成结束冻结时间；不因工具执行或晚到结算扩大分母。优先用 Pi 的最终响应时长表示整个响应，而非将它称为纯解码耗时 |
| [累计计数替换](https://github.com/1jehuang/jcode/blob/c2d2a8be4c161ed7fbd450a2faa14650d0debb1a/crates/jcode-tui/src/tui/app/input.rs#L3785-L3814)、[当前调用快照](https://github.com/1jehuang/jcode/blob/c2d2a8be4c161ed7fbd450a2faa14650d0debb1a/crates/jcode-tui/src/tui/app/session_usage.rs#L405-L454)：使用调用前基线重建合计，重复值不刷新观测时间 | 先区分累计快照和增量。累计值可向下修正，不能逐帧相加或永远取最大值。不能确认语义时不累算 |
| [重试边界](https://github.com/1jehuang/jcode/blob/c2d2a8be4c161ed7fbd450a2faa14650d0debb1a/crates/jcode-tui/src/tui/app/session_usage.rs#L319-L350)、[缺失数据测试](https://github.com/1jehuang/jcode/blob/c2d2a8be4c161ed7fbd450a2faa14650d0debb1a/crates/jcode-tui/src/tui/app/tests/usage_snapshot_corrections.rs#L34-L71)：缺失覆盖不能靠下个请求的 usage 补齐 | 按尝试重置。仅在能确定归属时接受迟到修正；不要把旧响应记入新请求，不为兜底而长期缓存消息 |

### 为什么不能在 OpenAI 上直接照搬

Pi 的 [OpenAI Responses 解析器](https://github.com/earendil-works/pi/blob/v1.12.0/packages/ai/src/api/openai-responses-shared.ts#L666-L699) 在[结束事件分支](https://github.com/earendil-works/pi/blob/v1.12.0/packages/ai/src/api/openai-responses-shared.ts#L841-L858)处理最终 usage。检查的 1.11.0 SDK 发布代码也在结束时填入 output 和 reasoning。不能假定每个 text delta 都自带准确的 token 数，也不能把初始化的 0 当作已报告的用量。

因此，只有在来源和时间范围可核验时才用真实的中间计数。其余情况实时只报带 `~` 的正文估算，最终以 `usage.output / 响应秒数` 给出 `avg`。若计数缺失，不补造数值。即使有完整输出数量，也不要宣称它是 GPU 的纯解码速度。

### 第一批应写的回放用例

| 事件序列（合成） | 期望 |
| --- | --- |
| 同次请求累计 output 为 80 → 7 → 7 | 最终为 7；重复报告不推进计数快照。若将来汇总且前次为 20，总数应为 27，[参考纠正测试](https://github.com/1jehuang/jcode/blob/c2d2a8be4c161ed7fbd450a2faa14650d0debb1a/crates/jcode-tui/src/tui/app/tests/live_api_cost.rs#L552-L606) |
| 活跃输出 4 秒后结束，工具运行 10 秒，其间到达同一请求的最终 20 tokens | 活跃输出口径为 5 t/s，不是 20/14；严禁用该时长冒充请求总时长。[参考迟到与去重测试](https://github.com/1jehuang/jcode/blob/c2d2a8be4c161ed7fbd450a2faa14650d0debb1a/crates/jcode-tui/src/tui/app/tests/remote_events_reload_01/token_usage_streaming.rs#L342-L445) |
| A 无 usage，B 已开始，收到不能归属的迟到帧 | A 仍未知；B 不加这笔。重试、取消和新会话都不沿用旧的平滑值 |
| 首个文本块带大量字符，之后仅一个块或全程没有正文 | 不能把首块计入首块之后的采样窗口；没有足够间隔就不报实时速率。纯工具调用仍可有响应平均值 |
| 有隐藏推理和工具参数，仅提供最终总 output | 可报整体 avg，不报精确正文 t/s。验证 show/hide、重载不会影响 payload |

这些是计量规则的单元测试，不假定每条事件序列都能在 Pi 中出现。再用 SDK 离线回放确认实际可观察的边界。

## Benchmark：复用方法而非比较产品排名

1. **启动测到用户能操作。** [可见就绪脚本](https://github.com/1jehuang/jcode/blob/c2d2a8be4c161ed7fbd450a2faa14650d0debb1a/scripts/bench_startup_visible_ready.py#L97-L128) 已包含 Pi。它关闭 PTY 本地回显，解析屏幕，看到首段有效内容后写入探针，直到屏幕上出现探针才算[输入就绪](https://github.com/1jehuang/jcode/blob/c2d2a8be4c161ed7fbd450a2faa14650d0debb1a/scripts/bench_startup_visible_ready.py#L199-L247)。保留 RPC 命令注册作为诊断项，不再把它等同于交互就绪。我们应在 spawn 前统一起表，记录超时；Jcode 该脚本在 Popen 后起表，结果不可直接横比。
2. **固定模型，保留真实工作流。** [五轮工作负载](https://github.com/1jehuang/jcode/blob/c2d2a8be4c161ed7fbd450a2faa14650d0debb1a/scripts/bench_workload_pss.py#L1-L9)用脚本化模型响应、真实 Agent 循环和工具，按会话[核验历史与工具结果](https://github.com/1jehuang/jcode/blob/c2d2a8be4c161ed7fbd450a2faa14650d0debb1a/scripts/bench_workload_pss.py#L93-L103)。在 Pi 隔离工作区回放同样的中英文、代码、工具与长流，先采样再序列化诊断，避免查询污染结果；不接生产账号。
3. **内存比较增量。** [PSS 采样](https://github.com/1jehuang/jcode/blob/c2d2a8be4c161ed7fbd450a2faa14650d0debb1a/scripts/bench_session_pss.py#L135-L150)使用隔离进程集合，不是扫描整台主机累加 RSS。[配对方法](https://github.com/1jehuang/jcode/blob/c2d2a8be4c161ed7fbd450a2faa14650d0debb1a/docs/benchmarks/session-pss-2026-12-23.md#L53-L68)交替启动顺序。对每一对试验先算同组每新增会话成本 `(PSS_N − PSS_1) / (N − 1)`，再算有无插件的差。先 N=2，资源允许再扩至 5 或 10。另报单会话固定成本，避免共享加载开销被差分抵消。浏览器、Web 服务端和独立 CLI 分开列，不混算。
4. **测长回复时的输入与重绘。** [独立交互探针](https://github.com/1jehuang/jcode/blob/c2d2a8be4c161ed7fbd450a2faa14650d0debb1a/docs/benchmarks/session-pss-2026-12-23.md#L70-L76)在流式期间检查草稿和光标；[TUI 基准](https://github.com/1jehuang/jcode/blob/c2d2a8be4c161ed7fbd450a2faa14650d0debb1a/src/bin/tui_bench.rs#L126-L143)区分帧耗时分位数。对照无插件、加载但隐藏、底部显示三组，记录空闲与流式输入回显 p50/p95、漏回显数、状态写入次数、窄屏截断和尺寸切换结果。渲染测试与 PSS 采样分开。
5. **重载分阶段。** [Jcode 的重连风暴](https://github.com/1jehuang/jcode/blob/c2d2a8be4c161ed7fbd450a2faa14650d0debb1a/docs/RELOAD_STORM_LATENCY.md#L1-L19)测共享服务重启后的并发会话恢复，不是 Pi 的扩展 reload。只借鉴分段计时：命令重新注册、首个有效状态、新文本首次输入、旧状态清理。与同版本、改源码两类 reload 矩阵结合。

不要混淆 [Jcode 的 token 消耗对照](https://github.com/1jehuang/jcode/blob/c2d2a8be4c161ed7fbd450a2faa14650d0debb1a/scripts/compare_token_usage.py#L1-L23)与吞吐量基准：前者受提示、工具定义与缓存影响，不能证明加速档生效。
