/**
 * MonitorClient — SDK 核心调度中心
 *
 * 设计决策：采用"插件化架构 + 生命周期钩子"模式
 *
 * 方案对比：
 * 1. 单体 SDK（如早期 Fundebug）：所有采集逻辑写在一起
 *    - 优点：简单直接  缺点：无法按需加载，改一个功能可能影响全局
 * 2. Integration 模式（Sentry）：每个功能是一个 Integration，通过 setupOnce 注册
 *    - 优点：解耦良好  缺点：Integration 之间通信依赖 Hub，概念较重
 * 3. 事件驱动 + 插件化（字节 Slardar）：Client 作为数据流管道，插件通过生命周期钩子介入
 *    - 优点：平台无关，高度可扩展  缺点：设计成本高
 *
 * 我们的选择：方案 3，因为：
 * - 插件可独立开发、测试、按需加载，体现 "关注点分离" 原则
 * - 生命周期钩子让使用者能在数据流的每个阶段介入（如 beforeReport 丢弃敏感数据）
 * - 核心层不关心"采集什么"，只关心"怎么流转和上报"，实现了 IOC（控制反转）
 */

import { Reporter } from './reporter';
import { BreadcrumbManager } from './breadcrumb';
import { SessionManager } from '../utils/session';
import { getEnvInfo } from '../utils/env';
import type {
  MonitorOptions,
  PartialMonitorOptions,
  MonitorPlugin,
  MonitorEvent,
  EventType,
  Hooks,
  HookName,
  BeforeReportHook,
  AfterReportHook,
  EnvInfo,
} from '../types';

const defaultOptions: MonitorOptions = {
  dsn: '',
  appId: '',
  sampleRate: 1,
  maxBreadcrumbs: 20,
  reportInterval: 5000,
  maxQueueSize: 10,
  enabled: true,
};

export class MonitorClient {
  options: MonitorOptions;
  plugins: Map<string, MonitorPlugin>;
  hooks: Hooks;
  session: SessionManager;
  breadcrumb: BreadcrumbManager;
  reporter: Reporter;
  private _envInfo: EnvInfo | null;
  private _initialized: boolean;

  constructor(options: PartialMonitorOptions = {}) {
    this.options = { ...defaultOptions, ...options };
    this.plugins = new Map();
    this.hooks = { beforeReport: [], afterReport: [] };
    this.session = new SessionManager();
    this.breadcrumb = new BreadcrumbManager(this.options.maxBreadcrumbs);
    this.reporter = new Reporter(this);
    this._envInfo = null;
    this._initialized = false;
  }

  /**
   * 注册插件
   * 链式调用设计：client.use(errorPlugin).use(perfPlugin)
   */
  use(plugin: MonitorPlugin): this {
    if (this.plugins.has(plugin.name)) return this;

    this.plugins.set(plugin.name, plugin);

    if (this._initialized) {
      plugin.install(this);
    }

    return this;
  }

  /**
   * 注册生命周期钩子
   * beforeReport: 上报前可修改/丢弃数据（return false 则丢弃）
   * afterReport: 上报后的回调，可用于日志/调试
   */
  on(hookName: 'beforeReport', fn: BeforeReportHook): this;
  on(hookName: 'afterReport', fn: AfterReportHook): this;
  on(hookName: HookName, fn: BeforeReportHook | AfterReportHook): this {
    if (hookName === 'beforeReport') {
      this.hooks.beforeReport.push(fn as BeforeReportHook);
    } else if (hookName === 'afterReport') {
      this.hooks.afterReport.push(fn as AfterReportHook);
    }
    return this;
  }

  init(): void {
    if (this._initialized || !this.options.enabled) return;

    this._envInfo = getEnvInfo();

    for (const [, plugin] of this.plugins) {
      plugin.install(this);
    }

    this._initialized = true;
    this._consumePreCollectedErrors();
  }

  /**
   * 预收集错误消费机制
   *
   * 字节 Slardar 方案：在 HTML 中内联极小的 snippet 同步执行，
   * 将 SDK 加载前发生的错误暂存到全局队列，SDK 就位后回放消费。
   * 这样既不阻塞页面加载（SDK 本身异步加载），又不丢失早期错误。
   */
  private _consumePreCollectedErrors(): void {
    const preErrors = window.__MONITOR_PRE_ERRORS__;
    if (!Array.isArray(preErrors)) return;

    preErrors.forEach((err) => {
      this.report({
        type: 'error',
        subType: 'js',
        message: err.message || 'Unknown pre-collected error',
        filename: err.filename || '',
        lineno: err.lineno || 0,
        colno: err.colno || 0,
        stack: err.error?.stack || '',
        timestamp: err.timestamp || Date.now(),
      });
    });

    window.__MONITOR_PRE_ERRORS__ = [];
  }

  /**
   * 统一上报入口 — 所有插件的数据最终都流经这里
   *
   * 数据流：插件产出事件 → beforeReport 钩子 → 注入公共上下文 → Reporter 队列 → afterReport
   */
  report(eventData: Partial<MonitorEvent> & { type: EventType }): void {
    if (!this.options.enabled) return;

    let processed: MonitorEvent = { ...eventData, subType: eventData.subType || '' };

    for (const hook of this.hooks.beforeReport) {
      const result = hook(processed);
      if (result === false) return;
      if (result && typeof result === 'object') processed = result;
    }

    processed.appId = this.options.appId;
    processed.sessionId = this.session.getSessionId();
    processed.viewId = this.session.getViewId();
    processed.timestamp = processed.timestamp || Date.now();
    processed.env = this._envInfo;
    processed.breadcrumbs = this.breadcrumb.getStack();

    this.reporter.add(processed);

    for (const hook of this.hooks.afterReport) {
      hook(processed);
    }
  }

  /**
   * SPA 路由变更时调用，生成新的 viewId
   * viewId 是串联"一次页面访问内所有数据"的核心标识
   */
  startNewView(route: string): void {
    this.session.renewViewId();
    this.breadcrumb.push({ type: 'route', data: { to: route }, timestamp: Date.now() });
  }

  destroy(): void {
    for (const [, plugin] of this.plugins) {
      if (typeof plugin.uninstall === 'function') {
        plugin.uninstall();
      }
    }
    this.reporter.destroy();
    this.plugins.clear();
    this._initialized = false;
  }
}
