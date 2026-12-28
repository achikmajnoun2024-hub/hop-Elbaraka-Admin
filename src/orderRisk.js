export function getOrderRiskBand(score) {
  if (score >= 80) return 'high';
  if (score >= 40) return 'review';
  return 'normal';
}

export function getOrderRiskLabel(score) {
  const band = getOrderRiskBand(score);
  if (band === 'high') return 'خطورة مرتفعة — أولوية مراجعة';
  if (band === 'review') return 'مراجعة بشرية مطلوبة';
  return 'مرور تلقائي — لا مؤشرات اشتباه';
}

const riskReasonNames = {
  same_phone_same_product_within_15m: 'تكرار طلب المنتج نفسه من رقم الهاتف خلال 15 دقيقة',
  more_than_3_orders_from_phone_within_15m: 'وجود 3 طلبات سابقة غير ملغاة أو أكثر من رقم الهاتف خلال 15 دقيقة',
};

export function formatRiskReasons(reasons = []) {
  return reasons.length
    ? reasons.map(reason => riskReasonNames[reason] ?? reason).join('، ')
    : 'لا توجد مؤشرات اشتباه مسجلة';
}

export function getAuditEventLabel(eventType) {
  const labels = {
    classified: 'تصنيف الطلب عند إنشائه',
    reviewed: 'تمت مراجعة الطلب',
    review_reopened: 'إعادة الطلب إلى قائمة المراجعة',
    status_changed: 'تغيير حالة الطلب',
  };
  return labels[eventType] ?? 'حدث غير معروف';
}
