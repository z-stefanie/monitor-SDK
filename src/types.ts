/* ============================================================
 * Monitor SDK — 核心类型定义
 * ============================================================ */

// ─── SDK 配置 ─────────────────────────────────────────────────

export interface MonitorOptions {
  dsn: string;
  appId: string;
  sampleRate: number;
  maxBreadcrumbs: number;
  reportInterval: number;
  maxQueueSize: number;
  enabled: boolean;
}

export type PartialMonitorOptions = Partial<MonitorOptions> & { dsn?: string };

// ─── 事件体系 ─────────────────────────────────────────────────

export type EventType = 'error' | 'performance' | 'request' | 'resource' | 'behavior';

export interface MonitorEvent {
  type: EventType;
  subType: string;
  timestamp?: number;
  appId?: string;
  sessionId?: string;
  viewId?: string;
  env?: EnvInfo | null;
  breadcrumbs?: Breadcrumb[];
  [key: string]: unknown;
}

// ─── 面包屑 ───────────────────────────────────────────────────

export interface Breadcrumb {
  type: string;
  data: Record<string, unknown>;
  timestamp: number;
}

export type BreadcrumbInput = Omit<Breadcrumb, 'timestamp'> & { timestamp?: number };

// ─── 环境信息 ─────────────────────────────────────────────────

export interface EnvInfo {
  url: string;
  title: string;
  language: string;
  userAgent: string;
  screenResolution: string;
  devicePixelRatio: number;
  platform: string;
  referrer: string;
  connectionType: string;
}

// ─── 错误指纹 ─────────────────────────────────────────────────

export interface StackFrame {
  functionName: string;
  fileName: string;
  lineNumber: number;
  columnNumber: number;
}

export interface ErrorEventData {
  name: string;
  message: string;
  stack: string;
  frames?: StackFrame[];
}

// ─── 插件体系 ─────────────────────────────────────────────────

export interface MonitorPlugin {
  name: string;
  install(client: MonitorClientInterface): void;
  uninstall?(): void;
}

// ─── 生命周期钩子 ─────────────────────────────────────────────

export type BeforeReportHook = (event: MonitorEvent) => MonitorEvent | false | void;
export type AfterReportHook = (event: MonitorEvent) => void;
export type HookName = 'beforeReport' | 'afterReport';

export interface Hooks {
  beforeReport: BeforeReportHook[];
  afterReport: AfterReportHook[];
}

// ─── Client 公开接口 ──────────────────────────────────────────

export interface MonitorClientInterface {
  options: MonitorOptions;
  breadcrumb: {
    push(breadcrumb: BreadcrumbInput): void;
    getStack(): Breadcrumb[];
    clear(): void;
  };
  session: {
    getSessionId(): string;
    getViewId(): string;
    renewViewId(): string;
  };
  reporter: {
    add(event: MonitorEvent): void;
    flush(): void;
    destroy(): void;
  };
  report(eventData: Partial<MonitorEvent> & { type: EventType }): void;
  startNewView(route: string): void;
}

// ─── Transport payload ───────────────────────────────────────

export interface TransportPayload {
  events: MonitorEvent[];
  timestamp: number;
}

// ─── 性能指标评级 ─────────────────────────────────────────────

export type MetricRating = 'good' | 'needs-improvement' | 'poor';
export type MetricName = 'FP' | 'FCP' | 'LCP' | 'FID' | 'CLS';

// ─── Navigator 扩展（Network Information API） ───────────────

export interface NetworkInformation {
  effectiveType?: string;
  type?: string;
}

declare global {
  interface Navigator {
    connection?: NetworkInformation;
    mozConnection?: NetworkInformation;
    webkitConnection?: NetworkInformation;
  }

  interface Window {
    __MONITOR_PRE_ERRORS__?: PreCollectedError[];
  }
}

export interface PreCollectedError {
  message?: string;
  filename?: string;
  lineno?: number;
  colno?: number;
  error?: Error | null;
  timestamp?: number;
}
