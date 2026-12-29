import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestKnowledgeDraft } from '../src/knowledgeSuggestions.js';
const product={id:'p1',slug:'usb-cable',name_ar:'كابل شحن سريع',name_fr:null,description_ar:'كابل USB للشحن السريع للهواتف',description_fr:null,price_dzd:1800,compare_at_price_dzd:null,image_urls:[],stock_quantity:4,is_published:true,product_type:'own',affiliate_url:null,affiliate_network:null,affiliate_commission_percent:null};
test('reuses an approved answer for a close question',()=>{
 const result=suggestKnowledgeDraft('وقتاش توصل السلعة؟',[{title:'مدة التوصيل',category:'delivery',question_patterns:['شحال تاخذ مدة التوصيل'],answer:'المدة تحدد حسب الولاية.',is_active:true}],[]);
 assert.equal(result.kind,'knowledge'); assert.equal(result.answer,'المدة تحدد حسب الولاية.');
});
test('creates product facts only from published in-stock own products',()=>{
 const result=suggestKnowledgeDraft('عندكم كابل شحن سريع؟',[],[product]);
 assert.equal(result.kind,'product'); assert.ok(result.answer.includes(new Intl.NumberFormat('ar-DZ',{maximumFractionDigits:0}).format(1800))); assert.match(result.answer,/شامل التوصيل/); assert.match(result.answer,/متوفر حالياً/);
});
test('does not invent an answer when no source matches',()=>{
 const result=suggestKnowledgeDraft('هل تضمنون توصيل خلال ساعة؟',[],[]);
 assert.equal(result.kind,'manual'); assert.equal(result.answer,'');
});
test('does not use affiliate product prices as store prices',()=>{
 const result=suggestKnowledgeDraft('عندكم كابل شحن سريع؟',[],[{...product,product_type:'affiliate',affiliate_url:'https://partner.example',price_dzd:0}]);
 assert.equal(result.kind,'manual');
});
test('does not match a product using only one generic word',()=>{
 const result=suggestKnowledgeDraft('هل عندكم كابل؟',[],[product]);
 assert.equal(result.kind,'manual');
});
test('does not use unpublished or out-of-stock products as a source',()=>{
 for (const changed of [{...product,is_published:false},{...product,stock_quantity:0}]) {
   assert.equal(suggestKnowledgeDraft('عندكم كابل شحن سريع؟',[],[changed]).kind,'manual');
 }
});
test('does not choose between similarly matching products',()=>{
 const second={...product,id:'p2',name_ar:'كابل شحن سريع للسيارة'};
 const result=suggestKnowledgeDraft('كابل شحن سريع',[],[product,second]);
 assert.equal(result.kind,'manual');
});

test('does not suggest a product price when its price is missing or invalid',()=>{
 for (const price of [null,0,-100,'']) {
  const candidate={...product,price_dzd:price};
  assert.equal(suggestKnowledgeDraft('عندكم كابل شحن سريع؟',[],[candidate]).kind,'manual');
 }
});
test('ignores active knowledge entries with empty answers',()=>{
 const result=suggestKnowledgeDraft('وقتاش توصل السلعة؟',[{title:'مدة التوصيل',category:'delivery',question_patterns:['شحال تاخذ مدة التوصيل'],answer:' ',is_active:true}],[]);
 assert.equal(result.kind,'manual');
});
