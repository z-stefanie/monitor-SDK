# 面试拷打 Q&A — 大厂前端面试官真实追问模拟

> 以下问题按面试深入程度排列，从基础认知到架构决策到极限追问。
> 每个问题都给出"推荐回答"和"加分回答"两个层级。

---

## 一、架构设计类（面试官最爱问的方向）

### Q1：你这个 SDK 的整体架构是怎么设计的？为什么这么设计？

**推荐回答：**

整体采用"核心层 + 插件层"的架构。核心层（Client）负责插件注册、数据流转、上报调度，是平台无关的。插件层负责各类数据的采集，以独立插件形式注入 Client。 

选择插件化架构的原因有三个：
1. **关注点分离**：每个插件只关心自己的采集逻辑，通过 `client.report()` 上报，不需要关心数据怎么处理和发送
2. **按需加载**：不需要某个功能就不注册对应插件，减少不必要的代码执行
3. **可测试性**：每个插件可以独立单元测试

这种设计参考了两个业界方案：Sentry 的 Integration 模式和字节 Slardar 的事件驱动+插件化。本质上实现了 IOC（控制反转）———— 插件不控制数据的流向，只生产数据。

**加分回答：**

补充提到生命周期钩子的设计：Client 提供了 beforeReport 和 afterReport 钩子，用户可以在数据流的每个阶段介入。比如 beforeReport 中可以做数据脱敏（去掉 URL 中的 token）、动态丢弃不需要的事件，或者自定义 fingerprint。这给了使用者极大的灵活性，而不需要改 SDK 源码。

---

### Q2：你的 SDK 是怎么做到不影响页面性能的？

**推荐回答：**

从三个层面来保证：

1. **加载阶段**：SDK 支持异步加载（async script），通过在 HTML 头部内联一个不到 500B 的预收集 snippet，同步捕获加载前的错误暂存到全局数组。SDK 本身异步加载不阻塞页面。

2. **数据采集**：使用 PerformanceObserver 而非轮询 `getEntriesByType`，PerformanceObserver 是浏览器推送模式，条目产生后自动回调，不需要 SDK 主动查询。

3. **数据上报**：定时批量上报（默认 5 秒 flush 一次），减少网络请求数。使用 sendBeacon 上报，它把数据提交给浏览器网络线程排队，不占用主线程。

**加分回答：**

补充字节 Slardar 的进阶做法：将插件分为同步和异步两种加载方式。异步插件按"预收集 + 远程加载"的机制，不进首包。他们的 SDK 首包体积从 63KB 优化到了 34KB。我的项目最终产物只有 5KB gzip，说明在这个规模下体积已经很轻量了。

---

### Q3：如果你的 SDK 本身报错了怎么办？

**推荐回答：**

这是监控 SDK 开发中非常重要的原则———— **SDK 自身绝不能影响宿主页面**。

1. 所有核心流程都用 try-catch 包裹，静默失败
2. SDK 的上报请求在 Hook XHR/Fetch 时会被过滤掉（通过 `url.includes(dsn)` 判断），避免死循环
3. Transport 层的每个上报方法（sendBeacon/fetch/XHR）都有独立的 try-catch，某个方法失败不影响降级到下一个

**加分回答：**

可以提一下 Sentry 的做法：他们有专门的 `captureException` 内部保护机制，如果一次 report 流程本身抛出异常，会 catch 住并通过一个独立的、不经过任何 hook 的通道上报这个"SDK 内部错误"，这样让开发者也能知情。

---

## 二、错误监控类

### Q4：addEventListener('error') 和 window.onerror 有什么区别？

**推荐回答：**

核心区别是**资源加载错误的捕获能力**。

- `window.onerror` 只能捕获 JS 运行时错误，无法捕获 `<img>`/`<script>` 等资源加载失败
- `addEventListener('error', fn, true)` 在捕获阶段监听，可以同时捕获 JS 错误和资源加载错误

关键点在第三个参数 `true`（捕获阶段）。因为资源加载错误是浏览器层面的，不会触发 JS 引擎的异常冒泡；只会触发对应元素的 `error` 事件，且这个事件**不会冒泡**到 window，只能在捕获阶段拦截。通过判断 `event.target` 是否为 HTMLElement 来区分 JS 错误和资源错误。  

---

### Q5：遇到过 "Script error." 吗？什么原因？怎么解决？

**推荐回答：**

这是**跨域脚本安全策略**导致的。当页面引入的第三方域名下的 JS 文件抛出错误时，浏览器出于安全考虑，只返回 `"Script error."`，不暴露文件名、行号、堆栈等信息。

解决方案：
1. 在 `<script>` 标签上添加 `crossorigin="anonymous"` 属性
2. CDN 服务器返回 `Access-Control-Allow-Origin` 响应头
两个条件缺一不可

如果第三方脚本完全不在你的控制范围内（如广告脚本），可以通过 try-catch 包装来捕获，但侵入性较强。

---

### Q6：你的错误指纹算法是怎么设计的？为什么不直接用 message 做 hash？

**推荐回答：**

只用 name + message 做 hash 有一个严重问题：**不同文件中可能抛出完全相同的 message**。

比如 `a.js` 第 10 行和 `b.js` 第 50 行都抛出 `"Cannot read property 'x' of undefined"`。用 message 聚合，两个不同位置的 bug 会被合并成一个 issue。修复一个后误以为全修了。

我参考了 Sentry 的 GroupingComponent 方案：将 Error.stack 解析为多个帧（frame，只用业务代码帧，一般取前 5 帧），提取每帧的 fileName 和 functionName 作为特征，连同 name + message 一起做 hash。这样不同位置的相同 message 会产生不同的 fingerprint。

**追问：为什么不包含行号？**

因为每次代码构建后行号都会变化，如果包含行号，同一个 bug 在不同版本中会被拆分成多个 issue，产生"误拆分"问题。fileName + functionName 在代码不做大重构的情况下是稳定的。

---

### Q7：Promise 内部的错误 window.addEventListener('error') 能捕获到吗？

**推荐回答：**

不能。Promise 内部的错误被 Promise 自身"吃掉"了，不会触发全局的 error 事件。

必须额外监听 `unhandledrejection` 事件：
```javascript
window.addEventListener('unhandledrejection', (event) => {
  // event.reason 就是 reject 的值
});
```

这也是为什么我在 jsError 插件中同时监听了 error 和 unhandledrejection 两个事件——形成两道防线。

---

## 三、性能监控类

### Q8：LCP 是怎么采集的？有什么注意事项？

**推荐回答：**

通过 PerformanceObserver 监听 `largest-contentful-paint` 类型。但有一个关键细节：**LCP 的值会随页面加载持续更新**。

如果页面先加载了一张小图片，后来又出现了一个更大的 hero image，那 LCP 会从小图片更新为 hero image。

我的实现是：持续记录最后一个 LCP 条目，在 `visibilitychange(hidden)` 事件触发时，上报最终值。

**加分回答：**

web-vitals 库的处理更完善———— 它还会在用户首次交互（按键、点击、滚动）时也确认 LCP 最终值。因为一旦用户开始交互，新出现的大元素已经不再是"首屏"的一部分了。

所以，LCP 最终值在**用户首次交互 或 页面隐藏**时确定。

---

### Q9：CLS 的"会话窗口"算法是什么？为什么需要它？

**推荐回答：**

CLS 的旧算法是简单累加所有布局偏移值，但这对长生命周期页面（如 SPA、无限滚动列表）不公平———— 页面停留越久，CLS 越高。

2021 年 Google 更新了算法，引入了"会话窗口"：
- 将连续的布局偏移（间隔 < 1 秒）分组为一个"会话窗口"
- 每个窗口最长 5 秒
- CLS = 所有窗口中值最大的那个窗口的偏移值之和

此外，`hadRecentInput` 为 true 的偏移（如用户点击按钮展开了一个面板）应被排除———— 这是用户预期内的布局变化。

---

### Q10：Navigation Timing Level 1 和 Level 2 有什么区别？

**推荐回答：**

Level 1（`performance.timing`）返回的是绝对时间戳（Unix epoch），计算耗时需要手动相减。且已被标记为 deprecated。

Level 2（`PerformanceNavigationTiming`，通过 `getEntriesByType('navigation')` 获取）返回的是相对于 `timeOrigin` 的高精度相对时间，使用更方便，精度更高。

我优先用 Level 2，不支持时降级到 Level 1。

---

### Q11：你采集了 Long Task，但怎么知道是哪段代码导致的？

**推荐回答：**

这是 Long Task API 当前的局限———— 它只能告诉你"有一个超过 50ms 的任务发生在某个时间点，持续了多久"，但无法像 DevTools Performance 面板那样追踪具体的调用栈。

我的做法是：通过 viewId 将 Long Task 与同一页面访问的请求、资源加载串联在一起。后端可以通过时序关系推断 Long Task 大概率是由哪个脚本加载或事件回调引起的。

**加分回答：**

Chrome 新推出的 Long Animation Frames API（LoAF），不遗漏任一帧（即使不满 50 ms），且提供了 `script` 数组，原生记录了该帧内执行的所有脚本的完整上下文，能直接定位问题代码，做到精准归因，是当前优化核心 Web Vital 指标 INP（Interaction to Next Paint，已取代 FID） 的首选工具。

---

## 四、数据上报类

### Q12：sendBeacon 为什么能在页面关闭后继续发送？原理是什么？

**推荐回答：**

sendBeacon 是浏览器提供的"fire-and-forget" API。调用 sendBeacon 时，浏览器会把数据交给**浏览器自身的网络线程**排队处理，而不是在当前页面的 JS 线程中发送。

即使页面的 JS 执行环境已经被销毁（标签页关闭），浏览器的网络线程仍然存在，会在后台完成数据发送。这就是为什么 sendBeacon 在页面卸载场景下比 XHR/fetch 可靠。

**追问：sendBeacon 有什么限制？**

- Payload 大小限制通常为 64KB
- 请求方法仅支持 POST
- 无法自定义请求头（但可以通过 Blob 设置 Content-Type）
- 无法获取响应内容

---

### Q13：为什么用 visibilitychange 而不只用 beforeunload？

**推荐回答：**

两个原因：
1. **移动端兼容性**：移动端浏览器在 app 切到后台、切换标签页时不一定触发 beforeunload，但一定触发 visibilitychange
2. **Google 官方推荐**：Google 明确建议用 visibilitychange 作为"页面可能终止"的首选信号，beforeunload 作为兜底

在我的 Reporter 中两个事件都监听了，visibilitychange 是主力，beforeunload 是保险。

---

### Q14：采样率设置为 0.1，怎么保证错误数据不被采样掉？

**推荐回答：**

在 Reporter 的 `_shouldSample` 方法中做了区分：

```javascript
_shouldSample(event) {
  if (event.type === 'error') return true;  // 错误数据永远 100% 上报
  return Math.random() < this.options.sampleRate;
}
```

性能和行为数据可以采样（因为统计分析只需要趋势，不需要全量），但错误数据必须全量上报，否则可能漏掉线上的严重 bug。

这也是 Sentry 的做法———— 他们的 `tracesSampleRate`（性能追踪采样率）和 `sampleRate`（错误采样率）是分开配置的。

---

## 五、极限追问类（区分 A 和 S 的问题）

### Q15：如果你的 SDK Hook 了 XHR/Fetch，而用户也 Hook 了（比如 axios 拦截器），会冲突吗？

**推荐回答：**

关键在于 **Hook 链的顺序**。我的 SDK 在 install 时会保存当时原生方法的引用，然后用新函数替换。如果用户的 axios 在 SDK 之前已经 Hook 了 XHR，那我保存的"原始"其实是 axios Hook 后的版本，调用链是：

```
SDK Hook → 用户 Hook → 原生 XHR
```

标准包裹式 Hook 遵循 **「后 Hook 先执行」** 的栈规则，这不会冲突。

但如果用户在 SDK 之后又直接覆盖 `XMLHttpRequest.prototype.open`，而不调用前置 Hook，我的 Hook 就会失效。

最佳实践是让 SDK 尽早初始化，在其他库 Hook 之前完成自己的 Hook，同时配以规范的 Hook 写法。

---

### Q16：如果网络断了，数据怎么处理？

**推荐回答：**

当前的实现中，网络断了数据就丢失了。如果要做离线缓存，方案是：

1. 上报失败时将数据存入 **IndexedDB**（容量大，异步操作）
2. 监听 `navigator.onLine` 状态 和 `online` DOM 事件
3. 网络恢复后从 IndexedDB 取出缓存数据重新上报
4. 设置 TTL（过期时间），超过一定时间的数据直接丢弃

用 IndexedDB 而不是 localStorage，因为：
- localStorage 是同步 API，大量读写会阻塞主线程
- localStorage 只有 5MB 限制
- IndexedDB 容量大得多，且是异步 API

---

### Q17：让你设计一个监控数据的后端，大致会怎么设计？

**推荐回答：**

```
SDK 上报 → Nginx (接入层，限流)
         → Kafka (消息队列，削峰)
         → Flink/流处理 (实时聚合：错误指纹聚合、指标计算)
         → ClickHouse (列式存储，适合海量监控数据的多维查询)
         → Grafana/自研看板 (可视化)

同时 Kafka → Elasticsearch (日志全文检索，慢会话分析)
```

选择 ClickHouse 而非 MySQL 的原因：监控数据是典型的"写多读少、时间序列、聚合查询"场景，列式存储比行式存储快几十倍。字节内部的监控也是用类似的架构。

---

### Q18：如果页面有 iframe（Inline Frame 内联框架，HTML 子页面，浏览器级别的运行环境隔离），你的 SDK 能监控到 iframe 内部的错误吗？

**推荐回答：**

分情况：
- **同域 iframe**：可以通过 iframe.contentWindow 注入 SDK 逻辑或监听其 error 事件
- **跨域 iframe**：完全无法访问，这是浏览器的安全策略。即使 iframe 内部报错，父页面也收不到任何信息
（同域：协议、域名、端口）

如果需要监控跨域 iframe，唯一的方案是让 iframe 页面自己也接入 SDK。

---

### Q19：你觉得这个项目还有什么可以改进的地方？

> 这是面试官测试你的自我认知和技术视野。诚实但有深度地回答。

**推荐回答：**

1. **Sourcemap 反解链路未实现**：当前上报的是压缩后的堆栈，生产环境需要配合构建工具上传 sourcemap，后端做反解
2. **没有实现 Session Replay**：像 Sentry 和 LogRocket 那样录制用户操作回放，帮助还原问题现场。核心技术是 rrweb（基于 MutationObserver 监听 DOM 树变化）
3. **采样策略可以更智能**：当前是简单随机采样，可以做头部采样（同一会话内数据一致）或尾部采样（后端根据是否有错误决定保留）
4. **没有做数据压缩**：大量上报数据可以用 gzip/brotli 压缩后再发送，减少带宽
5. **缺少 INP 指标**：FID 已逐步被 INP (Interaction to Next Paint) 替代，INP 衡量的是页面整个生命周期中最差的交互响应延迟

---

## 六、面试节奏建议

1. **自我介绍中主动提到这个项目**：用一句话概括———— "我设计了一个插件化的前端监控 SDK，覆盖异常、性能、请求等五个维度"
2. **准备 2 分钟的项目介绍**：架构设计 → 核心技术点 → 技术选型理由 → 遇到的难点
3. **准备深挖方向**：每个技术点都有"为什么这么做"和"还有什么方案"的答案
4. **不要怕说"不了解"**：面试官追问到你不会的地方是正常的，说"这个我还没深入研究，但我的初步思路是……" 比胡编强
