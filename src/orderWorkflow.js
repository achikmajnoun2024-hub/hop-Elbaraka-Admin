const allowedTransitions = Object.freeze({
  pending: ['confirmed', 'cancelled'],
  confirmed: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: ['pending'],
});

export function canTransitionOrderStatus(current, next) {
  return current === next || (allowedTransitions[current] ?? []).includes(next);
}
