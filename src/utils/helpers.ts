/**
 * 通用工具函数
 */

/**
 * 安全获取对象深层属性值
 */
export function safeGet<T = unknown>(obj: Record<string, unknown>, path: string, defaultValue?: T): T {
  return path.split('.').reduce<unknown>((o, key) => {
    if (o != null && typeof o === 'object' && key in (o as Record<string, unknown>)) {
      return (o as Record<string, unknown>)[key];
    }
    return defaultValue;
  }, obj) as T;
}

/**
 * 获取当前精确时间戳
 * performance.now() 返回的是高精度时间（微秒级），且不受系统时钟调整影响
 * Date.now() 只有毫秒精度，且可能被用户改系统时间影响
 */
export function now(): number {
  return performance.now ? performance.now() : Date.now();
}

/**
 * 将 Resource Timing 中的 initiatorType 映射为可读的资源类型
 */
export function getResourceType(initiatorType: string): string {
  const map: Record<string, string> = {
    script: 'js',
    link: 'css',
    img: 'image',
    css: 'css',
    fetch: 'fetch',
    xmlhttprequest: 'xhr',
    beacon: 'beacon',
    video: 'video',
    audio: 'audio',
  };
  return map[initiatorType] || 'other';
}

/**
 * URL 脱敏处理
 * 上报 URL 前去掉查询参数中可能包含的敏感信息（token、password 等）
 */
export function sanitizeUrl(url: string): string {
  try {
    const u = new URL(url, window.location.origin);
    const sensitiveKeys = ['token', 'password', 'secret', 'key', 'auth'];
    sensitiveKeys.forEach((key) => {
      if (u.searchParams.has(key)) {
        u.searchParams.set(key, '[REDACTED]');
      }
    });
    return u.toString();
  } catch {
    return url;
  }
}
