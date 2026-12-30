export type OrderStatus = 'pending' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';
export function canTransitionOrderStatus(current: OrderStatus, next: OrderStatus): boolean;
