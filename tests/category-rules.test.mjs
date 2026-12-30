import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyProductCategory, createCategorySlug } from '../src/categoryRules.js';

test('category slugs preserve Arabic letters and normalize separators', () => {
  assert.equal(createCategorySlug('إلكترونيات وهواتف', 'abc123'), 'الكترونيات-وهواتف-abc123');
});

test('category slugs preserve Latin letters and numbers', () => {
  assert.equal(createCategorySlug('Home & Living 2026', 'xyz9'), 'home-living-2026-xyz9');
});

test('empty category names receive a safe fallback slug', () => {
  assert.equal(createCategorySlug('!!!', 'abc123'), 'category-abc123');
});

test('automatic category classification still maps known product types', () => {
  const categories = [
    { id: 'audio-id', slug: 'audio-headphones', name_ar: 'الصوت والسماعات' },
    { id: 'charge-id', slug: 'charging-cables', name_ar: 'الشحن والكابلات' },
  ];
  assert.equal(classifyProductCategory('سماعة بلوتوث', categories), 'audio-id');
  assert.equal(classifyProductCategory('شاحن سريع USB', categories), 'charge-id');
});
