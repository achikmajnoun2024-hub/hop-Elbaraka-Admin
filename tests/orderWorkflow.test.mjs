import test from 'node:test';
import assert from 'node:assert/strict';
import { canConfirmOrder, canTransitionOrderStatus } from '../src/orderWorkflow.js';

test('allows the intended forward order workflow', () => {
  assert.equal(canTransitionOrderStatus('pending', 'confirmed'), true);
  assert.equal(canTransitionOrderStatus('confirmed', 'shipped'), true);
  assert.equal(canTransitionOrderStatus('shipped', 'delivered'), true);
});

test('allows cancellation only before shipping', () => {
  assert.equal(canTransitionOrderStatus('pending', 'cancelled'), true);
  assert.equal(canTransitionOrderStatus('confirmed', 'cancelled'), true);
  assert.equal(canTransitionOrderStatus('shipped', 'cancelled'), false);
  assert.equal(canTransitionOrderStatus('delivered', 'cancelled'), false);
});

test('reopening a cancelled order returns it to pending only', () => {
  assert.equal(canTransitionOrderStatus('cancelled', 'pending'), true);
  assert.equal(canTransitionOrderStatus('cancelled', 'confirmed'), false);
});

test('blocks skipped and backward transitions', () => {
  assert.equal(canTransitionOrderStatus('pending', 'shipped'), false);
  assert.equal(canTransitionOrderStatus('pending', 'delivered'), false);
  assert.equal(canTransitionOrderStatus('confirmed', 'pending'), false);
  assert.equal(canTransitionOrderStatus('shipped', 'confirmed'), false);
  assert.equal(canTransitionOrderStatus('delivered', 'pending'), false);
});

test('keeps the current status selectable', () => {
  for (const status of ['pending', 'confirmed', 'shipped', 'delivered', 'cancelled']) {
    assert.equal(canTransitionOrderStatus(status, status), true);
  }
});

test('requires completed manual review before confirming flagged orders', () => {
  assert.equal(canConfirmOrder('new', null, null), true);
  assert.equal(canConfirmOrder('review', null, null), false);
  assert.equal(canConfirmOrder('review', '2026-12-30T13:00:00.000Z', null), false);
  assert.equal(canConfirmOrder('review', null, 'admin-user-id'), false);
  assert.equal(canConfirmOrder('review', '2026-12-30T13:00:00.000Z', 'admin-user-id'), true);
});
