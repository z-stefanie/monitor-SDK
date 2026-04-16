/**
 * BreadcrumbManager — 用户行为面包屑（上下文追踪）
 *
 * 设计决策：环形缓冲区记录用户行为轨迹
 *
 * 什么是面包屑？
 * 当一个 JS 错误发生时，仅靠错误堆栈往往无法还原"用户做了什么操作才触发的"。
 * 面包屑记录了错误发生前的 N 步用户行为（点击、路由跳转、接口请求、console 输出等），
 * 帮助开发者还原错误现场。这是 Sentry 的核心功能之一。
 *
 * 为什么用环形缓冲区（固定长度数组 + 覆写最旧的）而不是无限数组？
 * - 内存可控：前端 SDK 必须严格控制内存占用，无限增长会导致页面卡顿
 * - 业务价值：距离错误发生太远的行为对排查问题帮助不大
 * - Sentry 默认保留 100 条，我们默认 20 条（demo 项目够用）
 */

import type { Breadcrumb, BreadcrumbInput } from '../types';

export class BreadcrumbManager {
  private maxSize: number;
  private stack: Breadcrumb[];

  constructor(maxSize = 20) {
    this.maxSize = maxSize;
    this.stack = [];
  }

  push(breadcrumb: BreadcrumbInput): void {
    const item: Breadcrumb = {
      ...breadcrumb,
      timestamp: breadcrumb.timestamp || Date.now(),
    };

    if (this.stack.length >= this.maxSize) {
      this.stack.shift();
    }

    this.stack.push(item);
  }

  getStack(): Breadcrumb[] {
    return this.stack.slice();
  }

  clear(): void {
    this.stack = [];
  }
}
