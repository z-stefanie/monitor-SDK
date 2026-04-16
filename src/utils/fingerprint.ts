/**
 * Error Fingerprint — 错误指纹生成器
 *
 * 设计决策：基于堆栈帧特征的 fingerprint 算法
 *
 * 方案对比：
 * 1. name + message 哈希（最简单）
 *    - 优点：实现简单，计算快
 *    - 缺点：不同文件中抛出相同 message 的错误会被错误聚合
 *      例：a.js 和 b.js 都抛出 "Cannot read property 'x' of undefined"
 *      按 name+message 聚合后被视为同一个错误，修复一个以为全修了
 *
 * 2. 基于 Stack Trace 帧特征（Sentry 方案，本项目选择）
 *    - 将 stack 拆分为多个帧（frame），提取每帧的 fileName + functionName + lineNumber
 *    - 对这些特征做哈希，不同位置的相同 message 会产生不同 fingerprint
 *    - 优点：聚合精度高，区分不同代码位置的同类错误
 *    - 缺点：实现复杂，对 stack 格式解析有浏览器兼容性问题
 *
 * 3. 用户自定义 fingerprint（Sentry 高级功能）
 *    - 用户通过 beforeReport 钩子自行指定 fingerprint
 *    - 我们通过生命周期钩子天然支持此能力
 *
 * 我们选择方案 2，因为聚合精度是监控平台可用性的关键：
 * 错误聚合不准 → 误合并/误拆分 → 处理人分配混乱 → 平台不可信 → 没人用
 */

import type { StackFrame, ErrorEventData } from '../types';

/**
 * 将 Error.stack 字符串解析为结构化的帧数组
 * 需兼容 Chrome/Firefox/Safari 三种不同的堆栈格式
 *
 * Chrome:  "    at functionName (fileName:line:col)"
 * Firefox: "functionName@fileName:line:col"
 * Safari:  类似 Firefox
 */
export function parseStackFrames(stack: string): StackFrame[] {
  if (!stack) return [];

  const chromeRe = /^\s*at\s+(?:(.+?)\s+\()?(.+?):(\d+):(\d+)\)?$/;
  const firefoxRe = /^(.+?)@(.+?):(\d+):(\d+)$/;

  return stack
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => chromeRe.test(line) || firefoxRe.test(line))
    .map((line): StackFrame | null => {
      const chromeMatch = line.match(chromeRe);
      if (chromeMatch) {
        return {
          functionName: chromeMatch[1] || '<anonymous>',
          fileName: chromeMatch[2],
          lineNumber: parseInt(chromeMatch[3], 10),
          columnNumber: parseInt(chromeMatch[4], 10),
        };
      }

      const firefoxMatch = line.match(firefoxRe);
      if (firefoxMatch) {
        return {
          functionName: firefoxMatch[1] || '<anonymous>',
          fileName: firefoxMatch[2],
          lineNumber: parseInt(firefoxMatch[3], 10),
          columnNumber: parseInt(firefoxMatch[4], 10),
        };
      }

      return null;
    })
    .filter((frame): frame is StackFrame => frame !== null)
    .slice(0, 5);
}

/**
 * 生成错误指纹
 * 核心逻辑：提取 name + message + 前 N 帧的 (fileName + functionName) 作为特征
 * 不包含行号，因为行号在不同版本构建中会变化，导致同一个 bug 被拆分为多个 issue
 */
export function generateFingerprint(errorEvent: ErrorEventData): string {
  const parts: string[] = [errorEvent.name || 'Error', errorEvent.message || ''];

  const frames = parseStackFrames(errorEvent.stack);
  frames.forEach((frame) => {
    parts.push(frame.fileName || '');
    parts.push(frame.functionName || '');
  });

  return simpleHash(parts.join('|'));
}

/**
 * 简易字符串哈希（djb2 算法）
 * 生产环境中 Sentry 使用 MD5，但对于客户端 fingerprint 场景，
 * djb2 的碰撞率已足够低且性能极好（纯位运算，无需引入加密库）
 */
function simpleHash(str: string): string {
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash + str.charCodeAt(i)) & 0xffffffff;
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
