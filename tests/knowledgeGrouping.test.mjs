import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanLearningQuestion, groupSimilarQuestions, normalizeQuestionForGrouping } from '../src/knowledgeGrouping.js';

test('normalizes Arabic spelling variants and punctuation',()=>{
  assert.equal(normalizeQuestionForGrouping('إمتى توصل السلعة؟'),'امتي توصل السلعه');
});

test('groups Algerian Arabic and French delivery-time variants',()=>{
  const rows=[
    {question:'وقتاش توصل السلعة؟',item:{id:'1'}},
    {question:'شحال تاخذ livraison؟',item:{id:'2'}},
    {question:'وقت التوصيل للمنتج',item:{id:'3'}}
  ];
  const groups=groupSimilarQuestions(rows);
  assert.equal(groups.length,1);
  assert.deepEqual(groups[0].items.map(x=>x.id),['1','2','3']);
});

test('keeps unrelated short questions separate',()=>{
  const rows=[
    {question:'شحال السعر؟',item:1},
    {question:'كاين متوفر؟',item:2},
    {question:'كيف نلغي الطلب؟',item:3}
  ];
  assert.equal(groupSimilarQuestions(rows).length,3);
});

test('does not merge on a single generic shared word',()=>{
  const rows=[
    {question:'سعر توصيل المنتج',item:1},
    {question:'سعر الطلب',item:2}
  ];
  assert.equal(groupSimilarQuestions(rows).length,2);
});

test('groups exact duplicates even if they have few tokens',()=>{
  const rows=[{question:'شكرا',item:1},{question:'شكرا',item:2}];
  const groups=groupSimilarQuestions(rows);
  assert.equal(groups.length,1);
  assert.equal(groups[0].items.length,2);
});

test('removes the internal handoff prefix before grouping customer questions',()=>{
  assert.equal(cleanLearningQuestion('سؤال لم يفهمه المساعد (مراجعة المعرفة): وقتاش توصل السلعة؟'),'وقتاش توصل السلعة؟');
  assert.equal(cleanLearningQuestion('وقتاش توصل السلعة؟'),'وقتاش توصل السلعة؟');
});
