# 前端性能监控 SDK — 技术设计文档

## 一、项目概述

一款轻量级、插件化的前端性能监控 SDK，覆盖 JS 异常捕获、性能指标采集、HTTP 请求监控、静态资源监控和用户行为追踪五大维度。

**核心设计理念：**
- **插件化架构**：采集逻辑与核心框架解耦，按需加载
- **低侵入性**：异步加载 + 预收集机制，对页面首屏性能零影响
- **数据可靠**：多策略降级上报 + 页面卸载兜底，保证数据不丢失
- **可观测性**：sessionId + viewId 串联机制，支持单次访问的全链路追溯

---

## 二、整体架构

```
                    ┌─────────────────────────────────┐
                    │          createMonitor()         │
                    │          (SDK 入口)               │
                    └────────────┬────────────────────┘
                                 │
                    ┌────────────▼────────────────────┐
                    │         MonitorClient            │
                    │  ┌────────┐  ┌──────────────┐   │
                    │  │ Plugins │  │  Lifecycle    │   │
                    │  │  Map   │  │  Hooks        │   │
                    │  └───┬────┘  └──────┬───────┘   │
                    │      │              │            │
                    │  ┌───▼──────────────▼───────┐   │
                    │  │     report(event)         │   │
                    │  │  beforeReport → 注入上下文  │   │
                    │  │  → Reporter → afterReport  │   │
                    │  └──────────┬───────────────┘   │
                    │             │                    │
                    │  ┌──────────▼───────────────┐   │
                    │  │  Reporter (批处理/采样)    │   │
                    │  └──────────┬───────────────┘   │
                    │             │                    │
                    │  ┌──────────▼───────────────┐   │
                    │  │  Transport (上报通道)      │   │
                    │  │  sendBeacon → fetch → XHR  │   │
                    │  └─────────────────────────┘   │
                    └─────────────────────────────────┘

  ┌──────────────────────────────────────────────────────────┐
  │                        Plugins                            │
  │                                                          │
  │  ┌─────────┐ ┌──────────┐ ┌────────┐ ┌────────┐ ┌────┐ │
  │  │jsError  │ │performance│ │ http   │ │resource│ │行为 │ │
  │  │Plugin   │ │Plugin     │ │Request │ │Plugin  │ │Plugin│ │
  │  │         │ │           │ │Plugin  │ │        │ │     │ │
  │  │·JS错误  │ │·FP/FCP    │ │·XHR    │ │·Timing │ │·PV  │ │
  │  │·Promise │ │·LCP/FID   │ │·Fetch  │ │·加载   │ │·点击│ │
  │  │·指纹    │ │·CLS       │ │·Hook   │ │·失败   │ │·路由│ │
  │  │         │ │·LongTask  │ │        │ │        │ │     │ │
  │  └─────────┘ │·Navigation│ └────────┘ └────────┘ └────┘ │
  │              └──────────┘                                 │
  └──────────────────────────────────────────────────────────┘
```

---

## 三、核心技术决策详解

### 3.1 SDK 架构：为什么选择插件化？

| 方案 | 代表项目 | 优点 | 缺点 |
|------|---------|------|------|
| 单体 SDK | 早期 Fundebug | 简单直接 | 无法按需加载，改一个功能影响全局 |
| Integration 模式 | Sentry | 解耦良好 | Hub 概念较重，学习成本高 |
| **事件驱动 + 插件化** | **字节 Slardar** | **平台无关，高度可扩展，IOC** | 设计成本较高 |

**我们选择方案 3** 的原因：
1. **关注点分离**：每个插件只关心自己的采集逻辑，通过 `client.report()` 向核心上报数据
2. **按需加载**：不需要某个功能时，不 `.use()` 即可，不会有多余代码
3. **可测试性**：每个插件可独立单元测试
4. **IOC 控制反转**：插件不关心数据怎么上报、怎么批处理，只调用 `client.report()`

### 3.2 数据上报：为什么 sendBeacon 优先？

| 方案 | 页面卸载可靠性 | 可获取响应 | Payload 限制 | 跨域处理 |
|------|--------------|-----------|-------------|---------|
| XMLHttpRequest | ❌ 会被取消 | ✅ | 无 | 需 CORS |
| fetch + keepalive | ⚠️ 部分浏览器 | ✅ | 64KB | 需 CORS |
| **navigator.sendBeacon** | **✅ 浏览器保证** | ❌ | 64KB | 自动 |
| Image (1x1 gif) | ✅ | ❌ | ~2KB | 无需 |

**关键洞察**：前端监控数据的上报是"只写"的（fire-and-forget），不需要读取响应。sendBeacon 正是为此设计，它将数据提交给浏览器的网络线程排队，即使页面已关闭也能完成发送。

**降级策略**：`sendBeacon` → `fetch(keepalive)` → `XMLHttpRequest`

### 3.3 批量上报 vs 即时上报

| 方案 | 优点 | 缺点 |
|------|------|------|
| 即时上报 | 实时性最高 | 大量零散请求，消耗带宽 |
| **定时批量上报** | **合并请求，减少网络开销** | 有延迟 |
| requestIdleCallback | 利用浏览器空闲时间 | Safari 不支持，时机不可控 |

**我们的组合策略：**
- 错误数据**即时上报**（线上问题分秒必争）
- 性能/行为数据**定时批量上报**（可配置间隔，默认 5 秒）
- 队列满时提前 flush（防止内存膨胀）
- `visibilitychange(hidden)` + `beforeunload` 触发最终 flush

**为什么用 visibilitychange 而不只用 beforeunload？**
移动端浏览器在切后台时不一定触发 beforeunload，但一定触发 visibilitychange。Google 官方推荐以 visibilitychange 作为"页面生命周期终止"的首选事件。

### 3.4 错误捕获：三道防线

| 层级 | 机制 | 捕获范围 |
|------|------|---------|
| 第一道 | `addEventListener('error', fn, true)` | 同步 JS 错误 + 资源加载错误 |
| 第二道 | `addEventListener('unhandledrejection')` | 未处理的 Promise 拒绝 |
| 第三道 | 预收集 Snippet | SDK 加载前发生的错误 |

**为什么用捕获阶段（第三个参数 true）？**
`<img>` / `<script>` 等元素的加载错误**不会冒泡**到 window，只能在捕获阶段拦截。通过判断 `event.target` 是否为 `HTMLElement` 来区分 JS 错误和资源错误。

**跨域脚本 "Script error." 问题：**
当引入第三方 CDN 上的 JS 抛出错误时，浏览器出于安全策略只返回 `"Script error."`。解决方案：`<script>` 标签添加 `crossorigin="anonymous"`，CDN 返回 `Access-Control-Allow-Origin` 头。

### 3.5 错误指纹：为什么不能只用 name + message？

**反例**：`a.js` 第 10 行和 `b.js` 第 50 行都抛出 `TypeError: Cannot read property 'x' of undefined`。用 name + message 聚合，两个完全不同位置的 bug 会被合并为一个 issue，修复一个后误以为全修了。

**我们的做法（参考 Sentry GroupingComponent）：**
```
fingerprint = hash(
  name + message + 
  frame[0].fileName + frame[0].functionName +
  frame[1].fileName + frame[1].functionName + ...
)
```

**为什么不包含行号？** 因为每次构建后代码行号都会变，同一个 bug 在不同版本中行号不同，如果包含行号，同一个 bug 会被拆分为多个 issue。

### 3.6 性能指标采集：手动实现 vs web-vitals 库

| 方案 | 优点 | 缺点 |
|------|------|------|
| 直接用 web-vitals | 指标精确，Google 官方维护 | 增加依赖，无法展示原理理解 |
| **手动基于 PerformanceObserver** | **深度理解原理** | 边界处理不如 web-vitals 完善 |

**我们选择手动实现**，因为面试项目的价值在于展示对原理的理解。生产环境推荐 web-vitals。

**LCP 的采集细节**：LCP 值会随页面加载持续更新（后出现更大元素就覆盖），最终值在用户首次交互或页面隐藏时确定。所以必须持续记录最后一个 LCP 条目，在 `visibilitychange` 时上报。

**CLS 的"会话窗口"算法（2021年更新）**：将布局偏移按时间分成会话窗口（间隔 < 1s 且总长 < 5s），CLS = 最大窗口内偏移值之和。排除 `hadRecentInput` 为 true 的偏移（用户主动操作引起的）。

### 3.7 请求监控：Hook 原生 API 的技巧

**为什么不用 Service Worker？**
- SW 需要单独注册和部署，增加接入成本
- SW 只在 HTTPS 下工作
- SW 有作用域限制
- 不适合作为通用 SDK 的默认方案

**Hook XHR 的关键注意事项：**
1. 保存原始方法引用 → 替换 → 内部调用原始方法
2. 必须用 `function` 声明（不能用箭头函数），因为需要正确的 `this` 绑定
3. 必须过滤掉 SDK 自身的上报请求（`url.includes(dsn)`），避免死循环

### 3.8 会话管理：sessionId + viewId 双层标识

| ID | 维度 | 作用 | 存储 |
|----|------|------|------|
| sessionId | 标签页级别 | 串联用户整个访问路径 | sessionStorage |
| viewId | 页面/路由级别 | 串联单次页面访问内的全部数据 | 内存 |

**viewId 是字节文章中"慢会话分析"和"瀑布图"的核心实现**：后端通过 viewId 将同一次页面访问的 PV、请求、资源、错误、Long Task 全部串联，生成时序瀑布图进行瓶颈定位。

### 3.9 SDK 加载策略：预收集机制

```html
<!-- 1. 在 <head> 中同步内联极小的 snippet（< 500B） -->
<script>
(function(){var e=window.__MONITOR_PRE_ERRORS__=[];
window.addEventListener('error',function(ev){e.push({...})});
window.addEventListener('unhandledrejection',function(ev){e.push({...})})})();
</script>

<!-- 2. SDK 本身异步加载（不阻塞页面） -->
<script async src="monitor-sdk.js"></script>
```

**为什么需要预收集？** 如果 SDK 是异步加载的（为了不阻塞页面），那 SDK 加载之前发生的错误就捕获不到。预收集 snippet 同步执行，将早期错误暂存到全局数组，SDK 就位后回放消费。

---

## 四、数据流全链路

```
用户操作 / 页面事件
       │
       ▼
  Plugin 捕获并格式化
       │
       ▼
  client.report(eventData)
       │
       ▼
  beforeReport 钩子链
  (可修改/丢弃/脱敏)
       │
       ▼
  注入公共上下文
  (appId, sessionId, viewId, env, breadcrumbs, timestamp)
       │
       ▼
  Reporter 队列
  (采样判断 → 入队 → 定时/满队/即时 flush)
       │
       ▼
  Transport 发送
  (sendBeacon → fetch → XHR 降级)
       │
       ▼
  后端接收 & 存储
```

---

## 五、生产环境进阶（面试扩展话题）

以下是 demo 中未实现但面试中可能被追问的方向：

### 5.1 Sourcemap 反解
- 构建时通过 webpack/vite 插件上传 sourcemap 到监控平台后端
- 后端收到错误后，用 mozilla/source-map 库将压缩后的堆栈反解为源码位置
- sourcemap 不放线上（安全考虑）

### 5.2 处理人自动分配
- 通过 sourcemap 反解到源码文件 + 行号
- 调用 GitLab/GitHub open-api 进行 git blame
- 关联版本（构建时上报 git commit），确保 blame 的文件版本与线上一致

### 5.3 报警系统
- **宏观报警**：错误率/数量超阈值 → 归因维度（top3 错误）→ 通知
- **微观报警**：新增异常（fingerprint 首次出现）→ 即时通知
- 样本量阈值（防止小流量误报）

### 5.4 SDK 体积优化
- Tree-shaking：ES Module 格式 + sideEffects: false
- 同步插件 vs 异步插件：关键采集同步加载，非关键采集远程异步加载
- 字节实践：SDK 首包从 63KB 优化到 34KB

### 5.5 采样策略进阶
- 头部采样（Head-based sampling）：在会话开始时决定是否采样，同一会话内所有数据保持一致
- 尾部采样（Tail-based sampling）：在后端根据数据特征决定是否保留（如只保留有错误的会话）
