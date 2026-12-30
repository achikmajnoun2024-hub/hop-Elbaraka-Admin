export type AnalyticsOrder = {id:string;product_id:string|null;quantity:number;unit_price_dzd:number;status:string;created_at:string;products?:{name_ar:string}|null};
export type AnalyticsProduct = {id:string;name_ar:string;product_type:string;is_published:boolean;stock_quantity:number};
export type AnalyticsMessage = {intent:string;created_at:string};
export type StoreAnalytics = {
 periodDays:number;orderCount:number;deliveredCount:number;cancelledCount:number;pendingCount:number;cancellationRate:number;
 deliveredRevenue:number;messageCount:number;handoffCount:number;
 topProducts:{product_id:string;name:string;quantity:number;revenue:number}[];
 topIntents:{intent:string;count:number}[];
 topAffiliateClicks:{product_id:string;name:string;clicks:number}[];
 lowStockProducts:{id:string;name:string;stock:number}[];
 insights:{key:string;title:string;detail:string}[];
};
export function buildStoreAnalytics(input:{orders?:AnalyticsOrder[];products?:AnalyticsProduct[];messages?:AnalyticsMessage[];affiliateClickCounts?:Record<string,number>},now?:Date|string|number):StoreAnalytics;
