interface ExecutionRequest {
  type: 'EXECUTE_CODE';
  id: string;
  code: string;
  timeout?: number;
}

interface ExecutionResult {
  type: 'EXECUTION_RESULT';
  id: string;
  success: boolean;
  result?: unknown;
  error?: string;
  logs: string[];
  executionTime: number;
}

const MAX_TIMEOUT = 10000;

window.addEventListener('message', (event: MessageEvent<ExecutionRequest>) => {
  if (event.data?.type !== 'EXECUTE_CODE') return;

  const { id, code, timeout = 5000 } = event.data;
  const effectiveTimeout = Math.min(timeout, MAX_TIMEOUT);
  const logs: string[] = [];
  const startTime = performance.now();

  const safeConsole = {
    log: (...args: unknown[]) => logs.push(args.map(formatValue).join(' ')),
    warn: (...args: unknown[]) => logs.push(`[warn] ${args.map(formatValue).join(' ')}`),
    error: (...args: unknown[]) => logs.push(`[error] ${args.map(formatValue).join(' ')}`),
    info: (...args: unknown[]) => logs.push(`[info] ${args.map(formatValue).join(' ')}`),
  };

  let finished = false;

  const timer = setTimeout(() => {
    if (!finished) {
      finished = true;
      sendResult({
        type: 'EXECUTION_RESULT',
        id,
        success: false,
        error: `Execution timed out after ${effectiveTimeout}ms`,
        logs,
        executionTime: performance.now() - startTime,
      });
    }
  }, effectiveTimeout);

  try {
    const fn = new Function('console', code);
    const result = fn(safeConsole);

    if (!finished) {
      finished = true;
      clearTimeout(timer);
      sendResult({
        type: 'EXECUTION_RESULT',
        id,
        success: true,
        result: serializeResult(result),
        logs,
        executionTime: performance.now() - startTime,
      });
    }
  } catch (err) {
    if (!finished) {
      finished = true;
      clearTimeout(timer);
      sendResult({
        type: 'EXECUTION_RESULT',
        id,
        success: false,
        error: err instanceof Error ? err.message : String(err),
        logs,
        executionTime: performance.now() - startTime,
      });
    }
  }
});

function sendResult(result: ExecutionResult) {
  window.parent.postMessage(result, '*');
}

function formatValue(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value, null, 2);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

function serializeResult(value: unknown): unknown {
  if (value === undefined) return undefined;
  if (value === null || typeof value !== 'object') return value;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return String(value);
  }
}
