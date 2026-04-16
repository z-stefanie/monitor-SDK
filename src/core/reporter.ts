/**
 * Reporter — 数据上报调度器（批处理 + 采样 + 缓冲区管理）
 *
 * 设计决策：定时批量上报 + 关键事件即时上报 + 页面卸载兜底
 *
 * 方案对比：
 * 1. 即时上报：每产生一条数据立即发送
 *    - 优点：实时性最高
 *    - 缺点：大量零散请求，消耗带宽，影响业务请求性能
 * 2. 定时批量上报（本方案选择）
 *    - 优点：合并请求减少网络开销，可配置上报间隔
 *    - 缺点：有延迟，需要处理页面卸载时的数据丢失
 * 3. requestIdleCallback 批量上报
 *    - 优点：利用浏览器空闲时间，对主线程影响最小
 *    - 缺点：空闲时间不可预测，可能导致数据积压；Safari 不支持
 *
 * 我们的组合策略：
 * - 错误类数据（type === 'error'）即时上报 —— 线上错误分秒必争
 * - 性能/行为数据定时批量上报 —— 减少请求数
 * - 队列满时提前 flush —— 防止内存膨胀
 * - 页面 visibilitychange（hidden）+ beforeunload 触发最终 flush —— 防丢数据
 *
 * 为什么用 visibilitychange 而不只用 beforeunload？
 * 移动端浏览器在切后台时不一定触发 beforeunload，但一定触发 visibilitychange。
 * Google 官方推荐以 visibilitychange 作为"页面生命周期终止"的首选监听事件。
 *
 * 采样策略：
 * - 随机采样（sampleRate），对高流量场景做成本控制
 * - 错误数据不采样，保证 100% 上报 —— 参考 Sentry 的做法
 */

import { Transport } from './transport';
import type { MonitorClientInterface, MonitorEvent } from '../types';

export class Reporter {
  private client: MonitorClientInterface;
  private queue: MonitorEvent[];
  private timer: ReturnType<typeof setTimeout> | null;
  private transport: Transport;

  constructor(client: MonitorClientInterface) {
    this.client = client;
    this.queue = [];
    this.timer = null;
    this.transport = new Transport(client);

    this._bindUnloadEvents();
  }

  add(event: MonitorEvent): void {
    if (!this._shouldSample(event)) return;

    this.queue.push(event);

    if (event.type === 'error') {
      this.flush();
      return;
    }

    if (this.queue.length >= this.client.options.maxQueueSize) {
      this.flush();
      return;
    }

    this._scheduleFlush();
  }

  flush(): void {
    if (this.queue.length === 0) return;

    const events = this.queue.splice(0);
    this.transport.send(events);

    this._clearTimer();
  }

  destroy(): void {
    this.flush();
    this._clearTimer();
    this._unbindUnloadEvents();
  }

  private _shouldSample(event: MonitorEvent): boolean {
    if (event.type === 'error') return true;
    return Math.random() < this.client.options.sampleRate;
  }

  private _scheduleFlush(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.flush();
    }, this.client.options.reportInterval);
  }

  private _clearTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private _onVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') {
      this.flush();
    }
  };

  private _onBeforeUnload = (): void => {
    this.flush();
  };

  private _bindUnloadEvents(): void {
    document.addEventListener('visibilitychange', this._onVisibilityChange);
    window.addEventListener('beforeunload', this._onBeforeUnload);
  }

  private _unbindUnloadEvents(): void {
    document.removeEventListener('visibilitychange', this._onVisibilityChange);
    window.removeEventListener('beforeunload', this._onBeforeUnload);
  }
}
