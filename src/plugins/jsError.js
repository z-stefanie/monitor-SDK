/**
 * JS Error Plugin — JavaScript 异常监控
 *
 * 设计决策：全局监听捕获，而非包装 try-catch
 *
 * 方案对比：
 * 1. window.onerror
 *    - 优点：兼容性最好（IE8+）
 *    - 缺点：无法捕获资源加载错误，无法获取完整 Error 对象
 *
 * 2. window.addEventListener('error', fn, true)（本方案选择）
 *    - 优点：第三个参数 true 表示在"捕获阶段"监听，可以捕获资源加载失败
 *    - 为什么能捕获资源错误？因为 <img>/<script> 的加载错误不冒泡，
 *      只有在捕获阶段才能在 window 上拦截到
 *    - 缺点：需要区分 JS 错误和资源错误（通过判断 event.target 类型）
 *
 * 3. try-catch 包装所有用户代码
 *    - Zone.js/Angular 的做法，劫持所有异步 API 包一层 try-catch
 *    - 优点：能捕获跨域脚本错误（绕过 Script Error 问题）
 *    - 缺点：侵入性极强，性能开销大，不适合通用 SDK
 *
 * 4. React Error Boundary
 *    - 只能捕获渲染阶段的错误，不能捕获事件处理/异步代码中的错误
 *    - 作为框架级补充手段，不能作为唯一方案
 *
 * 关于 "Script error." 跨域问题：
 * 当引入的第三方脚本（CDN上的JS）抛出错误时，出于安全策略，
 * 浏览器只会给出 "Script error." 而隐藏真实信息。
 * 解决方案：在 <script> 标签加 crossorigin="anonymous"，CDN 返回 CORS 头
 *
 * 关于 unhandledrejection：
 * Promise 内部的错误如果没有 .catch() 就不会被 window.error 捕获，
 * 必须额外监听 unhandledrejection 事件
 */

import { generateFingerprint, parseStackFrames } from '../utils/fingerprint.js';

export const jsErrorPlugin = {
  name: 'jsError',

  _handlers: null,

  install(client) {
    this._handlers = {
      error: (event) => {
        const target = event.target || event.srcElement;
        if (target && (target.src || target.href)) return;
        if (event instanceof ErrorEvent) {
          this._handleJsError(client, event);
        }
      },

      rejection: (event) => {
        this._handlePromiseRejection(client, event);
      },
    };

    window.addEventListener('error', this._handlers.error, true);
    window.addEventListener('unhandledrejection', this._handlers.rejection);
  },

  uninstall() {
    if (!this._handlers) return;
    window.removeEventListener('error', this._handlers.error, true);
    window.removeEventListener('unhandledrejection', this._handlers.rejection);
    this._handlers = null;
  },

  _handleJsError(client, event) {
    const { message, filename, lineno, colno, error } = event;
    const stack = error?.stack || '';

    const errorData = {
      type: 'error',
      subType: 'js',
      name: error?.name || 'Error',
      message: message || 'Unknown error',
      filename,
      lineno,
      colno,
      stack,
      frames: parseStackFrames(stack),
    };

    errorData.fingerprint = generateFingerprint(errorData);

    client.breadcrumb.push({
      type: 'error',
      data: { message: errorData.message, source: filename },
    });

    client.report(errorData);
  },

  _handlePromiseRejection(client, event) {
    const reason = event.reason;
    const isError = reason instanceof Error;

    const errorData = {
      type: 'error',
      subType: 'promise',
      name: isError ? reason.name : 'UnhandledRejection',
      message: isError ? reason.message : String(reason),
      stack: isError ? reason.stack : '',
      frames: isError ? parseStackFrames(reason.stack) : [],
    };

    errorData.fingerprint = generateFingerprint(errorData);

    client.breadcrumb.push({
      type: 'error',
      data: { message: errorData.message, source: 'promise' },
    });

    client.report(errorData);
  },
};
