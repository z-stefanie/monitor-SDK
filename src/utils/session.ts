/**
 * SessionManager — 会话与视图 ID 管理
 *
 * 核心概念：
 * - sessionId：标识"一次用户访问会话"，跨页面保持（同一标签页内）
 * - viewId：标识"一次页面视图"，每次路由切换（SPA）或页面刷新时更新
 *
 * 这两个 ID 是数据串联的基石：
 * - 后端通过 sessionId 追踪用户的完整访问路径（A页→B页→C页）
 * - 后端通过 viewId 将同一页面内的 PV、请求、资源、错误、Long Task 串联成瀑布图
 *   （这正是字节文章中"慢会话 + 性能时序分析"的核心实现）
 *
 * 存储方案对比：
 * 1. Cookie：跨域受限，传输开销
 * 2. localStorage：持久化存储，但不适合"会话级"场景（关闭标签页不会清除）
 * 3. sessionStorage（选择）：标签页级别，关闭即清除，天然符合"会话"语义
 * 4. 内存变量：最轻量，但页面刷新就丢失
 *
 * 我们的策略：sessionId 存 sessionStorage（标签页维度保持），viewId 存内存（路由级别刷新）
 */

const SESSION_KEY = '__MONITOR_SESSION_ID__';

export class SessionManager {
  private _sessionId: string;
  private _viewId: string;

  constructor() {
    this._sessionId = this._getOrCreateSessionId();
    this._viewId = generateId();
  }

  getSessionId(): string {
    return this._sessionId;
  }

  getViewId(): string {
    return this._viewId;
  }

  renewViewId(): string {
    this._viewId = generateId();
    return this._viewId;
  }

  private _getOrCreateSessionId(): string {
    try {
      let id = sessionStorage.getItem(SESSION_KEY);
      if (!id) {
        id = generateId();
        sessionStorage.setItem(SESSION_KEY, id);
      }
      return id;
    } catch {
      return generateId();
    }
  }
}

/**
 * 生成短 UUID
 * 不用 crypto.randomUUID() 是因为 IE/旧浏览器不支持
 * 不用完整 UUID 是因为监控场景不需要全球唯一性，低碰撞率即可
 */
function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
}
