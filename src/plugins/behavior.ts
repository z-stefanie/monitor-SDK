/**
 * Behavior Plugin — 用户行为追踪
 *
 * 采集维度：
 * 1. PV (Page View) —— 页面访问量，最基础的业务指标
 * 2. 点击行为 —— 记录用户点击了什么元素（用于还原操作路径）
 * 3. 路由变更（SPA）—— 监听 pushState/replaceState/popstate
 * 4. Console 拦截 —— 捕获 console.error 作为补充错误信息
 *
 * SPA 路由监控方案对比：
 * 1. 监听 hashchange 事件
 *    - 只能捕获 hash 路由（/#/xxx），对 history 路由无效
 *
 * 2. Hook history.pushState / replaceState + 监听 popstate（本方案选择）
 *    - pushState/replaceState 不会触发任何事件（这是个坑！）
 *    - 必须 hook 这两个方法，在调用原方法后手动触发自定义事件
 *    - popstate 监听浏览器前进/后退
 *    - 覆盖了 history 和 hash 两种路由模式
 *
 * 3. MutationObserver 监听 DOM 变化推断路由
 *    - 过于间接，性能开销大，不推荐
 *
 * 点击行为记录的深度：
 * 我们只记录元素的 tagName + className + innerText（截取前 50 字符）
 * 不记录完整 DOM 路径（xpath），因为那对 React 等框架意义不大（DOM 结构不稳定）
 */

import type { MonitorPlugin, MonitorClientInterface } from '../types';

interface BehaviorHandlers {
  click?: (event: MouseEvent) => void;
  popstate?: () => void;
  hashchange?: () => void;
}

export const behaviorPlugin: MonitorPlugin & {
  _handlers: BehaviorHandlers | null;
  _originalPushState: typeof history.pushState | null;
  _originalReplaceState: typeof history.replaceState | null;
  _originalConsoleError: typeof console.error | null;
  _reportPV(client: MonitorClientInterface): void;
  _trackClick(client: MonitorClientInterface): void;
  _trackRouteChange(client: MonitorClientInterface): void;
  _trackConsoleError(client: MonitorClientInterface): void;
} = {
  name: 'behavior',

  _handlers: null,
  _originalPushState: null,
  _originalReplaceState: null,
  _originalConsoleError: null,

  install(client: MonitorClientInterface): void {
    this._handlers = {};
    this._reportPV(client);
    this._trackClick(client);
    this._trackRouteChange(client);
    this._trackConsoleError(client);
  },

  uninstall(): void {
    if (!this._handlers) return;

    if (this._handlers.click) {
      document.removeEventListener('click', this._handlers.click as EventListener, true);
    }
    if (this._handlers.popstate) {
      window.removeEventListener('popstate', this._handlers.popstate);
    }
    if (this._handlers.hashchange) {
      window.removeEventListener('hashchange', this._handlers.hashchange);
    }
    if (this._originalPushState) {
      history.pushState = this._originalPushState;
    }
    if (this._originalReplaceState) {
      history.replaceState = this._originalReplaceState;
    }
    if (this._originalConsoleError) {
      console.error = this._originalConsoleError;
    }

    this._handlers = null;
  },

  _reportPV(client: MonitorClientInterface): void {
    client.report({
      type: 'behavior',
      subType: 'pv',
      url: window.location.href,
      referrer: document.referrer,
      title: document.title,
    });
  },

  _trackClick(client: MonitorClientInterface): void {
    this._handlers!.click = (event: MouseEvent): void => {
      const target = event.target as HTMLElement | null;
      if (!target || !target.tagName) return;

      const info = {
        tagName: target.tagName.toLowerCase(),
        className: target.className ? String(target.className).slice(0, 100) : '',
        id: target.id || '',
        innerText: (target.innerText || '').slice(0, 50),
      };

      client.breadcrumb.push({
        type: 'click',
        data: info,
      });

      client.report({
        type: 'behavior',
        subType: 'click',
        ...info,
      });
    };

    document.addEventListener('click', this._handlers!.click as EventListener, true);
  },

  /**
   * SPA 路由变更追踪
   *
   * 为什么要 hook pushState/replaceState？
   * 因为调用 history.pushState() 只会改变 URL，不会触发任何事件！
   * 这是 History API 的设计（popstate 只在浏览器前进/后退时触发）。
   * 所以必须手动劫持 pushState/replaceState，在调用后通知 SDK。
   */
  _trackRouteChange(client: MonitorClientInterface): void {
    let lastHref = window.location.href;

    const handleRouteChange = (): void => {
      const currentHref = window.location.href;
      if (currentHref === lastHref) return;

      client.breadcrumb.push({
        type: 'route',
        data: { from: lastHref, to: currentHref },
      });

      client.report({
        type: 'behavior',
        subType: 'routeChange',
        from: lastHref,
        to: currentHref,
      });

      client.startNewView(currentHref);
      lastHref = currentHref;
    };

    this._originalPushState = history.pushState;
    this._originalReplaceState = history.replaceState;

    history.pushState = (...args: Parameters<typeof history.pushState>): void => {
      this._originalPushState!.apply(history, args);
      handleRouteChange();
    };

    history.replaceState = (...args: Parameters<typeof history.replaceState>): void => {
      this._originalReplaceState!.apply(history, args);
      handleRouteChange();
    };

    this._handlers!.popstate = handleRouteChange;
    this._handlers!.hashchange = handleRouteChange;
    window.addEventListener('popstate', this._handlers!.popstate);
    window.addEventListener('hashchange', this._handlers!.hashchange);
  },

  _trackConsoleError(client: MonitorClientInterface): void {
    this._originalConsoleError = console.error;

    console.error = (...args: unknown[]): void => {
      client.breadcrumb.push({
        type: 'console',
        data: { level: 'error', message: args.map(String).join(' ').slice(0, 200) },
      });

      this._originalConsoleError!.apply(console, args);
    };
  },
};
