const DAY_MS = 24 * 60 * 60 * 1000;
const dateValue = value => {
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
};
const money = value => Math.round(Number(value) || 0);

export function buildStoreAnalytics({orders=[], products=[], messages=[], affiliateClickCounts={}}, now=new Date()) {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const since30 = nowMs - 30 * DAY_MS;
  const recentOrders = orders.filter(order => {
    const created = dateValue(order.created_at);
    return created !== null && created >= since30 && created <= nowMs;
  });
  const recentMessages = messages.filter(message => {
    const created = dateValue(message.created_at);
    return created !== null && created >= since30 && created <= nowMs;
  });
  const delivered = recentOrders.filter(order => order.status === 'delivered');
  const cancelled = recentOrders.filter(order => order.status === 'cancelled');
  const pending = recentOrders.filter(order => order.status === 'pending');
  const productRevenue = order => money(order.unit_price_dzd) * Math.max(0, money(order.quantity));
  const revenue = delivered.reduce((sum, order) => sum + productRevenue(order), 0);

  // Keep source ledgers separate. Only supplier orders currently have a verified
  // cost/margin snapshot; do not infer own-product costs or seller commissions.
  const sourceRows = [
    {key:'own',label:'منتجات البركة'},
    {key:'supplier',label:'منتجات المورد'},
    {key:'seller',label:'منتجات البائعين'}
  ];
  const salesBySource = sourceRows.map(source => {
    const rows = delivered.filter(order => source.key === 'supplier'
      ? Boolean(order.supplier_fulfilled)
      : source.key === 'seller'
        ? Boolean(order.seller_id) && !order.supplier_fulfilled
        : !order.supplier_fulfilled && !order.seller_id);
    return {
      ...source,
      orderCount: rows.length,
      units: rows.reduce((sum, order) => sum + Math.max(0,money(order.quantity)),0),
      productRevenue: rows.reduce((sum, order) => sum + productRevenue(order),0),
      deliveryFees: rows.reduce((sum, order) => sum + money(order.delivery_fee_dzd),0),
      collectedTotal: rows.reduce((sum, order) => sum + money(order.total_price_dzd),0),
      supplierCost: source.key === 'supplier' ? rows.reduce((sum, order) => sum + money(order.supplier_cost_dzd) * Math.max(0,money(order.quantity)),0) : null,
      ownRecordedCost: source.key === 'own' ? rows.reduce((sum, order) => sum + (order.own_purchase_cost_dzd == null ? 0 : money(order.own_purchase_cost_dzd) * Math.max(0,money(order.quantity))),0) : null,
      ownCostRecordedUnits: source.key === 'own' ? rows.reduce((sum, order) => sum + (order.own_purchase_cost_dzd == null ? 0 : Math.max(0,money(order.quantity))),0) : null,
      ownCostMissingUnits: source.key === 'own' ? rows.reduce((sum, order) => sum + (order.own_purchase_cost_dzd == null ? Math.max(0,money(order.quantity)) : 0),0) : null,
      ownRecordedGrossMargin: source.key === 'own' ? rows.reduce((sum, order) => sum + (order.own_purchase_cost_dzd == null ? 0 : productRevenue(order) - money(order.own_purchase_cost_dzd) * Math.max(0,money(order.quantity))),0) : null,
      recordedMargin: source.key === 'supplier' ? rows.reduce((sum, order) => sum + money(order.supplier_margin_dzd) * Math.max(0,money(order.quantity)),0) : null
    };
  });
  const productMap = new Map(products.map(product => [product.id, product.name_ar]));
  const productTotals = new Map();
  for (const order of delivered) {
    const key = order.product_id || 'unknown';
    const current = productTotals.get(key) || {product_id:key,name:productMap.get(key) || order.products?.name_ar || 'منتج غير معروف',quantity:0,revenue:0};
    current.quantity += Math.max(0,money(order.quantity));
    current.revenue += productRevenue(order);
    productTotals.set(key,current);
  }
  const topProducts = [...productTotals.values()].sort((a,b)=>b.quantity-a.quantity || b.revenue-a.revenue).slice(0,5);
  const intentTotals = new Map();
  for (const message of recentMessages) {
    const intent = String(message.intent || 'unknown');
    intentTotals.set(intent,(intentTotals.get(intent)||0)+1);
  }
  const topIntents = [...intentTotals.entries()].map(([intent,count])=>({intent,count})).sort((a,b)=>b.count-a.count).slice(0,5);
  const topAffiliateClicks = Object.entries(affiliateClickCounts).map(([product_id,clicks])=>({product_id,name:productMap.get(product_id)||'منتج Affiliate',clicks:money(clicks)})).filter(x=>x.clicks>0).sort((a,b)=>b.clicks-a.clicks).slice(0,5);
  const lowStockProducts = products.filter(p=>p.is_published && p.product_type==='own' && Number(p.stock_quantity)>=0 && Number(p.stock_quantity)<=2)
    .map(p=>({id:p.id,name:p.name_ar,stock:Number(p.stock_quantity)})).slice(0,8);
  const cancellationRate = recentOrders.length ? cancelled.length / recentOrders.length : 0;
  const insights = [];
  if (pending.length) insights.push({key:'pending',title:'طلبات تنتظر المتابعة',detail:pending.length+' طلباً خلال آخر 30 يوماً ما زال قيد الانتظار.'});
  if (recentOrders.length>=4 && cancellationRate>=0.25) insights.push({key:'cancellations',title:'مراجعة حالات الإلغاء',detail:'نسبة الإلغاء '+Math.round(cancellationRate*100)+'%. راجع أسباب الإلغاء قبل تغيير الأسعار أو سياسة التوصيل.'});
  if (lowStockProducts.length) insights.push({key:'stock',title:'مخزون منخفض',detail:lowStockProducts.length+' منتجاً منشوراً لديه 2 وحدات أو أقل.'});
  if (recentMessages.some(m=>m.intent==='assistant_handoff')) insights.push({key:'assistant',title:'فرص لتحسين المساعد',detail:recentMessages.filter(m=>m.intent==='assistant_handoff').length+' سؤالاً لم يفهمه المساعد خلال آخر 30 يوماً.'});
  if (topAffiliateClicks.length) insights.push({key:'affiliate',title:'اهتمام بروابط الشركاء',detail:'النقرات تقيس الاهتمام فقط ولا تثبت حدوث مبيعات أو عمولات.'});
  return {
    periodDays:30, orderCount:recentOrders.length, deliveredCount:delivered.length,
    cancelledCount:cancelled.length, pendingCount:pending.length, cancellationRate,
    deliveredRevenue:revenue, salesBySource, deliveryFeesTotal: salesBySource.reduce((sum,row)=>sum+row.deliveryFees,0),
    messageCount:recentMessages.length,
    handoffCount:recentMessages.filter(m=>m.intent==='assistant_handoff').length,
    topProducts, topIntents, topAffiliateClicks, lowStockProducts, insights
  };
}
