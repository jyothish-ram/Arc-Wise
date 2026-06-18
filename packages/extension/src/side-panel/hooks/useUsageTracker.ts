import { useState, useEffect, useCallback } from 'react';

export interface UsageRecord {
  providerId: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cost: number;
  timestamp: number;
}

export interface UsageSummary {
  totalRequests: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCost: number;
  byProvider: Record<string, { requests: number; cost: number; tokens: number }>;
  byDay: Record<string, { requests: number; cost: number }>;
}

const STORAGE_KEY = 'arcwise_usage_records';
const MAX_RECORDS = 10000;

export function useUsageTracker() {
  const [records, setRecords] = useState<UsageRecord[]>([]);
  const [summary, setSummary] = useState<UsageSummary>(emptySummary());

  useEffect(() => {
    chrome.storage.local.get(STORAGE_KEY, (result) => {
      const stored = result[STORAGE_KEY] as UsageRecord[] | undefined;
      if (stored) {
        setRecords(stored);
        setSummary(computeSummary(stored));
      }
    });

    const handler = (msg: { type: string; payload?: UsageRecord }) => {
      if (msg.type === 'USAGE_RECORD' && msg.payload) {
        const record = msg.payload;
        setRecords((prev) => {
          const updated = [...prev, record].slice(-MAX_RECORDS);
          return updated;
        });
      }
    };
    chrome.runtime.onMessage.addListener(handler);
    return () => chrome.runtime.onMessage.removeListener(handler);
  }, []);

  useEffect(() => {
    if (records.length === 0) return;
    setSummary(computeSummary(records));
    chrome.storage.local.set({ [STORAGE_KEY]: records }).catch(() => {});
  }, [records]);

  const clearUsage = useCallback(() => {
    setRecords([]);
    setSummary(emptySummary());
    chrome.storage.local.remove(STORAGE_KEY);
  }, []);

  const getLastNDays = useCallback(
    (days: number) => {
      const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
      return records.filter((r) => r.timestamp >= cutoff);
    },
    [records]
  );

  return { records, summary, clearUsage, getLastNDays };
}

function emptySummary(): UsageSummary {
  return { totalRequests: 0, totalInputTokens: 0, totalOutputTokens: 0, totalCost: 0, byProvider: {}, byDay: {} };
}

function computeSummary(records: UsageRecord[]): UsageSummary {
  const summary = emptySummary();

  for (const r of records) {
    summary.totalRequests++;
    summary.totalInputTokens += r.inputTokens;
    summary.totalOutputTokens += r.outputTokens;
    summary.totalCost += r.cost;

    if (!summary.byProvider[r.providerId]) {
      summary.byProvider[r.providerId] = { requests: 0, cost: 0, tokens: 0 };
    }
    summary.byProvider[r.providerId].requests++;
    summary.byProvider[r.providerId].cost += r.cost;
    summary.byProvider[r.providerId].tokens += r.inputTokens + r.outputTokens;

    const day = new Date(r.timestamp).toISOString().split('T')[0];
    if (!summary.byDay[day]) {
      summary.byDay[day] = { requests: 0, cost: 0 };
    }
    summary.byDay[day].requests++;
    summary.byDay[day].cost += r.cost;
  }

  return summary;
}
