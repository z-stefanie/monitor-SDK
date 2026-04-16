/**
 * Performance Plugin — 性能指标采集
 *
 * 设计决策：手动实现 Web Vitals 采集 vs 直接使用 web-vitals 库
 *
 * 方案对比：
 * 1. 直接依赖 Google web-vitals 库
 *    - 优点：指标计算精确，持续更新，处理了大量边界情况
 *    - 缺点：作为依赖增加 SDK 体积（~3KB gzip），且对于面试项目无法展示原理理解
 *
 * 2. 手动基于 PerformanceObserver 实现（本方案选择）
 *    - 优点：深度理解指标采集原理，面试时能解释每个指标怎么算出来的
 *    - 缺点：边界情况处理不如 web-vitals 完善（但 demo 项目可接受）
 *
 * 我们选择方案 2，因为"理解原理"比"调库"更有面试价值。
 * 生产环境中推荐使用 web-vitals 库（毕竟是 Google 官方维护的）。
 *
 * 采集的指标：
 * - FP  (First Paint)：首次任何像素绘制
 * - FCP (First Contentful Paint)：首次有内容的绘制
 * - LCP (Largest Contentful Paint)：最大内容绘制（核心指标）
 * - FID (First Input Delay)：首次输入延迟（核心指标）
 * - CLS (Cumulative Layout Shift)：累积布局偏移（核心指标）
 * - Navigation Timing：页面导航全链路各阶段耗时
 *
 * PerformanceObserver vs performance.getEntriesByType：
 * - getEntriesByType 只能获取已经发生的条目（轮询模式）
 * - PerformanceObserver 是推送模式，条目产生后自动回调（推荐）
 * - buffered: true 可以获取 observer 注册前就已产生的条目
 */

import type { MonitorPlugin, MonitorClientInterface, MetricRating, MetricName } from '../types';

export const performancePlugin: MonitorPlugin & {
  _observers: PerformanceObserver[];
  _observePaint(client: MonitorClientInterface): void;
  _observeLCP(client: MonitorClientInterface): void;
  _observeFID(client: MonitorClientInterface): void;
  _observeCLS(client: MonitorClientInterface): void;
  _observeLongTask(client: MonitorClientInterface): void;
  _collectNavigationTiming(client: MonitorClientInterface): void;
  _createObserver(type: string, callback: (entries: PerformanceEntryList) => void): PerformanceObserver | null;
  _rateMetric(name: string, value: number): MetricRating;
} = {
  name: 'performance',

  _observers: [],

  install(client: MonitorClientInterface): void {
    if (!window.PerformanceObserver) return;

    this._observePaint(client);
    this._observeLCP(client);
    this._observeFID(client);
    this._observeCLS(client);
    this._observeLongTask(client);
    this._collectNavigationTiming(client);
  },

  uninstall(): void {
    this._observers.forEach((ob) => ob.disconnect());
    this._observers = [];
  },

  /**
   * FP & FCP
   * 通过 PerformanceObserver 监听 entryType: 'paint'
   * 浏览器会产出两个 paint 条目：'first-paint' 和 'first-contentful-paint'
   */
  _observePaint(client: MonitorClientInterface): void {
    const ob = this._createObserver('paint', (entries) => {
      entries.forEach((entry) => {
        const metric = entry.name === 'first-paint' ? 'FP' : 'FCP';
        client.report({
          type: 'performance',
          subType: metric,
          value: Math.round(entry.startTime),
          rating: this._rateMetric(metric, entry.startTime),
        });
      });
    });
    if (ob) this._observers.push(ob);
  },

  /**
   * LCP (Largest Contentful Paint)
   *
   * LCP 会随着页面加载持续更新（后面出现更大的元素就覆盖前面的值），
   * 最终值在用户首次交互（点击/按键/滚动）或页面隐藏时确定。
   * 所以我们持续记录最后一个 LCP 条目，在 visibilitychange 时上报最终值。
   */
  _observeLCP(client: MonitorClientInterface): void {
    let lastEntry: PerformanceEntry | null = null;

    const ob = this._createObserver('largest-contentful-paint', (entries) => {
      lastEntry = entries[entries.length - 1];
    });

    if (!ob) return;
    this._observers.push(ob);

    const reportLCP = (): void => {
      if (!lastEntry) return;
      const lcpEntry = lastEntry as PerformanceEntry & { element?: Element; size?: number };
      client.report({
        type: 'performance',
        subType: 'LCP',
        value: Math.round(lcpEntry.startTime),
        element: lcpEntry.element?.tagName || '',
        size: lcpEntry.size,
        rating: this._rateMetric('LCP', lcpEntry.startTime),
      });
      lastEntry = null;
    };

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') reportLCP();
    }, { once: true });
  },

  /**
   * FID (First Input Delay)
   *
   * FID = 事件处理开始时间 - 事件触发时间
   * 即用户点击按钮后，浏览器多久才开始处理这个点击事件
   * 这个延迟通常是因为主线程被 JS 执行占据了
   *
   * 注：FID 已逐步被 INP 替代，但 FID 的实现更简单，适合作为学习项目
   */
  _observeFID(client: MonitorClientInterface): void {
    const ob = this._createObserver('first-input', (entries) => {
      const entry = entries[0] as PerformanceEventTiming;
      const fid = entry.processingStart - entry.startTime;

      client.report({
        type: 'performance',
        subType: 'FID',
        value: Math.round(fid),
        eventName: entry.name,
        rating: this._rateMetric('FID', fid),
      });
    });
    if (ob) this._observers.push(ob);
  },

  /**
   * CLS (Cumulative Layout Shift)
   *
   * CLS 计算规则（2021年更新后的"会话窗口"算法）：
   * - 将布局偏移按时间分成若干"会话窗口"（间隔 < 1s 且窗口总长 < 5s 的连续偏移）
   * - CLS = 最大会话窗口内的偏移值之和
   *
   * 每个 layout-shift 条目有一个 hadRecentInput 属性：
   * 如果偏移是用户主动操作（如点击展开菜单）引起的，hadRecentInput = true，应排除
   */
  _observeCLS(client: MonitorClientInterface): void {
    let clsValue = 0;
    let sessionEntries: PerformanceEntry[] = [];
    let sessionValue = 0;

    const ob = this._createObserver('layout-shift', (entries) => {
      entries.forEach((entry) => {
        const layoutEntry = entry as PerformanceEntry & { hadRecentInput?: boolean; value?: number };
        if (layoutEntry.hadRecentInput) return;

        const lastSessionEntry = sessionEntries[sessionEntries.length - 1];
        const gap = lastSessionEntry ? entry.startTime - lastSessionEntry.startTime : 0;

        if (sessionEntries.length > 0 && gap < 1000 && entry.startTime - sessionEntries[0].startTime < 5000) {
          sessionValue += layoutEntry.value || 0;
        } else {
          sessionValue = layoutEntry.value || 0;
          sessionEntries = [];
        }

        sessionEntries.push(entry);
        clsValue = Math.max(clsValue, sessionValue);
      });
    });

    if (!ob) return;
    this._observers.push(ob);

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        client.report({
          type: 'performance',
          subType: 'CLS',
          value: parseFloat(clsValue.toFixed(4)),
          rating: this._rateMetric('CLS', clsValue),
        });
      }
    }, { once: true });
  },

  /**
   * Long Task 监控
   *
   * 浏览器将超过 50ms 的主线程任务标记为 Long Task。
   * Long Task 是页面卡顿的直接原因——主线程被 JS 占据时无法响应用户操作。
   */
  _observeLongTask(client: MonitorClientInterface): void {
    const ob = this._createObserver('longtask', (entries) => {
      entries.forEach((entry) => {
        client.report({
          type: 'performance',
          subType: 'longTask',
          value: Math.round(entry.duration),
          startTime: Math.round(entry.startTime),
        });
      });
    });
    if (ob) this._observers.push(ob);
  },

  /**
   * Navigation Timing — 页面导航全链路各阶段耗时
   *
   * 这是最传统的页面性能分析手段。通过 Navigation Timing Level 2 API
   * 可以拆分出 DNS、TCP、TLS、TTFB、DOM 解析等各阶段耗时。
   */
  _collectNavigationTiming(client: MonitorClientInterface): void {
    const collectAndReport = (): void => {
      const entries = performance.getEntriesByType('navigation');
      const nav = entries[0] as PerformanceNavigationTiming | undefined;
      if (!nav) return;

      client.report({
        type: 'performance',
        subType: 'navigation',
        dns: Math.round(nav.domainLookupEnd - nav.domainLookupStart),
        tcp: Math.round(nav.connectEnd - nav.connectStart),
        ssl: nav.secureConnectionStart > 0 ? Math.round(nav.connectEnd - nav.secureConnectionStart) : 0,
        ttfb: Math.round(nav.responseStart - nav.requestStart),
        contentDownload: Math.round(nav.responseEnd - nav.responseStart),
        domParse: Math.round(nav.domInteractive - nav.responseEnd),
        domReady: Math.round(nav.domContentLoadedEventEnd - nav.fetchStart),
        pageLoad: Math.round(nav.loadEventStart - nav.fetchStart),
        redirectTime: Math.round(nav.redirectEnd - nav.redirectStart),
        transferSize: nav.transferSize || 0,
      });
    };

    if (document.readyState === 'complete') {
      setTimeout(collectAndReport, 0);
    } else {
      window.addEventListener('load', () => {
        setTimeout(collectAndReport, 0);
      });
    }
  },

  _createObserver(type: string, callback: (entries: PerformanceEntryList) => void): PerformanceObserver | null {
    try {
      const ob = new PerformanceObserver((list) => {
        callback(list.getEntries());
      });
      ob.observe({ type, buffered: true });
      return ob;
    } catch {
      return null;
    }
  },

  /**
   * 指标评级（参考 Google Web Vitals 阈值）
   * 返回 'good' / 'needs-improvement' / 'poor'
   */
  _rateMetric(name: string, value: number): MetricRating {
    const thresholds: Record<MetricName, [number, number]> = {
      FP: [1000, 3000],
      FCP: [1800, 3000],
      LCP: [2500, 4000],
      FID: [100, 300],
      CLS: [0.1, 0.25],
    };
    const bounds = thresholds[name as MetricName];
    if (!bounds) return 'good';
    const [good, poor] = bounds;
    if (value <= good) return 'good';
    if (value <= poor) return 'needs-improvement';
    return 'poor';
  },
};
