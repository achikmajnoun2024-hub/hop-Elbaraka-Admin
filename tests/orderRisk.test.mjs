import test from 'node:test';
import assert from 'node:assert/strict';
import { getOrderRiskBand, getOrderRiskLabel, formatRiskReasons, getAuditEventLabel } from '../src/orderRisk.js';

test('risk bands respect exact thresholds', () => {
  assert.equal(getOrderRiskBand(0), 'normal');
  assert.equal(getOrderRiskBand(39), 'normal');
  assert.equal(getOrderRiskBand(40), 'review');
  assert.equal(getOrderRiskBand(79), 'review');
  assert.equal(getOrderRiskBand(80), 'high');
  assert.equal(getOrderRiskBand(100), 'high');
});

test('risk labels are consistent with their bands', () => {
  assert.match(getOrderRiskLabel(39), /مرور تلقائي/);
  assert.match(getOrderRiskLabel(40), /مراجعة بشرية/);
  assert.match(getOrderRiskLabel(80), /خطورة مرتفعة/);
});

test('known risk reasons are translated and unknown reasons are preserved', () => {
  assert.match(formatRiskReasons(['same_phone_same_product_within_15m']), /تكرار طلب المنتج نفسه/);
  assert.match(formatRiskReasons(['more_than_3_orders_from_phone_within_15m']), /3 طلبات سابقة غير ملغاة أو أكثر/);
  assert.equal(formatRiskReasons(['custom_reason']), 'custom_reason');
  assert.equal(formatRiskReasons([]), 'لا توجد مؤشرات اشتباه مسجلة');
});

test('audit event labels cover all stored event types', () => {
  assert.equal(getAuditEventLabel('classified'), 'تصنيف الطلب عند إنشائه');
  assert.equal(getAuditEventLabel('reviewed'), 'تمت مراجعة الطلب');
  assert.equal(getAuditEventLabel('review_reopened'), 'إعادة الطلب إلى قائمة المراجعة');
  assert.equal(getAuditEventLabel('status_changed'), 'تغيير حالة الطلب');
});
