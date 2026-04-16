/**
 * 环境信息采集
 *
 * 每次上报携带设备/浏览器/页面信息，用于后端多维分析和问题归因。
 * 例如："这个错误只在 iOS Safari 上出现" → 定位到 Safari 的某个 bug
 *
 * 信息在 SDK 初始化时采集一次并缓存，不需要每次上报都重新计算。
 */

import type { EnvInfo } from '../types';

export function getEnvInfo(): EnvInfo {
  return {
    url: window.location.href,
    title: document.title,
    language: navigator.language,
    userAgent: navigator.userAgent,
    screenResolution: `${window.screen.width}x${window.screen.height}`,
    devicePixelRatio: window.devicePixelRatio || 1,
    platform: navigator.platform,
    referrer: document.referrer,
    connectionType: getConnectionType(),
  };
}

/**
 * 获取用户当前网络连接类型
 * Network Information API 可以区分 4g/3g/2g/slow-2g/wifi
 * 这对分析"用户在弱网环境下的性能表现"至关重要
 */
function getConnectionType(): string {
  const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (!conn) return 'unknown';
  return conn.effectiveType || conn.type || 'unknown';
}
