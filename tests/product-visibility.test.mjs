import test from 'node:test';
import assert from 'node:assert/strict';
import { preserveAutoHiddenForStock } from '../src/productVisibility.js';

test('preserves automatic hiding for a product hidden after stock depletion', () => {
  assert.equal(preserveAutoHiddenForStock({ auto_hidden_for_stock: true }), true);
});

test('does not convert a manually hidden product into an automatically hidden one', () => {
  assert.equal(preserveAutoHiddenForStock({ auto_hidden_for_stock: false }), false);
});

test('new products default to no automatic hiding state', () => {
  assert.equal(preserveAutoHiddenForStock(null), false);
  assert.equal(preserveAutoHiddenForStock(undefined), false);
});
