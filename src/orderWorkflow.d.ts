export type OrderStatus = 'pending' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';
export function canTransitionOrderStatus(current: OrderStatus, next: OrderStatus): boolean;
export function canConfirmOrder(reviewStatus: 'new' | 'review', reviewedAt: string | null, reviewedBy: string | null): boolean;
