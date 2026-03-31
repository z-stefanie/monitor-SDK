# Monitor Web SDK

一款轻量级、插件化的前端性能监控 SDK。

## 功能覆盖

- **JS 异常监控**：运行时错误、Promise 拒绝、资源加载失败、预收集机制
- **性能指标采集**：FP、FCP、LCP、FID、CLS、Long Task、Navigation Timing
- **HTTP 请求监控**：XHR/Fetch Hook，请求耗时、状态码、成功率
- **静态资源监控**：Resource Timing 精确计时，资源加载失败检测
- **用户行为追踪**：PV、点击、SPA 路由变更、Console.error

## 快速开始

```javascript
import { createMonitor } from 'monitor-web-sdk';

const monitor = createMonitor({
  dsn: 'https://your-server.com/api/report',
  appId: 'my-app',
  sampleRate: 1,
});

monitor.on('beforeReport', (event) => {
  // 数据脱敏、过滤等自定义逻辑
  return event;
});

monitor.init();
```

## 运行示例

```bash
npm install
npm run dev
```

## 构建

```bash
npm run build
# 产出 dist/monitor-sdk.es.js (ESM) 和 dist/monitor-sdk.umd.js (UMD)
```

## 架构

```
src/
├── core/           # 核心层：Client、Transport、Reporter、Breadcrumb
├── plugins/        # 插件层：jsError、performance、httpRequest、resource、behavior
├── utils/          # 工具层：fingerprint、session、env、helpers
└── index.js        # 入口
```

## 文档

- [技术设计文档](./docs/TECHNICAL_DESIGN.md) — 每个技术决策的方案对比与选型理由
- [简历描述](./docs/RESUME.md) — SSP 级别的项目简历写法
- [面试 Q&A](./docs/INTERVIEW_QA.md) — 19 道真实面试追问及回答策略
