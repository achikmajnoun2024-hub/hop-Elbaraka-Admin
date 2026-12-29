import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestKnowledgeDraft } from '../src/knowledgeSuggestions.js';
const product={id:'p1',slug:'usb-cable',name_ar:'كابل شحن سريع',name_fr:null,description_ar:'كابل USB للشحن',description_fr:null,price_dzd:1800,compare_at_price_dzd:null,image_urls:[],stock_quantity:4,is_published:true,product_type:'own',affiliate_url:null,affiliate_network:null,affiliate_commission_percent:null};
test('reuses an approved answer for a close question',()=>{
 const result=suggestKnowledgeDraft('وقتاش توصل السلعة؟',[{title:'مدة التوصيل',category:'delivery',question_patterns:['شحال تاخذ مدة التوصيل'],answer:'المدة تحدد حسب الولاية.',is_active:true}],[]);
 assert.equal(result.kind,'knowledge'); assert.equal(result.answer,'المدة تحدد حسب الولاية.');
});
test('creates product facts only from published in-stock own products',()=>{
 const result=suggestKnowledgeDraft('عندكم كابل شحن سريع؟',[],[product]);
 assert.equal(result.kind,'product'); assert.ok(result.answer.includes(new Intl.NumberFormat('ar-DZ',{maximumFractionDigits:0}).format(1800))); assert.match(result.answer,/شامل التوصيل/);
});
test('does not invent an answer when no source matches',()=>{
 const result=suggestKnowledgeDraft('هل تضمنون توصيل خلال ساعة؟',[],[]);
 assert.equal(result.kind,'manual'); assert.equal(result.answer,'');
});
test('does not use affiliate product prices as store prices',()=>{
 const result=suggestKnowledgeDraft('عندكم كابل شحن سريع؟',[],[{...product,product_type:'affiliate',affiliate_url:'https://partner.example',price_dzd:0}]);
 assert.equal(result.kind,'manual');
});
