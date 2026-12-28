export type OrderRiskBand = 'normal' | 'review' | 'high';
export type OrderRiskAuditEvent = 'classified' | 'reviewed' | 'review_reopened' | 'status_changed';
export function getOrderRiskBand(score: number): OrderRiskBand;
export function getOrderRiskLabel(score: number): string;
export function formatRiskReasons(reasons?: string[]): string;
export function getAuditEventLabel(eventType: OrderRiskAuditEvent): string;
