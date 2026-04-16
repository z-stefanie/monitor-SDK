/**
 * HTTP Request Plugin — 请求监控（XHR + Fetch Hook）
 *
 * 设计决策：Hook 原生 API 而非使用 Service Worker 拦截
 *
 * 方案对比：
 * 1. Hook XMLHttpRequest + fetch（本方案选择，也是 Sentry/Slardar 的做法）
 *    - 优点：兼容性好，能获取请求参数和响应内容，实现直观
 *    - 缺点：计时包含了事件循环排队时间（不够精确），需要小心 hook 链问题
 *
 * 2. Service Worker 拦截
 *    - 优点：独立线程运行，不影响主线程，能拦截所有网络请求
 *    - 缺点：需要注册 SW（部署成本高），HTTPS only，作用域受限，
 *      不适合作为通用 SDK 的默认方案
 *
 * 3. Resource Timing API
 *    - 优点：时间最精确（精确到 DNS/TCP/TLS 各阶段）
 *    - 缺点：无法获取请求体/响应体/状态码等业务信息
 *
 * 我们的最终策略（和字节文章一致）：Hook XHR/Fetch 获取业务信息 + Resource Timing 获取精确计时
 * 本插件负责 Hook 部分，Resource Timing 由 resource 插件负责
 *
 * Hook 技巧：保存原始方法引用 → 用新函数替换 → 新函数内调用原始方法
 * 必须用 this（动态绑定），不能用箭头函数，否则 this 指向错误
 */

import { sanitizeUrl } from '../utils/helpers';
import type { MonitorPlugin, MonitorClientInterface } from '../types';

interface MonitorXHR extends XMLHttpRequest {
  _monitorInfo?: {
    method: string;
    url: string;
    startTime: number;
  };
}

export const httpRequestPlugin: MonitorPlugin & {
  _originalXHROpen: typeof XMLHttpRequest.prototype.open | null;
  _originalXHRSend: typeof XMLHttpRequest.prototype.send | null;
  _originalFetch: typeof window.fetch | null;
  _hookXHR(client: MonitorClientInterface): void;
  _hookFetch(client: MonitorClientInterface): void;
} = {
  name: 'httpRequest',

  _originalXHROpen: null,
  _originalXHRSend: null,
  _originalFetch: null,

  install(client: MonitorClientInterface): void {
    this._hookXHR(client);
    this._hookFetch(client);
  },

  uninstall(): void {
    if (this._originalXHROpen) {
      XMLHttpRequest.prototype.open = this._originalXHROpen;
    }
    if (this._originalXHRSend) {
      XMLHttpRequest.prototype.send = this._originalXHRSend;
    }
    if (this._originalFetch) {
      window.fetch = this._originalFetch;
    }
  },

  _hookXHR(client: MonitorClientInterface): void {
    const self = this;
    this._originalXHROpen = XMLHttpRequest.prototype.open;
    this._originalXHRSend = XMLHttpRequest.prototype.send;

    XMLHttpRequest.prototype.open = function (this: MonitorXHR, method: string, url: string | URL, ...args: unknown[]) {
      this._monitorInfo = {
        method: method.toUpperCase(),
        url: sanitizeUrl(typeof url === 'string' ? url : url.toString()),
        startTime: 0,
      };
      return self._originalXHROpen!.apply(this, [method, url, ...args] as Parameters<typeof XMLHttpRequest.prototype.open>);
    } as typeof XMLHttpRequest.prototype.open;

    XMLHttpRequest.prototype.send = function (this: MonitorXHR, body?: Document | XMLHttpRequestBodyInit | null) {
      if (!this._monitorInfo) {
        return self._originalXHRSend!.call(this, body);
      }

      if (client.options.dsn && this._monitorInfo.url.includes(client.options.dsn)) {
        return self._originalXHRSend!.call(this, body);
      }

      this._monitorInfo.startTime = Date.now();

      const onLoadEnd = (): void => {
        const info = this._monitorInfo!;
        const duration = Date.now() - info.startTime;

        client.breadcrumb.push({
          type: 'http',
          data: {
            method: info.method,
            url: info.url,
            status: this.status,
            duration,
          },
        });

        client.report({
          type: 'request',
          subType: 'xhr',
          method: info.method,
          url: info.url,
          status: this.status,
          statusText: this.statusText,
          duration,
          success: this.status >= 200 && this.status < 300,
          requestSize: body ? (typeof body === 'string' ? body.length : 0) : 0,
          responseSize: this.response ? (this.response as string).length || 0 : 0,
        });

        this.removeEventListener('loadend', onLoadEnd);
      };

      this.addEventListener('loadend', onLoadEnd);
      return self._originalXHRSend!.call(this, body);
    };
  },

  /**
   * Fetch Hook
   *
   * fetch 和 XHR 的关键差异：
   * - fetch 返回 Promise，错误处理模型不同（网络错误才 reject，4xx/5xx 不 reject）
   * - fetch 的 response.body 是 ReadableStream，只能读一次
   * - 需要 clone response 才能既读取内容又不影响业务代码
   */
  _hookFetch(client: MonitorClientInterface): void {
    if (!window.fetch) return;

    this._originalFetch = window.fetch;
    const originalFetch = this._originalFetch;

    window.fetch = function (input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
      const url = sanitizeUrl(typeof input === 'string' ? input : (input as Request).url || '');
      const method = (init?.method || ((input as Request).method) || 'GET').toUpperCase();

      if (client.options.dsn && url.includes(client.options.dsn)) {
        return originalFetch.apply(this, [input, init] as [RequestInfo | URL, RequestInit?]);
      }

      const startTime = Date.now();

      return originalFetch.apply(this, [input, init] as [RequestInfo | URL, RequestInit?]).then(
        (response: Response) => {
          const duration = Date.now() - startTime;

          client.breadcrumb.push({
            type: 'http',
            data: { method, url, status: response.status, duration },
          });

          client.report({
            type: 'request',
            subType: 'fetch',
            method,
            url,
            status: response.status,
            statusText: response.statusText,
            duration,
            success: response.ok,
          });

          return response;
        },
        (error: Error) => {
          const duration = Date.now() - startTime;

          client.breadcrumb.push({
            type: 'http',
            data: { method, url, status: 0, duration },
          });

          client.report({
            type: 'request',
            subType: 'fetch',
            method,
            url,
            status: 0,
            statusText: error.message,
            duration,
            success: false,
          });

          throw error;
        },
      );
    };
  },
};
