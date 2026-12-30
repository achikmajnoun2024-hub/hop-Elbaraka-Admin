import test from 'node:test';
import assert from 'node:assert/strict';
import { canTransitionOrderStatus } from '../src/orderWorkflow.js';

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
