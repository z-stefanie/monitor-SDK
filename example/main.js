import { createMonitor } from '../src/index.js';

const consoleEl = document.getElementById('console');

function log(type, data) {
  const badgeClass = {
    error: 'badge-error',
    performance: 'badge-perf',
    request: 'badge-req',
    behavior: 'badge-behavior',
    resource: 'badge-resource',
  }[type] || 'badge-behavior';

  const logClass = {
    error: 'log-error',
    performance: 'log-perf',
    request: 'log-request',
    behavior: 'log-behavior',
    resource: 'log-resource',
  }[type] || '';

  const item = document.createElement('div');
  item.className = `log-item ${logClass}`;
  item.innerHTML = `<span class="badge ${badgeClass}">${type}</span>${escapeHtml(data)}`;

  consoleEl.insertBefore(item, consoleEl.firstChild);
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

const monitor = createMonitor({
  dsn: '/api/report',
  appId: 'demo-app',
  sampleRate: 1,
  maxBreadcrumbs: 20,
  reportInterval: 3000,
  maxQueueSize: 10,
});

monitor.on('afterReport', (event) => {
  const summary = formatEvent(event);
  log(event.type, summary);
});

monitor.init();

log('behavior', 'SDK initialized successfully');

function formatEvent(event) {
  switch (event.type) {
    case 'error':
      return `[${event.subType}] ${event.message || event.src || 'unknown'} ${event.fingerprint ? `(fingerprint: ${event.fingerprint})` : ''}`;
    case 'performance':
      if (event.subType === 'navigation') {
        return `[nav] DNS:${event.dns}ms TCP:${event.tcp}ms TTFB:${event.ttfb}ms DOMReady:${event.domReady}ms Load:${event.pageLoad}ms`;
      }
      if (event.subType === 'longTask') {
        return `[longTask] duration:${event.value}ms at:${event.startTime}ms`;
      }
      return `[${event.subType}] ${event.value}${event.subType === 'CLS' ? '' : 'ms'} (${event.rating || 'n/a'})`;
    case 'request':
      return `[${event.subType}] ${event.method} ${event.url} → ${event.status} (${event.duration}ms)`;
    case 'behavior':
      if (event.subType === 'pv') return `[pv] ${event.url}`;
      if (event.subType === 'click') return `[click] <${event.tagName}> ${event.innerText || event.id || event.className}`;
      if (event.subType === 'routeChange') return `[route] ${event.from} → ${event.to}`;
      return `[${event.subType}] ${JSON.stringify(event).slice(0, 120)}`;
    case 'resource':
      return `[${event.subType}] ${event.name.split('/').pop()} ${event.duration}ms (${formatBytes(event.transferSize)})${event.isCache ? ' [cache]' : ''}`;
    default:
      return JSON.stringify(event).slice(0, 150);
  }
}

function formatBytes(bytes) {
  if (!bytes) return '0B';
  if (bytes < 1024) return bytes + 'B';
  return (bytes / 1024).toFixed(1) + 'KB';
}

// ===== Error Triggers =====

window.triggerTypeError = () => {
  const obj = null;
  obj.property;
};

window.triggerReferenceError = () => {
  undeclaredVariable.doSomething();
};

window.triggerPromiseReject = () => {
  new Promise((_, reject) => {
    reject(new Error('Async operation failed: network timeout'));
  });
};

window.triggerCustomError = () => {
  class BusinessError extends Error {
    constructor(msg) { super(msg); this.name = 'BusinessError'; }
  }
  throw new BusinessError('Order processing failed: insufficient balance');
};

// ===== Request Triggers =====

window.triggerFetchSuccess = () => {
  fetch('https://httpbin.org/get').catch(() => {});
};

window.triggerFetch404 = () => {
  fetch('https://httpbin.org/status/404').catch(() => {});
};

window.triggerXHR = () => {
  const xhr = new XMLHttpRequest();
  xhr.open('GET', 'https://httpbin.org/delay/1');
  xhr.send();
};

// ===== Resource Triggers =====

window.triggerImageError = () => {
  const img = new Image();
  img.src = 'https://example.com/nonexistent-image-' + Date.now() + '.png';
  document.body.appendChild(img);
  setTimeout(() => img.remove(), 100);
};

window.triggerScriptError = () => {
  const script = document.createElement('script');
  script.src = 'https://example.com/nonexistent-script-' + Date.now() + '.js';
  document.head.appendChild(script);
  setTimeout(() => script.remove(), 100);
};

// ===== Behavior Triggers =====

let routeCounter = 0;
window.triggerRouteChange = () => {
  routeCounter++;
  history.pushState({}, '', `/page-${routeCounter}`);
};

window.triggerConsoleError = () => {
  console.error('Manual console.error: something went wrong in module X');
};

// ===== Performance Triggers =====

window.triggerLongTask = () => {
  const start = performance.now();
  while (performance.now() - start < 200) {
    // Deliberately blocking main thread for ~200ms
  }
  log('performance', '[manual] Long task completed (~200ms blocking)');
};
