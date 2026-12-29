import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStoreAnalytics } from '../src/storeAnalytics.js';
const now=new Date('2026-12-29T12:00:00Z');
const order=(id,product_id,status,created_at,quantity=1,unit_price_dzd=1000)=>({id,product_id,status,created_at,quantity,unit_price_dzd});
test('counts only last 30 days and counts delivered revenue only',()=>{
 const result=buildStoreAnalytics({orders:[
  order('1','p1','delivered','2026-12-20T10:00:00Z',2,1500),
  order('2','p1','pending','2026-12-21T10:00:00Z',1,1500),
  order('3','p2','cancelled','2026-12-01T10:00:00Z',1,900),
  order('4','p2','delivered','2026-11-01T10:00:00Z',9,900)
 ]},now);
 assert.equal(result.orderCount,3);
 assert.equal(result.deliveredCount,1);
 assert.equal(result.deliveredRevenue,3000);
 assert.equal(result.pendingCount,1);
 assert.equal(result.cancelledCount,1);
});
test('ranks delivered products and reports low stock and assistant handoffs',()=>{
 const result=buildStoreAnalytics({
  orders:[order('1','p1','delivered','2026-12-20T10:00:00Z',3,1000),order('2','p2','delivered','2026-12-21T10:00:00Z',1,2000)],
  products:[{id:'p1',name_ar:'منتج أ',product_type:'own',is_published:true,stock_quantity:2},{id:'p2',name_ar:'منتج ب',product_type:'own',is_published:true,stock_quantity:10}],
  messages:[{intent:'assistant_handoff',created_at:'2026-12-22T10:00:00Z'}]
 },now);
 assert.equal(result.topProducts[0].name,'منتج أ');
 assert.equal(result.lowStockProducts.length,1);
 assert.equal(result.handoffCount,1);
 assert.ok(result.insights.some(x=>x.key==='assistant'));
});
test('affiliate clicks are engagement, not inferred sales',()=>{
 const result=buildStoreAnalytics({products:[{id:'a',name_ar:'شريك',product_type:'affiliate',is_published:true,stock_quantity:0}],affiliateClickCounts:{a:12}},now);
 assert.equal(result.topAffiliateClicks[0].clicks,12);
 assert.match(result.insights.find(x=>x.key==='affiliate').detail,/لا تثبت حدوث مبيعات/);
});
test('ignores invalid and future timestamps',()=>{
 const result=buildStoreAnalytics({orders:[order('1','p1','delivered','invalid'),order('2','p1','delivered','2027-01-01T00:00:00Z')]},now);
 assert.equal(result.orderCount,0);
 assert.equal(result.deliveredRevenue,0);
});
