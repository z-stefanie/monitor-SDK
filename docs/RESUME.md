# 简历项目描述 — SSP Offer 级别

## 写法原则

简历项目描述的核心是让面试官：
1. **快速判断技术深度**：不要写"使用了 xxx 技术"，要写"通过 xxx 解决了 yyy 问题"
2. **引出追问欲望**：留下钩子，让面试官想问"你怎么做的？为什么这么做？"
3. **体现工程思维**：不只是功能实现，还要体现对方案选型、架构设计、性能优化的思考

---

## 简历描述（推荐版本）

### 前端性能监控 SDK

- 从零设计并实现了一款**插件化架构**的前端监控 SDK，覆盖 JS 异常捕获、Web Vitals 性能指标采集、HTTP 请求监控、静态资源监控和用户行为追踪五大维度，最终产物仅 **5KB gzip**
- 设计了**核心层（Client）+ 插件层**的解耦架构，借鉴 Sentry Integration 和字节 Slardar 的事件驱动模型，通过 **IOC 控制反转**实现插件注册与生命周期钩子机制（beforeReport/afterReport），支持数据脱敏和自定义处理
- 基于 **PerformanceObserver** 手动实现了 FCP、LCP、FID、CLS 等 Web Vitals 核心指标的采集，深度理解了 LCP 持续更新机制和 CLS 会话窗口算法
- 实现了参考 **Sentry GroupingComponent** 的错误指纹算法，通过解析 Error.stack 提取多帧特征（fileName + functionName）生成 fingerprint，解决了 name+message 聚合导致的误合并问题
- 设计了 **sendBeacon → fetch(keepalive) → XHR** 三级降级上报策略，结合 visibilitychange + beforeunload 双重监听，确保页面卸载时数据不丢失
- 实现了**定时批量上报 + 错误即时上报 + 队列满载 flush** 的组合策略，配合可配置采样率（错误数据不采样），平衡了上报实时性与网络开销
- 通过 **sessionId + viewId 双层标识**实现了同一次页面访问内全部数据的串联能力，为后端瀑布图分析和慢会话定位提供数据基础

---

## 简历描述（精简版，适合项目经历空间有限时）

### 前端性能监控 SDK

- 设计并实现了插件化架构的前端监控 SDK（5KB gzip），覆盖异常捕获、Web Vitals、请求监控、资源监控、行为追踪五大维度
- 手动实现 LCP/FID/CLS 等核心指标采集（PerformanceObserver），参考 Sentry 设计了基于 Stack Trace 帧特征的错误指纹聚合算法
- 实现 sendBeacon 三级降级上报策略 + 批量/即时混合上报 + 可配置采样率，通过 sessionId/viewId 双层标识支持全链路数据串联

---

## 关键词提炼（方便 HR 和面试官快速定位你的技术栈）

`SDK架构设计` `插件化` `PerformanceObserver` `Web Vitals` `Error Monitoring` `sendBeacon` `数据采样` `XHR/Fetch Hook` `用户行为追踪` `性能优化`
