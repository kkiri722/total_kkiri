export interface ResolvedChangeItem {
  id: string;
  ruleId: string;
  targetLabel: string;
  kind: 'FIXED' | 'DISMISSED';
  beforeValue: string;
  afterValue: string;
  cellRef?: string;
  dismissKey?: string;
  snapshot?: unknown;
  timestamp: number;
}
