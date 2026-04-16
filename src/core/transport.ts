/**
 * Transport — 数据上报传输层
 *
 * 设计决策：多策略降级上报
 *
 * 方案对比：
 * 1. XMLHttpRequest
 *    - 优点：兼容性最好，支持同步请求
 *    - 缺点：页面卸载时请求会被取消，同步请求会阻塞页面
 * 2. fetch + keepalive
 *    - 优点：现代 API，keepalive 标志允许请求在页面关闭后继续
 *    - 缺点：keepalive 请求体积限制 64KB，IE 不支持
 * 3. navigator.sendBeacon
 *    - 优点：专为"页面卸载时可靠上报"设计，不阻塞卸载流程，浏览器保证尽力发送
 *    - 缺点：只能 POST，无法获取响应，payload 有大小限制（通常 64KB）
 * 4. Image (1x1 gif)
 *    - 优点：无跨域问题，极简，兼容所有浏览器
 *    - 缺点：只能 GET，URL 长度限制（~2KB），无法传输复杂数据
 *
 * 我们的策略（参考业界主流做法）：
 * - 正常上报：优先 sendBeacon（可靠），降级到 fetch + keepalive，再降级到 XMLHttpRequest
 * - 页面卸载时上报：强制使用 sendBeacon（这是它设计的本意）
 * - Image 像素点作为极端降级手段保留
 *
 * 为什么 sendBeacon 优先于 fetch？
 * sendBeacon 是浏览器级别的"fire-and-forget"，它把数据交给浏览器的网络线程排队发送，
 * 即使页面已经关闭，浏览器也会在后台完成发送。而 fetch 即使加了 keepalive，
 * 在某些浏览器实现中表现不如 sendBeacon 可靠。
 */

import type { MonitorClientInterface, MonitorEvent } from '../types';

export class Transport {
  private dsn: string;

  constructor(client: MonitorClientInterface) {
    this.dsn = client.options.dsn;
  }

  send(events: MonitorEvent[]): void {
    if (!this.dsn || events.length === 0) return;

    const payload = JSON.stringify({ events, timestamp: Date.now() });

    if (this._sendByBeacon(payload)) return;
    if (this._sendByFetch(payload)) return;
    this._sendByXHR(payload);
  }

  private _sendByBeacon(payload: string): boolean {
    if (!navigator.sendBeacon) return false;

    try {
      const blob = new Blob([payload], { type: 'application/json' });
      return navigator.sendBeacon(this.dsn, blob);
    } catch {
      return false;
    }
  }

  private _sendByFetch(payload: string): boolean {
    if (!window.fetch) return false;

    try {
      window.fetch(this.dsn, {
        method: 'POST',
        body: payload,
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
      }).catch(() => {});
      return true;
    } catch {
      return false;
    }
  }

  private _sendByXHR(payload: string): void {
    try {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', this.dsn, true);
      xhr.setRequestHeader('Content-Type', 'application/json');
      xhr.send(payload);
    } catch {
      // 静默失败 —— 监控 SDK 自身不应该产生错误噪声
    }
  }

  /**
   * 发送 Image 像素点（极端降级方案）
   * 适用于只需上报极少量关键数据的场景
   */
  sendByImage(url: string): void {
    try {
      const img = new Image();
      img.src = url;
    } catch {
      // noop
    }
  }
}
