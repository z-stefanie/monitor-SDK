/**
 * Monitor Web SDK — 主入口
 *
 * 使用方式：
 *
 * import { createMonitor } from 'monitor-web-sdk';
 *
 * const monitor = createMonitor({
 *   dsn: 'https://your-server.com/api/report',
 *   appId: 'my-app',
 *   sampleRate: 1,        // 采样率 0~1，1 表示全量采集
 *   maxBreadcrumbs: 20,   // 面包屑最大条数
 *   reportInterval: 5000, // 批量上报间隔（ms）
 *   maxQueueSize: 10,     // 队列满多少条触发上报
 * });
 *
 * // 自定义钩子：上报前过滤敏感数据
 * monitor.on('beforeReport', (event) => {
 *   if (event.url?.includes('/internal/')) return false; // 丢弃内部接口
 *   return event;
 * });
 *
 * monitor.init();
 */

import { MonitorClient } from './core/client';
import { jsErrorPlugin } from './plugins/jsError';
import { performancePlugin } from './plugins/performance';
import { httpRequestPlugin } from './plugins/httpRequest';
import { resourcePlugin } from './plugins/resource';
import { behaviorPlugin } from './plugins/behavior';
import type { PartialMonitorOptions } from './types';

export function createMonitor(options: PartialMonitorOptions = {}): MonitorClient {
  const client = new MonitorClient(options);

  client
    .use(jsErrorPlugin)
    .use(performancePlugin)
    .use(httpRequestPlugin)
    .use(resourcePlugin)
    .use(behaviorPlugin);

  return client;
}

export { MonitorClient } from './core/client';
export { jsErrorPlugin } from './plugins/jsError';
export { performancePlugin } from './plugins/performance';
export { httpRequestPlugin } from './plugins/httpRequest';
export { resourcePlugin } from './plugins/resource';
export { behaviorPlugin } from './plugins/behavior';

export type {
  MonitorOptions,
  PartialMonitorOptions,
  MonitorEvent,
  MonitorPlugin,
  Breadcrumb,
  BreadcrumbInput,
  EnvInfo,
  StackFrame,
  EventType,
  MetricRating,
  MetricName,
  BeforeReportHook,
  AfterReportHook,
  HookName,
  MonitorClientInterface,
} from './types';

/**
 * 预收集代码片段（供用户内联到 HTML <head> 中同步执行）
 *
 * 使用方法：将 getPreCollectSnippet() 的返回值放入 <script> 标签中
 * 这段代码极小（< 500B），同步执行不会阻塞页面，但能捕获 SDK 加载前的错误
 */
export function getPreCollectSnippet(): string {
  return `(function(){var e=window.__MONITOR_PRE_ERRORS__=[];window.addEventListener('error',function(ev){e.push({message:ev.message,filename:ev.filename,lineno:ev.lineno,colno:ev.colno,error:ev.error,timestamp:Date.now()})});window.addEventListener('unhandledrejection',function(ev){e.push({message:ev.reason instanceof Error?ev.reason.message:String(ev.reason),error:ev.reason instanceof Error?ev.reason:null,timestamp:Date.now()})})})();`;
}
