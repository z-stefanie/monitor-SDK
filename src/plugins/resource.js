/**
 * Resource Plugin — 静态资源加载监控
 *
 * 设计决策：Resource Timing API + error 事件捕获
 *
 * 两种关注点：
 * 1. 资源加载性能（Resource Timing）—— 每个资源的加载时间线
 * 2. 资源加载失败（error 事件）—— CSS/JS/图片加载 404 等
 *
 * Resource Timing 提供的精确阶段拆分（对比字节文章中的分析）：
 *
 * ┌─────────┬──────────┬─────────┬──────────┬───────────┬──────────┐
 * │ Redirect │   DNS    │   TCP   │   TLS    │  Request  │ Response │
 * │         │ Lookup   │ Connect │ Handshake│  (TTFB)   │ Download │
 * └─────────┴──────────┴─────────┴──────────┴───────────┴──────────┘
 *
 * 采集策略：
 * - 页面 load 前的资源：通过 PerformanceObserver(buffered: true) 获取历史条目
 * - 页面 load 后动态加载的资源：PerformanceObserver 持续监听
 *
 * 过滤策略：
 * - 过滤掉 SDK 自身上报请求（避免循环上报）
 * - 过滤掉体积过小的资源（如 1x1 tracking pixel）
 * - 只关注关键资源类型（js/css/img/font）
 */

import { getResourceType } from '../utils/helpers.js';

export const resourcePlugin = {
  name: 'resource',

  _observer: null,
  _errorHandler: null,

  install(client) {
    this._observeResourceTiming(client);
    this._listenResourceError(client);
  },

  uninstall() {
    if (this._observer) this._observer.disconnect();
    if (this._errorHandler) {
      window.removeEventListener('error', this._errorHandler, true);
    }
  },

  _observeResourceTiming(client) {
    if (!window.PerformanceObserver) return;

    try {
      this._observer = new PerformanceObserver((list) => {
        list.getEntries().forEach((entry) => {
          if (client.options.dsn && entry.name.includes(client.options.dsn)) return;

          const type = getResourceType(entry.initiatorType);
          if (type === 'beacon' || type === 'other') return;

          client.report({
            type: 'resource',
            subType: type,
            name: entry.name,
            duration: Math.round(entry.duration),
            dns: Math.round(entry.domainLookupEnd - entry.domainLookupStart),
            tcp: Math.round(entry.connectEnd - entry.connectStart),
            ttfb: Math.round(entry.responseStart - entry.requestStart),
            contentDownload: Math.round(entry.responseEnd - entry.responseStart),
            transferSize: entry.transferSize || 0,
            decodedBodySize: entry.decodedBodySize || 0,
            isCache: entry.transferSize === 0 && entry.decodedBodySize > 0,
            protocol: entry.nextHopProtocol || '',
          });
        });
      });

      this._observer.observe({ type: 'resource', buffered: true });
    } catch {
      // PerformanceObserver not supported for this type
    }
  },

  /**
   * 监听资源加载失败
   *
   * 关键点：资源加载错误（如 <img src="404.png">）不会冒泡到 window！
   * 只能在"捕获阶段"（第三个参数 true）监听到。
   * 通过判断 event.target 是否为 HTMLElement（而非 ErrorEvent）来区分。
   */
  _listenResourceError(client) {
    this._errorHandler = (event) => {
      const target = event.target || event.srcElement;
      if (!target) return;

      const isResourceElement =
        target instanceof HTMLScriptElement ||
        target instanceof HTMLLinkElement ||
        target instanceof HTMLImageElement ||
        target instanceof HTMLVideoElement ||
        target instanceof HTMLAudioElement;

      if (!isResourceElement) return;

      const src = target.src || target.href || '';
      if (!src) return;

      client.breadcrumb.push({
        type: 'resource-error',
        data: { tagName: target.tagName, src },
      });

      client.report({
        type: 'error',
        subType: 'resource',
        tagName: target.tagName.toLowerCase(),
        src,
        message: `Failed to load ${target.tagName.toLowerCase()}: ${src}`,
      });
    };

    window.addEventListener('error', this._errorHandler, true);
  },
};
