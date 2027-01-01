import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseKey);
export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseKey!)
  : null;

export type Product = {
  id: string;
  seller_id?: string | null;
  seller_review_status?: 'pending' | 'approved' | 'rejected';
  seller_review_note?: string | null;
  slug: string;
  name_ar: string;
  name_fr: string | null;
  description_ar: string | null;
  description_fr: string | null;
  price_dzd: number;
  compare_at_price_dzd: number | null;
  image_urls: string[];
  product_video_url?: string | null;
  stock_quantity: number;
  is_published: boolean;
  category_id?: string | null;
  out_of_stock_since?: string | null;
  auto_hidden_for_stock?: boolean;
  product_type: 'own' | 'affiliate';
  affiliate_url: string | null;
  affiliate_network: string | null;
  affiliate_commission_percent: number | null;
  supplier_fulfilled?: boolean;
  supplier_id?: string | null;
  supplier_cost_dzd?: number | null;
  supplier_margin_dzd?: number | null;
  supplier_product_code?: string | null;
  purchase_cost_dzd?: number | null;
  created_at: string;
};

export const formatPrice = (price: number) =>
  new Intl.NumberFormat('ar-DZ', { maximumFractionDigits: 0 }).format(price) + ' دج';