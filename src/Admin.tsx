import { useEffect, useState } from 'react';
import type { FormEvent, ChangeEvent } from 'react';
import { supabase, formatPrice } from './lib/supabase';
import { cleanLearningQuestion, groupSimilarQuestions } from './knowledgeGrouping.js';
import { suggestKnowledgeDraft } from './knowledgeSuggestions.js';
import { buildStoreAnalytics } from './storeAnalytics.js';
import { classifyProductCategory, createCategorySlug } from './categoryRules.js';
import { preserveAutoHiddenForStock } from './productVisibility.js';
import { canConfirmOrder, canTransitionOrderStatus } from './orderWorkflow.js';
import type { Product } from './lib/supabase';

const storeUrl = import.meta.env.VITE_STORE_URL || 'https://achikmajnoun2024-hub.github.io/Shop-Elbaraka/';

type CustomerMessage = { id:string; customer_name:string|null; customer_phone:string|null; message:string; intent:string; status:'new'|'in_progress'|'resolved'; created_at:string; };
type AssistantKnowledge = { id:string; title:string; category:string; question_patterns:string[]; answer:string; is_active:boolean; created_at:string; updated_at:string; };
type KnowledgeDraft = { title:string; category:string; question_patterns:string; answer:string; is_active:boolean; };
const emptyKnowledge:KnowledgeDraft = { title:'', category:'general', question_patterns:'', answer:'', is_active:false };

type Order = {
  id: string; seller_id?: string | null; order_number: number; product_id: string | null; quantity: number;
  unit_price_dzd: number; delivery_method: 'home'|'office'; delivery_fee_dzd: number; total_price_dzd: number; delivery_office_address: string | null; supplier_fulfilled: boolean; supplier_product_code: string | null; supplier_cost_dzd: number | null; supplier_margin_dzd: number | null; own_purchase_cost_dzd?: number | null; customer_name: string; customer_phone: string;
  wilaya: string; commune: string | null; delivery_address: string; customer_note: string | null;
  status: 'pending' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';
  inventory_reserved: boolean;
  risk_score: number;
  risk_reasons: string[];
  review_status: 'new' | 'review';
  reviewed_at: string | null;
  reviewed_by: string | null;
  created_at: string;
  updated_at: string;
  supplier_tracking_status?: 'awaiting_copy'|'copied'|'submitted'|'supplier_confirmed'|'supplier_shipped'|'supplier_delivered'|'issue'|null;
  supplier_tracking_note?: string | null;
  supplier_tracking_updated_at?: string | null;
  products?: { name_ar: string; slug: string; supplier_product_code?: string | null } | null;
};

const emptyProduct = {
  name_ar: '', name_fr: '', description_ar: '', description_fr: '', category_id: '',
  price_dzd: '', compare_at_price_dzd: '', stock_quantity: '1',
  product_type: 'own' as 'own'|'affiliate', affiliate_url: '', affiliate_network: '', affiliate_commission_percent: '',
  supplier_fulfilled: false, supplier_cost_dzd: '', supplier_margin_dzd: '', supplier_product_code: '', purchase_cost_dzd: '',
  is_published: true, image_urls: [] as string[],
};

function makeSlug(value: string) {
  const base = value.trim().toLowerCase().normalize('NFKC')
    .replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 70);
  return (base || 'product') + '-' + Date.now().toString(36);
}


function Login({ onLogin, onForgot }: { onLogin: (email: string, password: string) => Promise<string | null>; onForgot: (email: string) => Promise<string | null> }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [forgotBusy, setForgotBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setMessage('');
    const result = await onLogin(email.trim(), password);
    if (result) setError(result);
    setBusy(false);
  }
  async function forgot() {
    setForgotBusy(true); setError(''); setMessage('');
    const result = await onForgot(email.trim());
    if (result) setError(result);
    else setMessage('إذا كان البريد مسجلاً، ستصلك رسالة استعادة كلمة المرور. افحص صندوق الوارد والرسائل غير المرغوب فيها.');
    setForgotBusy(false);
  }
  return <main className="admin-login"><form className="admin-login-card" onSubmit={submit}>
    <span className="eyebrow">SHOP ELBARAKA · ADMIN</span><h1>دخول الإدارة</h1>
    <p>هذه المساحة مخصصة لمالك متجر البركة فقط.</p>
    <label>البريد الإلكتروني<input type="email" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)}/></label>
    <label>كلمة المرور<input type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/></label>
    {error && <p className="error-message">{error}</p>}
    {message && <p className="admin-notice">{message}</p>}
    <button className="primary-button full" disabled={busy}>{busy ? 'جارٍ التحقق...' : 'تسجيل الدخول'}</button>
    <button type="button" className="back-link" disabled={forgotBusy || !email.trim()} onClick={forgot}>{forgotBusy ? 'جارٍ إرسال الرابط...' : 'نسيت كلمة المرور؟ أرسل رابط الاستعادة'}</button>
    <a href={storeUrl} className="back-link">العودة إلى المتجر</a>
  </form></main>;
}

export default function Admin() {
  const [checking, setChecking] = useState(true);
  const [recoveryMode, setRecoveryMode] = useState(() => new URLSearchParams(window.location.search).get('reset') === '1');
  const [newPassword, setNewPassword] = useState('');
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [authorized, setAuthorized] = useState(false);
  const [email, setEmail] = useState('');
  const [tab, setTab] = useState<'home'|'products'|'orders'|'messages'|'knowledge'|'analytics'|'sellers'>('home');
  const [products, setProducts] = useState<Product[]>([]);
  const [categories,setCategories]=useState<{id:string;name_ar:string;slug:string;sort_order:number;is_active:boolean}[]>([]);
  const [categoryName,setCategoryName]=useState('');
  const [stockGraceHours,setStockGraceHours]=useState(24);
  const [savingStockSettings,setSavingStockSettings]=useState(false);
  const [orders, setOrders] = useState<Order[]>([]);
  const [customerMessages, setCustomerMessages] = useState<CustomerMessage[]>([]);
  const [assistantKnowledge, setAssistantKnowledge] = useState<AssistantKnowledge[]>([]);
  const [knowledgeDraft, setKnowledgeDraft] = useState<KnowledgeDraft>(emptyKnowledge);
  const [editingKnowledgeId, setEditingKnowledgeId] = useState<string|null>(null);
  const [knowledgeSearch, setKnowledgeSearch] = useState('');
  const [knowledgeBusy, setKnowledgeBusy] = useState(false);
  const [messageFilter, setMessageFilter] = useState('all');
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState(emptyProduct);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState('all');
  const [supplierTrackingFilter, setSupplierTrackingFilter] = useState('all');
  const [orderSourceFilter, setOrderSourceFilter] = useState<'all'|'own'|'supplier'|'seller'>('all');
  const [reviewFilter, setReviewFilter] = useState<'all'|'review'|'unreviewed'>('all');
  const [orderSearch, setOrderSearch] = useState('');
  const [messageSearch, setMessageSearch] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [messageUpdatingId, setMessageUpdatingId] = useState<string | null>(null);
  const [productWizardOpen, setProductWizardOpen] = useState(false);
  const [productStep, setProductStep] = useState(0);
  const [productTypeChosen, setProductTypeChosen] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [productOrderFilter, setProductOrderFilter] = useState('all');
  const [productKindFilter, setProductKindFilter] = useState<'all'|'own'|'affiliate'>('all');
  const [affiliateClickCounts, setAffiliateClickCounts] = useState<Record<string,number>>({});
  const [recentAffiliateClickCounts, setRecentAffiliateClickCounts] = useState<Record<string,number>>({});
  const [sellerRequests,setSellerRequests]=useState<any[]>([]);
  const [sellerProfiles,setSellerProfiles]=useState<any[]>([]);
  const [sellerPrice,setSellerPrice]=useState('0');
  const [sellerDays,setSellerDays]=useState('30');
  const [ccpName,setCcpName]=useState('');
  const [ccpNumber,setCcpNumber]=useState('');
  const [paymentInstructions,setPaymentInstructions]=useState('');
  const [postalAccountDetails,setPostalAccountDetails]=useState('');
  const [bankAccountDetails,setBankAccountDetails]=useState('');
  const [sellerBusy,setSellerBusy]=useState(false);

  async function verifyAdmin() {
    if (!supabase) {
      setAuthorized(false);
      setEmail('');
      return false;
    }
    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError || !user) {
        setAuthorized(false);
        setEmail('');
        return false;
      }
      const { data, error } = await supabase
        .from('admin_users')
        .select('user_id')
        .eq('user_id', user.id)
        .maybeSingle();
      if (error || !data) {
        await supabase.auth.signOut();
        setAuthorized(false);
        setEmail('');
        setNotice(error ? 'تعذر التحقق من صلاحيات الحساب. تحقق من الاتصال ثم أعد المحاولة.' : 'هذا الحساب غير مصرح له بإدارة المتجر.');
        return false;
      }
      setEmail(user.email ?? '');
      setAuthorized(true);
      return true;
    } catch {
      setAuthorized(false);
      setEmail('');
      setNotice('تعذر التحقق من الجلسة بسبب مشكلة اتصال. أعد تحميل الصفحة وحاول مجدداً.');
      return false;
    }
  }

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        await verifyAdmin();
      } finally {
        if (active) setChecking(false);
      }
    }
    void init();
    const { data: listener } = supabase!.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY' && active) setRecoveryMode(true);
      if (event === 'SIGNED_OUT' && active) {
        setAuthorized(false);
        setEmail('');
      }
      window.setTimeout(() => {
        if (!active) return;
        void verifyAdmin().finally(() => {
          if (active) setChecking(false);
        });
      }, 0);
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  async function requestPasswordReset(userEmail: string) {
    if (!userEmail) return 'أدخل البريد الإلكتروني أولاً.';
    try {
      const redirectTo = 'https://achikmajnoun2024-hub.github.io/hop-Elbaraka-Admin/?reset=1';
      const { error } = await supabase!.auth.resetPasswordForEmail(userEmail, { redirectTo });
      return error ? 'تعذر إرسال رابط الاستعادة. تحقق من الاتصال وإعدادات البريد ثم حاول مجدداً.' : null;
    } catch {
      return 'حدث خطأ اتصال أثناء إرسال رابط الاستعادة. حاول مجدداً.';
    }
  }

  async function saveNewPassword() {
    if (newPassword.length < 8) {
      setNotice('كلمة المرور الجديدة يجب أن تتكون من 8 أحرف على الأقل.');
      return;
    }
    setRecoveryBusy(true);
    try {
      const { error } = await supabase!.auth.updateUser({ password: newPassword });
      if (error) {
        setNotice('تعذر تحديث كلمة المرور. قد تكون جلسة الاستعادة منتهية؛ أعد طلب رابط جديد.');
        return;
      }
      setNewPassword('');
      window.history.replaceState({}, document.title, window.location.pathname);
      setRecoveryMode(false);
      setNotice('تم تحديث كلمة المرور بنجاح. يمكنك الآن استخدام كلمة المرور الجديدة.');
      await verifyAdmin();
    } catch {
      setNotice('حدث خطأ اتصال أثناء تحديث كلمة المرور. تحقق من الاتصال ثم حاول مجدداً.');
    } finally {
      setRecoveryBusy(false);
    }
  }

  async function login(userEmail: string, password: string) {
    try {
      const { error } = await supabase!.auth.signInWithPassword({ email: userEmail, password });
      if (error) return 'تعذر تسجيل الدخول. تحقق من البريد وكلمة المرور.';
      const ok = await verifyAdmin();
      return ok ? null : 'الحساب غير مصرح له بإدارة المتجر، أو تعذر التحقق من صلاحياته.';
    } catch {
      setAuthorized(false);
      return 'حدث خطأ اتصال أثناء تسجيل الدخول. تحقق من الإنترنت ثم حاول مجدداً.';
    }
  }


  async function loadSellerRequests() {
    const [r,settings,profiles]=await Promise.all([
      supabase!.from('seller_subscription_requests').select('id,seller_id,payment_method,payment_reference,proof_path,identity_path,status,admin_note,created_at,seller_profiles(store_name,contact_phone,status)').order('created_at',{ascending:false}),
      supabase!.from('marketplace_settings').select('*').eq('id',true).maybeSingle(),
      supabase!.from('seller_profiles').select('user_id,store_name,contact_phone,status,subscription_status,subscription_expires_at,created_at').order('created_at',{ascending:false})
    ]);
    if(r.error||settings.error||profiles.error){setNotice('تعذر تحميل بيانات البائعين والاشتراكات.');return;}
    setSellerRequests(r.data||[]);
    setSellerProfiles(profiles.data||[]);
    setSellerPrice(String(settings.data?.subscription_price_dzd??0));
    setSellerDays(String(settings.data?.subscription_duration_days??30));
    setCcpName(settings.data?.ccp_account_name||'');
    setCcpNumber(settings.data?.ccp_account_number||'');
    setPaymentInstructions(settings.data?.payment_instructions||'');
    setPostalAccountDetails(settings.data?.postal_account_details||'');
    setBankAccountDetails(settings.data?.bank_account_details||'');
  }
  async function openSellerDocument(path:string) {
    const popup=window.open('about:blank','_blank');
    const {data,error}=await supabase!.storage.from('seller-private-documents').createSignedUrl(path,120);
    if(error||!data?.signedUrl){popup?.close();setNotice('تعذر فتح الوثيقة الخاصة.');return;}
    if(popup){popup.opener=null;popup.location.href=data.signedUrl;}
    else window.location.href=data.signedUrl;
  }
  async function reviewSellerRequest(request:any,approved:boolean) {
    if(sellerBusy)return;
    const note=window.prompt(approved?'ملاحظة إدارية اختيارية:':'سبب الرفض (اختياري):',request.admin_note||'');
    if(note===null)return;
    setSellerBusy(true);
    try{
      const {error}=await supabase!.rpc('admin_review_seller_subscription',{
        p_request_id:request.id,
        p_approved:approved,
        p_admin_note:note.trim()||null,
        p_duration_days:Math.max(1,Number(sellerDays)||30)
      });
      if(error)throw error;
      const {error:cleanupError}=await supabase!.storage.from('seller-private-documents').remove(approved?[request.identity_path]:[request.identity_path,request.proof_path]);
      setNotice(cleanupError
        ? (approved?'تم تفعيل الاشتراك، لكن تعذر حذف صورة الهوية تلقائياً. احذفها من الوثائق الخاصة بعد التحقق.':'تم رفض الطلب، لكن تعذر حذف إحدى الوثائق الخاصة تلقائياً.')
        : (approved?(request.seller_profiles?.status==='suspended'?'تم تجديد الاشتراك، لكن المتجر ما زال موقوفاً بقرار الإدارة.':'تمت الموافقة وتفعيل المتجر والاشتراك، وحُذفت صورة الهوية.'):'تم رفض الطلب وحُذفت الوثائق الخاصة.'));
      await loadSellerRequests();
    }catch(e:any){setNotice('تعذر مراجعة الطلب: '+(e?.message||'حاول مجدداً'));}
    finally{setSellerBusy(false);}
  }
  async function approveSellerProduct(product:Product) {
    if(!product.seller_id||product.is_published||sellerBusy)return;
    if(!window.confirm('نشر هذا المنتج في متجر البركة؟'))return;
    setSellerBusy(true);
    const {error}=await supabase!.rpc('admin_approve_seller_product',{p_product_id:product.id});
    setSellerBusy(false);
    if(error){
      const reason=error.message?.includes('SELLER_SUBSCRIPTION_NOT_ACTIVE')
        ?'لا يمكن نشر المنتج لأن اشتراك البائع غير نشط أو انتهت مدته.'
        :error.message?.includes('SELLER_PRODUCT_INCOMPLETE')
          ?'لا يمكن نشر المنتج قبل اكتمال الاسم والسعر والصورة وتوفر قطعة واحدة على الأقل.'
          :'تعذر نشر المنتج. تحقق من بياناته ثم أعد المحاولة.';
      setNotice(reason);return;
    }
    setNotice('تمت الموافقة على المنتج ونشره في المتجر.');
    await loadProducts();
  }
  async function updateSellerStatus(profile:any,activate:boolean) {
    if(sellerBusy)return;
    if(activate&&(!profile.subscription_expires_at||new Date(profile.subscription_expires_at).getTime()<=Date.now())){
      setNotice('انتهت مدة اشتراك هذا البائع. يجب أن يرسل طلب تجديد ويتم اعتماده أولاً.');return;
    }
    if(!window.confirm(activate?'إعادة تفعيل هذا المتجر؟':'إيقاف هذا المتجر مؤقتاً؟'))return;
    setSellerBusy(true);
    const {error}=await supabase!.rpc('admin_set_seller_status',{p_seller_id:profile.user_id,p_status:activate?'active':'suspended'});
    setSellerBusy(false);
    setNotice(error?'تعذر تحديث حالة البائع.':activate?'تمت إعادة تفعيل المتجر.':'تم إيقاف المتجر ومنع إضافة المنتجات.');
    if(!error)await loadSellerRequests();
  }
  async function saveMarketplaceSettings(e:FormEvent) {
    e.preventDefault();
    const price=Number(sellerPrice),days=Number(sellerDays);
    if(!Number.isInteger(price)||price<0||!Number.isInteger(days)||days<1||days>3650){setNotice('تحقق من سعر الاشتراك ومدته.');return;}
    setSellerBusy(true);
    const {error}=await supabase!.from('marketplace_settings').update({subscription_price_dzd:price,subscription_duration_days:days,ccp_account_name:ccpName.trim()||null,ccp_account_number:ccpNumber.trim()||null,payment_instructions:paymentInstructions.trim()||null,postal_account_details:postalAccountDetails.trim()||null,bank_account_details:bankAccountDetails.trim()||null,updated_at:new Date().toISOString()}).eq('id',true);
    setSellerBusy(false);
    setNotice(error?'تعذر حفظ إعدادات الاشتراك.':'تم حفظ سعر الاشتراك ومدته وبيانات التحويل.');
    if(!error)await loadSellerRequests();
  }

  async function loadProducts() {
    try {
      const productRows: Product[] = [];
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await supabase!.rpc('admin_get_products',{p_offset:offset,p_limit:500});
        if (error) {
          setNotice('تعذر تحميل المنتجات. تحقق من الاتصال والصلاحيات ثم أعد المحاولة.');
          return;
        }
        productRows.push(...((data ?? []) as Product[]));
        if ((data ?? []).length < 500) break;
      }
      setProducts(productRows);
      const [categoryResult, settingsResult] = await Promise.all([
        supabase!.from('categories').select('id,name_ar,slug,sort_order,is_active').order('sort_order'),
        supabase!.from('store_settings').select('out_of_stock_grace_hours').eq('id',true).maybeSingle()
      ]);
      const auxiliaryLoadWarnings: string[] = [];
      if (categoryResult.error) {
        auxiliaryLoadWarnings.push('تعذر تحديث قائمة الأصناف؛ تم الاحتفاظ بالقائمة السابقة.');
      } else {
        setCategories((categoryResult.data ?? []) as typeof categories);
      }
      if (settingsResult.error) {
        auxiliaryLoadWarnings.push('تعذر قراءة إعداد مدة إخفاء المنتجات النافدة؛ لم يتم تغيير الإعداد الحالي.');
      } else if (settingsResult.data) {
        const graceHours = Number(settingsResult.data.out_of_stock_grace_hours);
        if (Number.isInteger(graceHours) && graceHours >= 1 && graceHours <= 720) {
          setStockGraceHours(graceHours);
        } else {
          auxiliaryLoadWarnings.push('قيمة مدة السماح في قاعدة البيانات غير صالحة؛ تم الاحتفاظ بالإعداد الحالي.');
        }
      }
      if (auxiliaryLoadWarnings.length) setNotice(auxiliaryLoadWarnings.join(' '));
      const clickRows: { product_id: string; clicked_at: string }[] = []
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await supabase!.from('affiliate_clicks').select('product_id,clicked_at')
          .order('clicked_at', { ascending: true }).order('id', { ascending: true })
          .range(offset, offset + 499);
        if (error) {
          setNotice('تم تحميل المنتجات، لكن تعذر تحديث إحصائيات روابط الشركاء.');
          return;
        }
        clickRows.push(...(data ?? []));
        if ((data ?? []).length < 500) break;
      }
      const counts: Record<string,number> = {};
      const recentCounts: Record<string,number> = {};
      const recentSince = Date.now() - 30 * 24 * 60 * 60 * 1000;
      clickRows.forEach((row) => {
        counts[row.product_id] = (counts[row.product_id] ?? 0) + 1;
        const createdAt = new Date(row.clicked_at).getTime();
        if (Number.isFinite(createdAt) && createdAt >= recentSince && createdAt <= Date.now()) {
          recentCounts[row.product_id] = (recentCounts[row.product_id] ?? 0) + 1;
        }
      });
      setAffiliateClickCounts(counts);
      setRecentAffiliateClickCounts(recentCounts);
    } catch {
      setNotice('انقطع الاتصال أثناء تحميل المنتجات. حدّث القائمة للتحقق من البيانات.');
    }
  }
  async function loadCustomerMessages() {
    try {
      const rows: CustomerMessage[] = [];
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await supabase!.from('customer_messages').select('*')
          .order('created_at', { ascending: false }).order('id', { ascending: true }).range(offset, offset + 499);
        if (error) {
          setNotice('تعذر تحميل رسائل الزبائن. تحقق من الاتصال ثم أعد المحاولة.');
          return;
        }
        rows.push(...((data ?? []) as CustomerMessage[]));
        if ((data ?? []).length < 500) break;
      }
      setCustomerMessages(rows);
    } catch {
      setNotice('انقطع الاتصال أثناء تحميل رسائل الزبائن. أعد تحديث القائمة.');
    }
  }
  async function loadAssistantKnowledge() {
    try {
      const { data, error } = await supabase!.from('assistant_knowledge').select('*').order('updated_at', { ascending: false });
      if (error) { setNotice('تعذر تحميل قاعدة معرفة المساعد. تحقق من الصلاحيات والاتصال.'); return; }
      setAssistantKnowledge((data ?? []) as AssistantKnowledge[]);
    } catch {
      setNotice('انقطع الاتصال أثناء تحميل قاعدة المعرفة.');
    }
  }
  function startKnowledgeFromQuestion(question:string) {
    const suggestion=suggestKnowledgeDraft(question,assistantKnowledge,products);
    setEditingKnowledgeId(null);
    setKnowledgeDraft({ title:suggestion.title, category:suggestion.category, question_patterns:suggestion.question_patterns, answer:suggestion.answer, is_active:false });
    setNotice(suggestion.kind==='knowledge'
      ? 'اقتراح مسودة مبني على إجابة معتمدة سابقة: '+(suggestion.source??'')+' ('+Math.round((suggestion.confidence??0)*100)+'% تطابق). راجع دقة الإجابة قبل الحفظ.'
      : suggestion.kind==='product'
        ? 'اقتراح مسودة مبني على بيانات منتج منشور ومتوفر: '+(suggestion.source??'')+' ('+Math.round((suggestion.confidence??0)*100)+'% تطابق). تحقق من المعلومات قبل الحفظ.'
        : suggestion.reason??'اكتب الإجابة يدوياً بعد التحقق.');
    setTab('knowledge');
    window.scrollTo({top:0,behavior:'smooth'});
  }
  function suggestCurrentKnowledgeAnswer() {
    const question=knowledgeDraft.question_patterns.split(/\\r?\\n|[,،]/).map(value=>value.trim()).find(Boolean)??'';
    if(!question) { setNotice('أدخل سؤالاً أو عبارة بحث أولاً حتى أقترح إجابة.'); return; }
    const suggestion=suggestKnowledgeDraft(question,assistantKnowledge,products);
    if(suggestion.kind==='manual') {
      setNotice(suggestion.reason??'لا توجد إجابة موثوقة؛ اكتب الإجابة بعد التحقق من سياسة المتجر.');
      return;
    }
    setKnowledgeDraft(current=>({...current,title:current.title.trim()||suggestion.title,category:current.category==='general'?suggestion.category:current.category,answer:suggestion.answer,is_active:false}));
    setNotice(suggestion.kind==='knowledge'
      ? 'تم اقتراح مسودة من معرفة منشورة: '+(suggestion.source??'')+' ('+Math.round((suggestion.confidence??0)*100)+'% تطابق). لم يتم النشر؛ راجعها قبل الحفظ.'
      : 'تم اقتراح مسودة من بيانات المنتج المنشور والمتوفر: '+(suggestion.source??'')+'. لم يتم النشر؛ راجعها قبل الحفظ.');
  }
  function editKnowledge(item:AssistantKnowledge) {
    setEditingKnowledgeId(item.id);
    setKnowledgeDraft({ title:item.title, category:item.category, question_patterns:item.question_patterns.join('\n'), answer:item.answer, is_active:item.is_active });
    window.scrollTo({top:0,behavior:'smooth'});
  }
  async function saveKnowledge(e:FormEvent) {
    e.preventDefault();
    const patterns = [...new Set(knowledgeDraft.question_patterns.split(/\r?\n|[,،]/).map(x=>x.trim()).filter(Boolean))].slice(0,30);
    if (knowledgeDraft.title.trim().length<2 || knowledgeDraft.category.trim().length<2 || knowledgeDraft.answer.trim().length<5) {
      setNotice('أكمل عنوان المعرفة والتصنيف والإجابة قبل الحفظ.'); return;
    }
    setKnowledgeBusy(true); setNotice('');
    try {
      const { data:{user} } = await supabase!.auth.getUser();
      const payload = { title:knowledgeDraft.title.trim(), category:knowledgeDraft.category.trim(), question_patterns:patterns, answer:knowledgeDraft.answer.trim(), is_active:knowledgeDraft.is_active, updated_at:new Date().toISOString(), ...(editingKnowledgeId?{}:{created_by:user?.id??null}) };
      const result = editingKnowledgeId
        ? await supabase!.from('assistant_knowledge').update(payload).eq('id',editingKnowledgeId).select('id').maybeSingle()
        : await supabase!.from('assistant_knowledge').insert(payload).select('id').single();
      if (result.error || !result.data) { setNotice('لم يتم تأكيد حفظ المعرفة. ربما لم تعد موجودة أو توجد مشكلة اتصال أو صلاحيات.'); return; }
      setNotice(knowledgeDraft.is_active?'تم حفظ المعرفة ونشرها في قاعدة المعرفة.':'تم حفظ المعرفة كمسودة ولم تُنشر للزبائن.');
      setKnowledgeDraft(emptyKnowledge); setEditingKnowledgeId(null); await loadAssistantKnowledge();
    } catch {
      setNotice('حدث خطأ اتصال أثناء حفظ المعرفة.');
    } finally { setKnowledgeBusy(false); }
  }
  async function toggleKnowledge(item:AssistantKnowledge) {
    setKnowledgeBusy(true);
    try {
      const {data,error} = await supabase!.from('assistant_knowledge').update({is_active:!item.is_active,updated_at:new Date().toISOString()}).eq('id',item.id).select('id').maybeSingle();
      if(error || !data) setNotice('لم يتم تأكيد تغيير حالة نشر المعرفة. ربما لم تعد موجودة أو لا توجد صلاحية.');
      else { setNotice(item.is_active?'تم إيقاف نشر المعرفة.':'تم نشر المعرفة.'); await loadAssistantKnowledge(); }
    } catch { setNotice('انقطع الاتصال أثناء تغيير حالة النشر.'); }
    finally { setKnowledgeBusy(false); }
  }
  async function deleteKnowledge(item:AssistantKnowledge) {
    if(!window.confirm('هل تريد حذف هذه المعرفة نهائياً؟')) return;
    setKnowledgeBusy(true);
    try {
      const {data,error} = await supabase!.from('assistant_knowledge').delete().eq('id',item.id).select('id').maybeSingle();
      if(error || !data) setNotice('لم يتم تأكيد حذف المعرفة. ربما حُذفت مسبقاً أو لا توجد صلاحية.');
      else { setNotice('تم حذف المعرفة.'); if(editingKnowledgeId===item.id){setEditingKnowledgeId(null);setKnowledgeDraft(emptyKnowledge);} await loadAssistantKnowledge(); }
    } catch { setNotice('انقطع الاتصال أثناء حذف المعرفة.'); }
    finally { setKnowledgeBusy(false); }
  }
  async function updateCustomerMessage(id:string,status:CustomerMessage['status']) {
    if (messageUpdatingId) return;
    setMessageUpdatingId(id);
    try {
      const { data, error } = await supabase!.from('customer_messages').update({status,updated_at:new Date().toISOString()}).eq('id',id).select('id').maybeSingle();
      setNotice(error || !data ? 'لم يتم تأكيد تحديث حالة الرسالة. ربما لم تعد موجودة أو لا توجد صلاحية.' : 'تم تحديث حالة الرسالة.');
      if(!error && data) await loadCustomerMessages();
    } catch {
      setNotice('انقطع الاتصال أثناء تحديث الرسالة. حدّث القائمة للتحقق من حالتها.');
    } finally {
      setMessageUpdatingId(null);
    }
  }
  async function resolveCustomerMessages(ids:string[]) {
    const pendingIds = [...new Set(ids)].filter(Boolean);
    if (!pendingIds.length || messageUpdatingId) return;
    setMessageUpdatingId('bulk');
    try {
      const { data, error } = await supabase!.from('customer_messages')
        .update({status:'resolved',updated_at:new Date().toISOString()})
        .in('id',pendingIds).select('id');
      if (error) {
        setNotice('تعذر تعليم مجموعة الأسئلة كمراجعة. حدّث القائمة للتحقق من حالتها.');
      } else if ((data ?? []).length !== pendingIds.length) {
        setNotice('تم تحديث بعض الأسئلة فقط؛ حدّث القائمة للتحقق من البقية.');
        await loadCustomerMessages();
      } else {
        setNotice('تم تعليم جميع أسئلة المجموعة كمراجعة.');
        await loadCustomerMessages();
      }
    } catch {
      setNotice('انقطع الاتصال أثناء مراجعة مجموعة الأسئلة. حدّث القائمة للتحقق من حالتها.');
    } finally {
      setMessageUpdatingId(null);
    }
  }

  async function loadOrders() {
    try {
      const {data,error}=await supabase!.rpc('admin_get_orders');
      if(error){setNotice('تعذر تحميل الطلبات. تحقق من صلاحيات الإدارة ثم أعد المحاولة.');return;}
      setOrders((data??[]) as Order[]);
    } catch {
      setNotice('انقطع الاتصال أثناء تحميل الطلبات. حدّث القائمة للتحقق من حالتها.');
    }
  }

  useEffect(() => {
    if (authorized) { void loadProducts(); void loadOrders(); void loadCustomerMessages(); void loadAssistantKnowledge(); void loadSellerRequests(); }
  }, [authorized]);
  useEffect(()=>{if(!authorized||(tab!=='sellers'&&tab!=='home'))return;const timer=window.setInterval(()=>{void loadSellerRequests();},30000);return()=>window.clearInterval(timer);},[authorized,tab]);

  // Keep the orders inbox current while the administrator is viewing it.
  useEffect(() => {
    if (!authorized || (tab !== 'orders' && tab !== 'home')) return;
    const refreshId = window.setInterval(() => { void loadOrders(); }, 30000);
    return () => window.clearInterval(refreshId);
  }, [authorized, tab]);

  // Refresh the customer inbox and its unread counter while it is open.
  useEffect(() => {
    if (!authorized || tab !== 'messages') return;
    const refreshId = window.setInterval(() => { void loadCustomerMessages(); }, 30000);
    return () => window.clearInterval(refreshId);
  }, [authorized, tab]);

  function startEdit(product: Product) {
    if (busy) return;
    setEditing(product.id);
    setProductTypeChosen(true);
    setProductWizardOpen(true);
    setProductStep(1);
    setDraft({
      name_ar: product.name_ar, name_fr: product.name_fr ?? '',
      description_ar: product.description_ar ?? '', description_fr: product.description_fr ?? '',
      price_dzd: String(product.price_dzd), compare_at_price_dzd: product.compare_at_price_dzd == null ? '' : String(product.compare_at_price_dzd),
      stock_quantity: String(product.stock_quantity), is_published: product.is_published, category_id: product.category_id??'',
      product_type: product.product_type ?? 'own', affiliate_url: product.affiliate_url ?? '',
      affiliate_network: product.affiliate_network ?? '',
      affiliate_commission_percent: product.affiliate_commission_percent == null ? '' : String(product.affiliate_commission_percent),
      supplier_fulfilled: Boolean(product.supplier_fulfilled), supplier_cost_dzd: product.supplier_cost_dzd == null ? '' : String(product.supplier_cost_dzd),
      supplier_margin_dzd: product.supplier_margin_dzd == null ? '' : String(product.supplier_margin_dzd), supplier_product_code: product.supplier_product_code ?? '', purchase_cost_dzd: product.purchase_cost_dzd == null ? '' : String(product.purchase_cost_dzd),
      image_urls: product.image_urls ?? [],
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function resetDraft() { setEditing(null); setDraft(emptyProduct); setProductWizardOpen(false); setProductStep(0); setProductTypeChosen(false); }
  function advanceProductWizard(e: FormEvent) {
    e.preventDefault();
    if (productStep === 0 && !productTypeChosen) { setNotice('اختر أولاً: منتج خاص بك أو منتج Affiliate.'); return; }
    if (productStep === 1 && !draft.name_ar.trim()) { setNotice('أدخل اسم المنتج بالعربية للمتابعة.'); return; }
    if (productStep === 3) {
      const price=Number(draft.price_dzd), stock=draft.supplier_fulfilled?0:Number(draft.stock_quantity);
      const supplierCost=draft.supplier_cost_dzd.trim()?Number(draft.supplier_cost_dzd):null;
      const supplierMargin=draft.supplier_margin_dzd.trim()?Number(draft.supplier_margin_dzd):null;
      const compare=draft.compare_at_price_dzd.trim()?Number(draft.compare_at_price_dzd):null;
      const commission=draft.affiliate_commission_percent.trim()?Number(draft.affiliate_commission_percent):null;
      if(!Number.isFinite(price)||price<0||(draft.product_type==='own'&&!draft.supplier_fulfilled&&(!Number.isInteger(stock)||stock<0))||(draft.product_type==='own'&&draft.supplier_fulfilled&&(!supplierCost||supplierCost<=0||supplierMargin===null||!Number.isFinite(supplierMargin)||supplierMargin<0||price!==supplierCost+supplierMargin))||(compare!==null&&(!Number.isFinite(compare)||compare<price))){setNotice('راجع السعر والمخزون وسعر التخفيض قبل المتابعة.');return;}
      if(draft.product_type==='affiliate'&&(!(draft.affiliate_url.trim().startsWith('https://') || draft.affiliate_url.trim().startsWith('http://'))||(commission!==null&&(!Number.isFinite(commission)||commission<0||commission>100)))){setNotice('أدخل رابط إحالة صحيحاً، وتحقق من نسبة العمولة.');return;}
    }
    setNotice('');
    const focused=document.querySelector('.wizard-form input:focus, .wizard-form textarea:focus, .wizard-form select:focus') as HTMLElement|null; focused?.blur();
    if(document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if(productStep<5)setProductStep(step=>step+1); else void saveProduct(e);
  }

  async function cleanupUnreferencedImages(urls: string[]): Promise<boolean> {
    let failed = false;
    for (const url of [...new Set(urls)]) {
      let path = '';
      try {
        const parsed = new URL(url);
        const marker = '/storage/v1/object/public/store-images/';
        const at = parsed.pathname.indexOf(marker);
        if (at < 0) continue;
        path = decodeURIComponent(parsed.pathname.slice(at + marker.length));
      } catch {
        continue;
      }
      try {
        const { data: references, error: referenceError } = await supabase!
          .from('products').select('id').contains('image_urls', [url]).limit(1);
        if (referenceError) {
          failed = true;
          continue;
        }
        if ((references ?? []).length > 0) continue;
        const { error: removeError } = await supabase!.storage.from('store-images').remove([path]);
        if (removeError) failed = true;
      } catch {
        failed = true;
      }
    }
    return failed;
  }

  async function uploadImages(e: ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const files = Array.from(input.files ?? []);
    if (!files.length || busy) return;
    setBusy(true); setNotice('');
    const urls = [...draft.image_urls];
    let failed = false;
    try {
      for (const file of files) {
        if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type) || file.size > 5 * 1024 * 1024) {
          failed = true;
          setNotice('يسمح فقط بصور JPG وPNG وWebP وGIF، بحجم لا يتجاوز 5 ميغابايت للصورة.');
          continue;
        }
        const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
        const path = `products/${crypto.randomUUID()}.${ext}`;
        const { error } = await supabase!.storage.from('store-images').upload(path, file, { contentType: file.type, upsert: false });
        if (error) {
          failed = true;
          setNotice('فشل رفع صورة. تحقق من الاتصال وصلاحيات التخزين.');
          continue;
        }
        urls.push(supabase!.storage.from('store-images').getPublicUrl(path).data.publicUrl);
      }
      setDraft(d => ({ ...d, image_urls: urls }));
      if (!failed) setNotice('تم رفع الصور بنجاح.');
    } catch {
      setDraft(d => ({ ...d, image_urls: urls }));
      setNotice('انقطع الاتصال أثناء رفع الصور. احتفظنا بالصور التي اكتمل رفعها؛ أعد المحاولة للصور المتبقية.');
    } finally {
      setBusy(false);
      input.value = '';
    }
  }

  async function saveProduct(e: FormEvent) {
    e.preventDefault();
    const price = Number(draft.price_dzd);
    const stock = draft.product_type === 'affiliate' || draft.supplier_fulfilled ? 0 : Number(draft.stock_quantity);
    const supplierCost = draft.supplier_cost_dzd.trim() ? Number(draft.supplier_cost_dzd) : null;
    const supplierMargin = draft.supplier_margin_dzd.trim() ? Number(draft.supplier_margin_dzd) : null;
    const ownPurchaseCost = draft.purchase_cost_dzd.trim() ? Number(draft.purchase_cost_dzd) : null;
    const compare = draft.compare_at_price_dzd.trim() ? Number(draft.compare_at_price_dzd) : null;
    const commission = draft.affiliate_commission_percent.trim() ? Number(draft.affiliate_commission_percent) : null;
    if (draft.supplier_fulfilled && draft.is_published && (!draft.supplier_product_code.trim() || !draft.description_ar.trim() || draft.image_urls.length === 0)) {
      setNotice('لا يمكن نشر منتج المورد قبل إدخال رمز المورد ووصف دقيق وإضافة صورة واحدة على الأقل. احفظه كمسودة إلى أن تكتمل المعلومات.'); return;
    }
    if (!draft.name_ar.trim() || !Number.isFinite(price) || price < 0 || (draft.product_type === 'own' && !draft.supplier_fulfilled && (!Number.isInteger(stock) || stock < 0)) || (draft.product_type === 'own' && draft.supplier_fulfilled && (!supplierCost || supplierCost <= 0 || supplierMargin === null || !Number.isFinite(supplierMargin) || supplierMargin < 0 || price !== supplierCost + supplierMargin)) ||
      (draft.product_type === 'own' && !draft.supplier_fulfilled && ownPurchaseCost !== null && (!Number.isFinite(ownPurchaseCost) || ownPurchaseCost < 0)) ||
      (compare !== null && (!Number.isFinite(compare) || compare < price)) ||
      (draft.product_type === 'affiliate' && (!(draft.affiliate_url.trim().startsWith('https://') || draft.affiliate_url.trim().startsWith('http://')) || (commission !== null && (!Number.isFinite(commission) || commission < 0 || commission > 100))))) {
      setNotice('راجع الاسم والسعر والمخزون وسعر التخفيض.'); return;
    }
    setBusy(true); setNotice('');
    const existingProduct = editing ? products.find(product => product.id === editing) : null;
    const payload = {
      name_ar: draft.name_ar.trim(), name_fr: draft.name_fr.trim() || null,
      description_ar: draft.description_ar.trim() || null, description_fr: draft.description_fr.trim() || null,
      price_dzd: price, compare_at_price_dzd: compare, stock_quantity: stock,
      category_id: draft.category_id || classifyProductCategory(draft.name_ar+' '+draft.description_ar,categories),
      auto_hidden_for_stock: preserveAutoHiddenForStock(existingProduct),
      is_published: draft.is_published, image_urls: draft.image_urls,
      product_type: draft.product_type,
      supplier_fulfilled: draft.product_type === 'own' && draft.supplier_fulfilled,
      supplier_cost_dzd: draft.product_type === 'own' && draft.supplier_fulfilled ? supplierCost : null,
      supplier_margin_dzd: draft.product_type === 'own' && draft.supplier_fulfilled ? supplierMargin : null,
      supplier_product_code: draft.product_type === 'own' && draft.supplier_fulfilled ? (draft.supplier_product_code.trim() || null) : null,
      purchase_cost_dzd: draft.product_type === 'own' && !draft.supplier_fulfilled ? ownPurchaseCost : null,
      affiliate_url: draft.product_type === 'affiliate' ? draft.affiliate_url.trim() : null,
      affiliate_network: draft.product_type === 'affiliate' ? (draft.affiliate_network.trim() || null) : null,
      affiliate_commission_percent: draft.product_type === 'affiliate' ? commission : null,
    };
    try {
      const result = editing
        ? await supabase!.from('products').update(payload).eq('id', editing).select('id').maybeSingle()
        : await supabase!.from('products').insert({ ...payload, slug: makeSlug(draft.name_ar) }).select('id').single();
      if (result.error || !result.data) {
        setNotice(editing
          ? 'لم يتم تحديث المنتج: لم يُعثر عليه أو لا توجد صلاحية لتعديله. حدّث القائمة وتحقق من المنتج.'
          : 'لم يتم حفظ المنتج. تحقق من الاتصال والبيانات ثم حاول مجدداً.');
      } else {
        const removedImages = existingProduct
          ? (existingProduct.image_urls ?? []).filter(url => !draft.image_urls.includes(url))
          : [];
        const cleanupFailed = removedImages.length ? await cleanupUnreferencedImages(removedImages) : false;
        setNotice((editing ? 'تم تحديث المنتج.' : 'تمت إضافة المنتج بنجاح.') +
          (cleanupFailed ? ' تعذر حذف بعض الصور القديمة غير المستخدمة؛ لم تتأثر بيانات المنتج.' : ''));
        resetDraft();
        await loadProducts();
      }
    } catch {
      setNotice('انقطع الاتصال أثناء حفظ المنتج. تحقق من القائمة قبل إعادة المحاولة.');
    } finally {
      setBusy(false);
    }
  }

  async function addCategory(){
    const name=categoryName.trim();
    if(name.length<2){setNotice('اسم الصنف قصير جداً.');return;}
    try {
      const slug=createCategorySlug(name);
      const {data,error}=await supabase!.from('categories').insert({name_ar:name,slug,sort_order:categories.length*10,is_active:true}).select('id').single();
      if(error||!data){setNotice('لم تتم إضافة الصنف. قد يكون الاسم مستخدماً أو توجد مشكلة اتصال أو صلاحيات.');return;}
      setCategoryName('');
      setNotice('تمت إضافة الصنف.');
      await loadProducts();
    } catch {
      setNotice('انقطع الاتصال أثناء إضافة الصنف. حدّث القائمة للتحقق قبل إعادة المحاولة.');
    }
  }
  async function toggleCategory(category:{id:string;is_active:boolean}){
    try {
      const {data,error}=await supabase!.from('categories').update({is_active:!category.is_active,updated_at:new Date().toISOString()}).eq('id',category.id).select('id').maybeSingle();
      if(error||!data){setNotice('لم يتم تحديث الصنف. ربما لم يعد موجوداً أو لا توجد صلاحية.');return;}
      setNotice('تم تحديث الصنف.');
      await loadProducts();
    } catch {
      setNotice('انقطع الاتصال أثناء تحديث الصنف. حدّث القائمة للتحقق من حالته.');
    }
  }
  async function saveStockGrace(){
    if(!Number.isInteger(stockGraceHours)||stockGraceHours<1||stockGraceHours>720){setNotice('اختر مدة بين ساعة و720 ساعة.');return;}
    setSavingStockSettings(true);
    try {
      const {data,error}=await supabase!.from('store_settings').upsert({id:true,out_of_stock_grace_hours:stockGraceHours,updated_at:new Date().toISOString()}).select('id').single();
      setNotice(error||!data?'لم يتم تأكيد حفظ مدة السماح. أعد تحميل الإعداد للتحقق.':'تم حفظ مدة السماح.');
    } catch {
      setNotice('انقطع الاتصال أثناء حفظ مدة السماح. أعد تحميل الإعداد للتحقق قبل المحاولة مجدداً.');
    } finally {
      setSavingStockSettings(false);
    }
  }

  async function deleteProduct(product: Product) {
    if (busy) return;
    if (!window.confirm(`تحذير: هل تريد حذف المنتج «${product.name_ar}» نهائياً بكل بياناته؟ سيتم حذف إحصائيات Affiliate المرتبطة به، وستبقى الطلبات السابقة محفوظة دون ربط بهذا المنتج. لا يمكن التراجع عن العملية.`)) return;
    setBusy(true);
    setNotice('');
    try {
      const { data, error } = await supabase!.rpc('admin_delete_product', { p_product_id: product.id });
      if (error) {
        setNotice('تعذر حذف المنتج نهائياً. لم يتم تأكيد الحذف؛ تحقق من الاتصال والصلاحيات ثم حدّث القائمة.');
        return;
      }
      if (!data) {
        setNotice('المنتج غير موجود أو سبق حذفه. حدّث القائمة.');
        return;
      }
      const imageCleanupFailed = product.image_urls?.length
        ? await cleanupUnreferencedImages(product.image_urls)
        : false;
      const imageCleanupWarning = imageCleanupFailed
        ? ' تعذر حذف بعض ملفات الصور القديمة من التخزين؛ الصور التي ما زالت مستخدمة لم تُحذف.'
        : '';
      if (editing === product.id) resetDraft();
      setNotice('تم حذف سجل المنتج وإحصائياته المرتبطة، مع الاحتفاظ بالطلبات السابقة.' + imageCleanupWarning);
      await loadProducts();
      await loadOrders();
    } catch {
      setNotice('انقطع الاتصال أثناء الحذف. حدّث القائمتين للتحقق من الحالة قبل إعادة المحاولة.');
    } finally {
      setBusy(false);
    }
  }

  async function markOrderReviewed(order: Order) {
    if (updatingOrderId || order.review_status !== 'review' || order.reviewed_at) return;
    setUpdatingOrderId(order.id);
    setNotice('');
    try {
      const { data: { user }, error: userError } = await supabase!.auth.getUser();
      if (userError || !user) { setNotice('انتهت جلسة الإدارة أو تعذر التحقق منها. سجّل الدخول مجدداً.'); return; }
      const { data, error } = await supabase!.from('orders')
        .update({ reviewed_at: new Date().toISOString(), reviewed_by: user.id })
        .eq('id', order.id).is('reviewed_at', null).select('id').maybeSingle();
      if (error || !data) {
        setNotice('لم يتم تأكيد تسجيل المراجعة. ربما راجع الطلب مدير آخر؛ حدّث القائمة للتحقق.');
      } else {
        setNotice('تم تسجيل مراجعة الطلب وحفظ حساب المدير ووقت المراجعة.');
        await loadOrders();
      }
    } catch {
      setNotice('انقطع الاتصال أثناء تسجيل المراجعة. حدّث الطلب للتحقق قبل إعادة المحاولة.');
    } finally { setUpdatingOrderId(null); }
  }

  async function copySupplierOrder(order: Order) {
    const text = [
      'طلب متجر البركة #' + order.order_number,
      'المنتج: ' + (order.products?.name_ar ?? 'منتج'),
      'رمز المنتج لدى المورد: ' + (order.supplier_product_code ?? order.products?.supplier_product_code ?? 'غير مسجل'),
      'الكمية: ' + order.quantity,
      'الاسم: ' + order.customer_name,
      'الهاتف: ' + order.customer_phone,
      'الولاية: ' + order.wilaya,
      'البلدية: ' + (order.commune ?? ''),
      'العنوان: ' + order.delivery_address,
      'التوصيل: ' + (order.delivery_method === 'office' ? 'مكتب' : 'منزل'),
      ...(order.delivery_method === 'office' ? ['عنوان المكتب: ' + (order.delivery_office_address ?? 'غير محفوظ'), 'المكتب الذي اختاره الزبون: ' + order.delivery_address] : []),
      'مصاريف التوصيل: ' + formatPrice(order.delivery_fee_dzd || 0),
      'المبلغ النهائي عند الاستلام: ' + formatPrice(order.total_price_dzd ?? order.unit_price_dzd * order.quantity),
      'ملاحظة: ' + (order.customer_note ?? '')
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      const { error } = await supabase!.rpc('admin_update_supplier_tracking', { p_order_id: order.id, p_status: 'copied', p_note: null });
      if (error) {
        setNotice('تم نسخ بيانات الطلب #' + order.order_number + '، لكن تعذر تسجيل حالة النسخ. حدّث الطلب للتحقق.');
      } else {
        setNotice('تم نسخ بيانات الطلب #' + order.order_number + ' وتسجيل حالة «تم النسخ». هذا لا يعني أنه أُرسل للمورد.');
        await loadOrders();
      }
    } catch {
      setNotice('تعذر النسخ تلقائياً. انسخ بيانات الزبون من تفاصيل الطلب.');
    }
  }

  async function updateSupplierTracking(order: Order, status: NonNullable<Order['supplier_tracking_status']>) {
    if (!order.supplier_fulfilled || updatingOrderId) return;
    const current = order.supplier_tracking_status ?? 'awaiting_copy';
    if (current === status) return;
    const note = window.prompt(status === 'issue' ? 'اشرح مشكلة المورد (مطلوب):' : 'ملاحظة اختيارية حول تحديث المورد:', order.supplier_tracking_note ?? '');
    if (note === null) return;
    if (status === 'issue' && !note.trim()) { setNotice('اكتب سبب المشكلة حتى يسهل الرجوع إليها.'); return; }
    setUpdatingOrderId(order.id);
    setNotice('');
    try {
      const { error } = await supabase!.rpc('admin_update_supplier_tracking', {
        p_order_id: order.id, p_status: status, p_note: note.trim() || null
      });
      if (error) {
        setNotice('تعذر حفظ متابعة المورد. لم تتغير حالة طلب الزبون؛ حدّث الطلب ثم حاول مجدداً.');
      } else {
        setNotice('تم تحديث متابعة المورد وحفظ سجل العملية. حالة طلب الزبون والمخزون لم تتغير.');
        await loadOrders();
      }
    } catch {
      setNotice('انقطع الاتصال أثناء تحديث متابعة المورد. حدّث الطلب للتحقق قبل إعادة المحاولة.');
    } finally { setUpdatingOrderId(null); }
  }

  async function updateStatus(order: Order, status: Order['status']) {
    if (order.status === status || updatingOrderId) return;
    if (status === 'confirmed' && !canConfirmOrder(order.review_status, order.reviewed_at, order.reviewed_by)) {
      setNotice('هذا الطلب مصنف للمراجعة. راجع بياناته واضغط «تمت مراجعة الطلب» قبل تأكيده.');
      return;
    }
    if (!canTransitionOrderStatus(order.status, status)) {
      setNotice('تغيير الحالة غير مسموح. اتبع التسلسل: قيد الانتظار ← مؤكد ← تم الشحن ← تم التسليم، ويمكن إلغاء الطلب قبل الشحن.');
      return;
    }
    if (status === 'confirmed' && !window.confirm(order.supplier_fulfilled ? `هل تؤكد طلب المورد #${order.order_number}؟ لن يُحجز مخزون متجر البركة. بعد التأكيد مرّر بيانات الطلب إلى المورد يدوياً.` : `هل تؤكد الطلب #${order.order_number}؟ سيتم حجز ${order.quantity} وحدة من المخزون الآن.`)) return;
    if (status === 'cancelled') {
      const stockMessage = order.inventory_reserved
        ? ' ستُعاد الكمية المحجوزة إلى المخزون.'
        : ' لن تتغير كمية المخزون لأن الطلب لم يُؤكّد بعد.';
      if (!window.confirm(`هل تريد إلغاء الطلب #${order.order_number}؟${stockMessage}`)) return;
    }
    if (order.status === 'cancelled' && status === 'pending' &&
      !window.confirm(`إعادة فتح الطلب #${order.order_number} ستعيده إلى الانتظار فقط، ولن تحجز المخزون حتى تؤكده مجدداً. هل تريد المتابعة؟`)) return;
    setUpdatingOrderId(order.id);
    setNotice('');
    try {
      const { data, error } = await supabase!.from('orders').update({ status }).eq('id', order.id).select('id').maybeSingle();
      if (error || !data) {
        const errorMessage = error?.message?.toLowerCase() ?? '';
        setNotice(errorMessage.includes('insufficient_stock') || errorMessage.includes('insufficient stock')
          ? 'لا يمكن تأكيد الطلب: المخزون المتاح حالياً لا يكفي للكمية المطلوبة.'
          : errorMessage.includes('order_status_transition_not_allowed')
            ? 'هذا الانتقال غير مسموح. تحقق من حالة الطلب وحدّث القائمة.'
            : errorMessage.includes('order_product_unavailable')
              ? 'لا يمكن تأكيد الطلب لأن المنتج حُذف أو لم يعد مرتبطاً به.'
              : 'تعذر تحديث حالة الطلب. تحقق من الاتصال ثم حدّث القائمة.');
      } else {
        setNotice(status === 'confirmed'
          ? (order.supplier_fulfilled ? 'تم تأكيد طلب المورد دون حجز مخزون البركة. انسخ بياناته ومرّرها للمورد يدوياً.' : 'تم تأكيد الطلب وحجز الكمية من المخزون بنجاح.')
          : status === 'cancelled'
            ? (order.inventory_reserved ? 'تم إلغاء الطلب وإرجاع الكمية إلى المخزون.' : 'تم إلغاء الطلب دون تغيير المخزون لأنه لم يكن مؤكداً.')
            : status === 'pending' && order.status === 'cancelled'
              ? 'تمت إعادة الطلب إلى الانتظار دون حجز المخزون.'
              : 'تم تحديث حالة الطلب بنجاح.');
        await loadOrders();
        await loadProducts();
      }
    } catch {
      setNotice('انقطع الاتصال أثناء تحديث الطلب. حدّث القائمة للتحقق من حالته قبل إعادة المحاولة.');
    } finally {
      setUpdatingOrderId(null);
    }
  }
  async function deleteOrder(order: Order) {
    if (updatingOrderId) return;
    const stockMessage = order.status === 'confirmed' && order.inventory_reserved
      ? ' سيتم إرجاع الكمية المحجوزة إلى المخزون.'
      : ' لن تتغير كمية المخزون لأن الطلب لم يكن مؤكداً أو لأنه مشحون/مسلّم/ملغى.';
    if (!window.confirm(`هل تريد حذف الطلب #${order.order_number} نهائياً؟${stockMessage} لا يمكن التراجع عن الحذف.`)) return;
    setUpdatingOrderId(order.id);
    setNotice('');
    try {
      const { data, error } = await supabase!.rpc('admin_delete_order', { p_order_id: order.id });
      if (error) {
        setNotice('تعذر حذف الطلب نهائياً. لم يتم تأكيد الحذف؛ حدّث القائمة وحاول مجدداً.');
        return;
      }
      if (!data) {
        setNotice('الطلب غير موجود أو سبق حذفه. حدّث القائمة.');
        return;
      }
      if (selectedOrderId === order.id) setSelectedOrderId(null);
      if (selectedProductId && order.product_id === selectedProductId) { /* the refreshed product order list will no longer include this order */ }
      setNotice('تم حذف الطلب نهائياً، وتحديث المخزون حسب حالته السابقة.');
      await loadOrders();
      await loadProducts();
    } catch {
      setNotice('انقطع الاتصال أثناء حذف الطلب. حدّث القائمة للتحقق من الحالة قبل إعادة المحاولة.');
    } finally {
      setUpdatingOrderId(null);
    }
  }

  async function copyProductLink(product: Product) {
    const url = storeUrl + '#/product/' + product.slug;
    try { await navigator.clipboard.writeText(url); setNotice('تم نسخ رابط المنتج. يمكنك نشره مباشرة.'); }
    catch { window.prompt('انسخ رابط صفحة المنتج:', url); }
  }
  async function logout() {
    try {
      const { error } = await supabase!.auth.signOut();
      if (error) {
        setNotice('تعذر إنهاء الجلسة بشكل كامل. أعد المحاولة.');
        return;
      }
      setAuthorized(false);
      setEmail('');
      setProducts([]);
      setOrders([]);
      setCustomerMessages([]);
    } catch {
      setNotice('حدث خطأ أثناء تسجيل الخروج. تحقق من الاتصال ثم حاول مجدداً.');
    }
  }

  if (recoveryMode) return <main className="admin-login"><form className="admin-login-card" onSubmit={e=>{e.preventDefault(); void saveNewPassword();}}><span className="eyebrow">SHOP ELBARAKA · ADMIN</span><h1>تعيين كلمة مرور جديدة</h1><p>أدخل كلمة مرور جديدة لحساب المدير.</p><label>كلمة المرور الجديدة<input type="password" minLength={8} autoComplete="new-password" required value={newPassword} onChange={e=>setNewPassword(e.target.value)}/></label>{notice && <p className="error-message">{notice}</p>}<button className="primary-button full" disabled={recoveryBusy}>{recoveryBusy ? 'جارٍ الحفظ...' : 'حفظ كلمة المرور'}</button></form></main>;
  if (checking) return <main className="state">جارٍ التحقق من صلاحيات المدير...</main>;
  if (!authorized) return <Login onLogin={login} onForgot={requestPasswordReset}/>;

  const normalizeSearch = (value:string) => value.toLocaleLowerCase('ar').normalize('NFKD')
    .replace(/[\u064B-\u065F\u0670]/g,'').replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي')
    .replace(/[ـ]/g,'').replace(/\s+/g,' ').trim();
  const orderTerm = normalizeSearch(orderSearch);
  const visibleOrders = orders.filter(o => {
    const productMatch = productOrderFilter === 'all' || o.product_id === productOrderFilter;
    const sourceMatch = orderSourceFilter === 'all' || (orderSourceFilter === 'supplier' && o.supplier_fulfilled) || (orderSourceFilter === 'seller' && Boolean(o.seller_id) && !o.supplier_fulfilled) || (orderSourceFilter === 'own' && !o.supplier_fulfilled && !o.seller_id);
    const statusMatch = filter === 'all' || o.status === filter;
    const reviewMatch = reviewFilter === 'all' || (reviewFilter === 'review' && o.review_status === 'review') || (reviewFilter === 'unreviewed' && o.review_status === 'review' && !o.reviewed_at);
    const supplierStage = o.supplier_tracking_status ?? (o.supplier_fulfilled ? 'awaiting_copy' : null);
    const supplierMatch = supplierTrackingFilter === 'all' || (o.supplier_fulfilled && supplierStage === supplierTrackingFilter);
    const searchMatch = !orderTerm || [String(o.order_number),o.customer_name,o.customer_phone,o.wilaya,o.delivery_address,o.products?.name_ar ?? '']
      .some(value => normalizeSearch(value).includes(orderTerm));
    return productMatch && sourceMatch && statusMatch && reviewMatch && supplierMatch && searchMatch;
  });
  const orderGroups = visibleOrders.reduce((groups,order)=>{const key=order.product_id||'unknown';if(!groups[key])groups[key]={name:order.products?.name_ar??'منتج محذوف',orders:[] as Order[]};groups[key].orders.push(order);return groups;},{} as Record<string,{name:string;orders:Order[]}>);
  Object.values(orderGroups).forEach(group=>group.orders.sort((a,b)=>Number(b.order_number)-Number(a.order_number)));
  const sortedOrderGroups=Object.entries(orderGroups).sort(([,a],[,b])=>Number(b.orders[0]?.order_number??0)-Number(a.orders[0]?.order_number??0));
  const selectedOrder = orders.find(order=>order.id===selectedOrderId)??null;
  const selectedProduct = products.find(product=>product.id===selectedProductId)??null;
  const selectedProductOrders = selectedProductId ? orders.filter(order=>order.product_id===selectedProductId).sort((a,b)=>b.order_number-a.order_number) : [];
  const messageTerm = normalizeSearch(messageSearch);
  const learningMessages = customerMessages.filter(m=>m.intent==='assistant_handoff');
  const learningGroups = groupSimilarQuestions(learningMessages.map(m=>({
    question:cleanLearningQuestion(m.message),
    item:m
  }))).map(group=>({question:group.question,items:group.items}))
    .sort((x,y)=>y.items.length-x.items.length || new Date(y.items[0].created_at).getTime()-new Date(x.items[0].created_at).getTime());
  const knowledgeTerm = normalizeSearch(knowledgeSearch);
  const visibleKnowledge = assistantKnowledge.filter(k=>!knowledgeTerm || [k.title,k.category,k.answer,...k.question_patterns].some(v=>normalizeSearch(v).includes(knowledgeTerm)));
  const visibleMessages = customerMessages.filter(m => {
    const statusMatch = messageFilter === 'all' || m.status === messageFilter;
    const searchMatch = !messageTerm || [m.customer_name ?? '',m.customer_phone ?? '',m.message]
      .some(value => normalizeSearch(value).includes(messageTerm));
    return statusMatch && searchMatch;
  });
  const productTerm = normalizeSearch(productSearch);
  const visibleProducts = products.filter(p => (productKindFilter === 'all' || (p.product_type ?? 'own') === productKindFilter) && (!productTerm || [p.name_ar,p.name_fr ?? '',p.slug]
    .some(value => normalizeSearch(value).includes(productTerm))));
  const storeAnalytics = buildStoreAnalytics({orders,products,messages:customerMessages,affiliateClickCounts:recentAffiliateClickCounts});
  const nowMs = Date.now();
  const urgentPendingOrders = orders.filter(o=>o.status==='pending'&&nowMs-new Date(o.created_at).getTime()>24*60*60*1000);
  const staleConfirmedOrders = orders.filter(o=>o.status==='confirmed'&&nowMs-new Date(o.updated_at||o.created_at).getTime()>48*60*60*1000);
  const staleShippedOrders = orders.filter(o=>o.status==='shipped'&&nowMs-new Date(o.updated_at||o.created_at).getTime()>7*24*60*60*1000);
  const supplierOrders = orders.filter(o=>o.supplier_fulfilled);
  const supplierAwaitingCopy = supplierOrders.filter(o=>(o.supplier_tracking_status??'awaiting_copy')==='awaiting_copy');
  const supplierCopied = supplierOrders.filter(o=>o.supplier_tracking_status==='copied');
  const supplierSubmitted = supplierOrders.filter(o=>['submitted','supplier_confirmed'].includes(o.supplier_tracking_status??''));
  const supplierIssues = supplierOrders.filter(o=>o.supplier_tracking_status==='issue');

  const riskReviewOrders = orders.filter(o=>o.review_status==='review'&&!o.reviewed_at);
  const expiringSellerProfiles = sellerProfiles.filter(p=>p.status==='active'&&p.subscription_status==='active'&&p.subscription_expires_at&&new Date(p.subscription_expires_at).getTime()>nowMs&&new Date(p.subscription_expires_at).getTime()<=nowMs+7*24*60*60*1000);

  const messageStatusNames:Record<CustomerMessage['status'],string>={new:'جديدة',in_progress:'قيد المعالجة',resolved:'تم الحل'};
  const statusNames: Record<Order['status'], string> = {
    pending: 'قيد الانتظار', confirmed: 'مؤكد', shipped: 'تم الشحن',
    delivered: 'تم التسليم', cancelled: 'ملغى',
  };
  const supplierTrackingNames: Record<NonNullable<Order['supplier_tracking_status']>, string> = {
    awaiting_copy: 'بانتظار النسخ', copied: 'تم نسخ البيانات', submitted: 'تم إرسال الطلب للمورد',
    supplier_confirmed: 'المورد أكد الطلب', supplier_shipped: 'المورد شحن الطلب',
    supplier_delivered: 'المورد سلّم الطلب', issue: 'توجد مشكلة مع المورد',
  };
  return <main className="admin-shell admin-shell-modern" dir="rtl">
    <header className="admin-top"><a href={storeUrl} className="brand"><span className="brand-mark">ب</span><span>إدارة متجر البركة<small>{email}</small></span></a><div className="admin-top-actions"><a className="secondary-button" href={storeUrl}>عرض المتجر</a><button className="secondary-button" onClick={logout}>تسجيل الخروج</button></div></header>
    <div className="admin-layout">
      <aside className="admin-sidebar admin-sidebar-simple" aria-label="التنقل في لوحة الإدارة">
        <div className="admin-sidebar-label">ابدأ من هنا</div>
        <button className={tab==='home'?'active':''} onClick={()=>setTab('home')}><span>⌂</span>الرئيسية</button>
        <button className={tab==='orders'?'active':''} onClick={()=>{setTab('orders');setSelectedProductId(null);}}><span>▤</span>الطلبات ومتابعتها</button>
        <button className={tab==='products'?'active':''} onClick={()=>{setTab('products');setSelectedProductId(null);}}><span>▦</span>منتجات المتجر</button>
        <button className={tab==='sellers'?'active':''} onClick={()=>{setTab('sellers');void loadSellerRequests();}}><span>♙</span>البائعون</button>
        <div className="admin-sidebar-label admin-sidebar-secondary">التواصل والإعدادات</div>
        <button className={tab==='messages'?'active':''} onClick={()=>{setTab('messages');void loadCustomerMessages();}}><span>✉</span>رسائل الزبائن{customerMessages.filter(m=>m.status==='new').length>0&&<b className="sidebar-count">{customerMessages.filter(m=>m.status==='new').length}</b>}</button>
        <button className={tab==='analytics'?'active':''} onClick={()=>setTab('analytics')}><span>▥</span>التقارير والأرقام</button>
        <button className={tab==='knowledge'?'active':''} onClick={()=>{setTab('knowledge');void loadAssistantKnowledge();}}><span>✧</span>إعدادات مساعد المتجر</button>
        <div className="admin-sidebar-footer"><span className="sidebar-status-dot"></span>يمكنك البدء من الرئيسية؛ باقي الأقسام عند الحاجة.</div>
      </aside>
      <div className="admin-wrap">
        <div className="admin-title"><div><span className="eyebrow">{tab==='home'?'نظرة عامة':tab==='products'?'إدارة الكتالوج':tab==='orders'?'متابعة المبيعات':tab==='messages'?'التواصل مع الزبائن':tab==='knowledge'?'تطوير المساعد':tab==='sellers'?'إدارة البائعين والاشتراكات':'أداء المتجر'}</span><h1>{tab==='home'?'الرئيسية':tab==='products'?(selectedProductId?'طلبات المنتج':'المنتجات'):tab==='orders'?'الطلبات':tab==='messages'?'رسائل الزبائن':tab==='knowledge'?'معرفة المساعد':tab==='sellers'?'البائعون والاشتراكات':'التحليلات'}</h1><p>{tab==='home'?'ملخص سريع لحالة المتجر وأهم ما يحتاج إلى متابعة.':tab==='products'?'إدارة المنتجات وتفاصيلها والطلبات المرتبطة بها.':tab==='orders'?'راجع الطلبات وتابع حالتها وتفاصيل الزبائن.':tab==='messages'?'تابع رسائل الزبائن والرد عليها خارجياً.':tab==='knowledge'?'راجع المعرفة التي يستخدمها مساعد المتجر.':tab==='sellers'?'إدارة ملفات البائعين ومراجعة الدفع والهوية وتفعيل الاشتراكات.':'مؤشرات تشغيلية مبنية على بيانات المتجر.'}</p></div></div>
        {notice && <p className="admin-notice">{notice}</p>}
        {tab==='home' ? <section className="admin-home">
           <div className="admin-home-heading"><div><h2>ماذا تريد أن تفعل؟</h2><p>اختر المهمة مباشرة. كل نوع من الطلبات يبقى منفصلاً عن الآخر.</p></div></div>
           <div className="admin-shortcuts">
             <button type="button" onClick={()=>{setTab('orders');setOrderSourceFilter('all');setFilter('all');setReviewFilter('all');setSupplierTrackingFilter('all');}}><span>▤</span><strong>متابعة الطلبات</strong><small>{orders.length} طلب · {orders.filter(o=>o.status==='pending').length} بانتظار التأكيد</small><b>فتح الطلبات ←</b></button>
             <button type="button" onClick={()=>{setTab('products');setSelectedProductId(null);}}><span>▦</span><strong>إدارة المنتجات</strong><small>{products.length} منتج في الكتالوج</small><b>فتح المنتجات ←</b></button>
             <button type="button" onClick={()=>{setTab('sellers');void loadSellerRequests();}}><span>♙</span><strong>إدارة البائعين</strong><small>${sellerRequests.filter(r=>r.status==='pending').length} طلب اشتراك ينتظر المراجعة · ${products.filter(p=>Boolean(p.seller_id)&&!p.is_published).length} منتج بائع ينتظر النشر</small><b>فتح البائعين ←</b></button>
           </div>
           <div className="admin-home-heading"><div><h2>ما يحتاج إلى انتباهك</h2><p>تنبيهات للمراجعة فقط؛ النظام لا يغيّر حالة الطلب تلقائياً.</p></div></div>
           <div className="admin-stats seller-home-stats">
             <button type="button" onClick={()=>{setTab('orders');setOrderSourceFilter('all');setFilter('pending');setReviewFilter('all');}}><span>طلبات معلقة لأكثر من 24 ساعة</span><strong>{urgentPendingOrders.length}</strong><small>فتح الطلبات المعلقة</small></button>
             <button type="button" onClick={()=>{setTab('orders');setOrderSourceFilter('all');setReviewFilter('unreviewed');setFilter('all');}}><span>طلبات تحتاج مراجعة</span><strong>{riskReviewOrders.length}</strong><small>مراجعة قبل التأكيد</small></button>
             <button type="button" onClick={()=>{setTab('orders');setOrderSourceFilter('supplier');setSupplierTrackingFilter('issue');setFilter('all');setReviewFilter('all');}}><span>مشكلات طلبات المورد</span><strong>{supplierIssues.length}</strong><small>متابعة المورد بشكل منفصل</small></button>
             <button type="button" onClick={()=>{setTab('orders');setOrderSourceFilter('all');setFilter('confirmed');setReviewFilter('all');}}><span>طلبات مؤكدة متأخرة أكثر من 48 ساعة</span><strong>{staleConfirmedOrders.length}</strong><small>تحقق من تنفيذها</small></button>
             <button type="button" onClick={()=>{setTab('orders');setOrderSourceFilter('all');setFilter('shipped');setReviewFilter('all');}}><span>طلبات مشحونة متأخرة أكثر من 7 أيام</span><strong>{staleShippedOrders.length}</strong><small>تحقق من وصولها</small></button>
             <button type="button" onClick={()=>{setTab('orders');setOrderSourceFilter('supplier');setSupplierTrackingFilter('awaiting_copy');setFilter('all');setReviewFilter('all');}}><span>المورد: بانتظار النسخ</span><strong>{supplierAwaitingCopy.length}</strong><small>بدء معالجة الطلب</small></button>
             <button type="button" onClick={()=>{setTab('orders');setOrderSourceFilter('supplier');setSupplierTrackingFilter('copied');setFilter('all');setReviewFilter('all');}}><span>المورد: تم نسخ البيانات</span><strong>{supplierCopied.length}</strong><small>إرسالها للمورد</small></button>
             <button type="button" onClick={()=>{setTab('orders');setOrderSourceFilter('supplier');setSupplierTrackingFilter('submitted');setFilter('all');setReviewFilter('all');}}><span>المورد: بانتظار تأكيده</span><strong>{supplierSubmitted.length}</strong><small>متابعة تأكيد المورد</small></button>
             <button type="button" onClick={()=>{setTab('sellers');void loadSellerRequests();}}><span>اشتراكات تنتهي خلال 7 أيام</span><strong>{expiringSellerProfiles.length}</strong><small>فتح إدارة البائعين</small></button>
           </div>
           <p className="panel-subtitle">معلومة: طلبات المورد لا تخصم من مخزون منتجات البركة الخاصة، وطلبات البائعين لها متابعة مستقلة.</p>
         </section> : tab==='products' ? <section className="admin-panel">
        <div className="admin-list-heading"><div><h2 className="subheading">إدارة المنتجات</h2><p className="panel-subtitle">أضف المنتجات وعدّل بياناتها وروابط صفحاتها.</p></div><button type="button" className="primary-button" disabled={busy} onClick={()=>{resetDraft();setProductWizardOpen(true);setProductStep(0);}}>＋ إضافة منتج جديد</button></div>
        {productWizardOpen&&<section className="product-wizard" aria-label="معالج إضافة المنتج">
          <div className="wizard-heading"><div><span className="eyebrow">{editing?'تعديل منتج':'منتج جديد'}</span><h2>{['اختر نوع المنتج','المعلومات الأساسية','وصف المنتج',draft.product_type==='affiliate'?'رابط الإحالة والسعر':'السعر والمخزون','صور المنتج','المراجعة والنشر'][productStep]}</h2></div><button type="button" className="secondary-button" disabled={busy} onClick={resetDraft}>إغلاق</button></div>
          <div className="wizard-progress">{['النوع','الأساسيات','الوصف',draft.product_type==='affiliate'?'الإحالة':'السعر','الصور','النشر'].map((label,i)=><button type="button" key={label} disabled={busy||Boolean(editing&&i===0)} className={i===productStep?'active':i<productStep?'done':''} onClick={()=>!editing&&i<productStep&&setProductStep(i)}><span>{i+1}</span>{label}</button>)}</div>
          <form className="admin-product-form wizard-form" onSubmit={advanceProductWizard}>
            {productStep===0&&<div className="product-kind-choices wide">
              <button type="button" disabled={busy} className={productTypeChosen&&draft.product_type==='own'?'chosen':''} onClick={()=>{setDraft({...draft,product_type:'own'});setProductTypeChosen(true);}}><span className="kind-icon">◆</span><strong>منتج خاص بي</strong><small>أملكه وأبيعه مباشرة من متجر البركة، مع مخزون وطلبات وتوصيل.</small><b>بيع مباشر ←</b></button>
              <button type="button" disabled={busy} className={productTypeChosen&&draft.product_type==='affiliate'?'chosen':''} onClick={()=>{setDraft({...draft,product_type:'affiliate'});setProductTypeChosen(true);}}><span className="kind-icon">↗</span><strong>منتج Affiliate</strong><small>أعرضه في متجري، وعند الشراء ينتقل الزبون إلى رابط الإحالة الخارجي.</small><b>تسويق بالعمولة ←</b></button>
            </div>}
            {productStep===1&&<><label>اسم المنتج بالعربية<input disabled={busy} required maxLength={180} value={draft.name_ar} onChange={e=>setDraft({...draft,name_ar:e.target.value})} placeholder="مثال: سماعات بلوتوث"/></label><label>اسم المنتج بالفرنسية (اختياري)<input disabled={busy} value={draft.name_fr} onChange={e=>setDraft({...draft,name_fr:e.target.value})} placeholder="Nom du produit"/></label><label>صنف المنتج<select disabled={busy} value={draft.category_id} onChange={e=>setDraft({...draft,category_id:e.target.value})}><option value="">تصنيف تلقائي</option>{categories.filter(c=>c.is_active).map(c=><option key={c.id} value={c.id}>{c.name_ar}</option>)}</select><small>إذا تركته تلقائياً سيختار النظام الصنف حسب الاسم والوصف.</small></label><div className="wizard-hint wide">اختر اسماً واضحاً يسهل على الزبائن العثور على المنتج.</div></>}
            {productStep===2&&<><label className="wide">وصف المنتج بالعربية<textarea disabled={busy} rows={5} maxLength={5000} value={draft.description_ar} onChange={e=>setDraft({...draft,description_ar:e.target.value})} placeholder="اكتب أهم المميزات والمواصفات..."/></label><label className="wide">الوصف بالفرنسية (اختياري)<textarea disabled={busy} rows={3} maxLength={5000} value={draft.description_fr} onChange={e=>setDraft({...draft,description_fr:e.target.value})}/></label></>}
            {productStep===3&&(draft.product_type==='own'?<><label className="check-label wide"><input disabled={busy} type="checkbox" checked={draft.supplier_fulfilled} onChange={e=>setDraft({...draft,supplier_fulfilled:e.target.checked,stock_quantity:'0',is_published:e.target.checked?false:draft.is_published})}/>هذا المنتج ينفذه المورد — لا يُخصم من مخزون البركة، وتُحسب تكلفة التوصيل حسب الولاية.</label>{draft.supplier_fulfilled?<><label>رمز المنتج لدى المورد<input disabled={busy} value={draft.supplier_product_code} onChange={e=>setDraft({...draft,supplier_product_code:e.target.value})} placeholder="مثال: 3875"/></label><label>سعر المورد بالدينار<input disabled={busy} required type="number" min="1" step="1" value={draft.supplier_cost_dzd} onChange={e=>{const v=e.target.value;setDraft({...draft,supplier_cost_dzd:v,price_dzd:String((Number(v)||0)+(Number(draft.supplier_margin_dzd)||0))});}}/></label><label>ربح متجر البركة بالدينار<input disabled={busy} required type="number" min="0" step="1" value={draft.supplier_margin_dzd} onChange={e=>{const v=e.target.value;setDraft({...draft,supplier_margin_dzd:v,price_dzd:String((Number(draft.supplier_cost_dzd)||0)+(Number(v)||0))});}}/></label><label>سعر المنتج قبل التوصيل<input disabled readOnly type="number" value={draft.price_dzd}/><small>سعر المورد + ربح متجر البركة. يضاف التوصيل تلقائياً عند اختيار الولاية.</small></label></>:<><label>تكلفة شراء الوحدة على متجر البركة (اختياري)<input disabled={busy} type="number" min="0" step="1" value={draft.purchase_cost_dzd} onChange={e=>setDraft({...draft,purchase_cost_dzd:e.target.value})} placeholder="أدخل تكلفة الشراء بالدينار"/><small>للحسابات الداخلية فقط، لا تظهر للزبون. تُحفظ نسخة منها عند تأكيد الطلب.</small></label><label>السعر النهائي بالدينار الجزائري<input disabled={busy} required type="number" min="0" step="1" value={draft.price_dzd} onChange={e=>setDraft({...draft,price_dzd:e.target.value})}/><small>السعر الذي يدفعه الزبون، شامل التوصيل.</small></label><label>السعر السابق قبل التخفيض<input disabled={busy} type="number" min="0" step="1" value={draft.compare_at_price_dzd} onChange={e=>setDraft({...draft,compare_at_price_dzd:e.target.value})}/></label><label>الكمية المتوفرة<input disabled={busy} required type="number" min="0" step="1" value={draft.stock_quantity} onChange={e=>setDraft({...draft,stock_quantity:e.target.value})}/></label></>}</>:<><label className="wide">رابط Affiliate الكامل<input disabled={busy} required type="url" dir="ltr" inputMode="url" placeholder="https://..." value={draft.affiliate_url} onChange={e=>setDraft({...draft,affiliate_url:e.target.value})}/><small>ضع رابطك الخاص الذي يحتوي على معرّف الإحالة من المنصة.</small></label><label>المنصة أو الشريك<input disabled={busy} value={draft.affiliate_network} onChange={e=>setDraft({...draft,affiliate_network:e.target.value})} placeholder="AliExpress / Amazon ..."/></label><label>نسبة العمولة المتوقعة %<input disabled={busy} type="number" min="0" max="100" step="0.01" value={draft.affiliate_commission_percent} onChange={e=>setDraft({...draft,affiliate_commission_percent:e.target.value})} placeholder="اختياري"/></label><label>السعر التقريبي للعرض بالدينار<input disabled={busy} type="number" min="0" step="1" value={draft.price_dzd} onChange={e=>setDraft({...draft,price_dzd:e.target.value})}/><small>اختياري للعرض فقط؛ الشراء يتم عند الشريك الخارجي.</small></label></>)}
            {productStep===4&&<><div className="wizard-upload wide"><strong>صور المنتج</strong><p>ارفع صوراً واضحة. الصورة الأولى ستكون الصورة الرئيسية.</p><label className="upload-picker">＋ اختيار الصور<input type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple disabled={busy} onChange={uploadImages}/></label><small>حتى 5 ميغابايت للصورة الواحدة.</small></div>{draft.image_urls.length?<div className="wizard-image-grid wide">{draft.image_urls.map((url,i)=><div className="wizard-image" key={url}><img src={url} alt={'صورة المنتج '+(i+1)}/><span>{i===0?'الصورة الرئيسية':'صورة '+(i+1)}</span><div><button type="button" disabled={busy||i===0} onClick={()=>setDraft(d=>{const urls=[...d.image_urls];[urls[i-1],urls[i]]=[urls[i],urls[i-1]];return {...d,image_urls:urls};})}>← تقديم</button><button type="button" disabled={busy||i===draft.image_urls.length-1} onClick={()=>setDraft(d=>{const urls=[...d.image_urls];[urls[i+1],urls[i]]=[urls[i],urls[i+1]];return {...d,image_urls:urls};})}>تأخير →</button><button type="button" className="danger-text" disabled={busy} onClick={()=>setDraft(d=>({...d,image_urls:d.image_urls.filter((_,n)=>n!==i)}))}>حذف</button></div></div>)}</div>:<div className="wizard-empty wide">لم تضف صوراً بعد. يمكنك المتابعة دون صور وإضافتها لاحقاً.</div>}</>}
            {productStep===5&&<><div className="wizard-review wide"><h3>{draft.name_ar||'اسم المنتج'}</h3><p>{draft.description_ar||'لا يوجد وصف مضاف.'}</p><div><span>نوع المنتج</span><strong>{draft.product_type==='affiliate'?'Affiliate':'منتج خاص بالمتجر'}</strong></div><div><span>السعر المعروض</span><strong>{draft.price_dzd?formatPrice(Number(draft.price_dzd)):'غير محدد'} {draft.product_type==='own'?(draft.supplier_fulfilled?'قبل التوصيل':'شامل التوصيل'):''}</strong></div>{draft.product_type==='affiliate'&&<><div><span>المنصة</span><strong>{draft.affiliate_network||'غير محددة'}</strong></div><div><span>العمولة</span><strong>{draft.affiliate_commission_percent?draft.affiliate_commission_percent+'%':'غير محددة'}</strong></div><div><span>رابط الشراء</span><strong dir="ltr">{draft.affiliate_url}</strong></div></>}{draft.product_type==='own'&&(draft.supplier_fulfilled?<><div><span>سعر المورد</span><strong>{draft.supplier_cost_dzd?formatPrice(Number(draft.supplier_cost_dzd)):'غير محدد'}</strong></div><div><span>ربحنا</span><strong>{draft.supplier_margin_dzd?formatPrice(Number(draft.supplier_margin_dzd)):'0 دج'}</strong></div><div><span>رمز المورد</span><strong>{draft.supplier_product_code||'غير محدد'}</strong></div></>:<><div><span>المخزون</span><strong>{draft.stock_quantity||'0'}</strong></div><div><span>تكلفة الشراء</span><strong>{draft.purchase_cost_dzd.trim()?formatPrice(Number(draft.purchase_cost_dzd)):'غير مسجلة'}</strong></div></>)}<div><span>الصور</span><strong>{draft.image_urls.length} صورة</strong></div></div><label className="check-label wide"><input disabled={busy} type="checkbox" checked={draft.is_published} onChange={e=>setDraft({...draft,is_published:e.target.checked})}/>{draft.is_published?'نشر المنتج فور الحفظ':'حفظ كمسودة دون إظهاره للزبائن'}</label><div className="wizard-hint wide">سيحصل المنتج على صفحة مستقلة ورابط قابل للنسخ والنشر.</div></>}
            {notice&&<p className="admin-notice wide">{notice}</p>}
            <div className="wizard-actions wide">{productStep>0&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>{setNotice('');setProductStep(s=>s-1);}}>السابق</button>}<button className="primary-button" disabled={busy}>{productStep===5?(busy?'جارٍ الحفظ...':editing?'حفظ التعديلات':'نشر المنتج'):'متابعة ←'}</button></div>
          </form>
        </section>}
        <div className="product-type-tabs"><button type="button" className={productKindFilter==='all'?'active':''} onClick={()=>setProductKindFilter('all')}>الكل</button><button type="button" className={productKindFilter==='own'?'active':''} onClick={()=>setProductKindFilter('own')}>منتجاتي</button><button type="button" className={productKindFilter==='affiliate'?'active':''} onClick={()=>setProductKindFilter('affiliate')}>Affiliate</button></div><div className="admin-list-heading"><h2 className="subheading">قائمة المنتجات <span className="admin-result-count">{visibleProducts.length} / {products.length}</span></h2><input className="admin-search" type="search" value={productSearch} onChange={e=>setProductSearch(e.target.value)} placeholder="ابحث باسم المنتج أو رابطه..." aria-label="البحث في المنتجات"/><button type="button" className="secondary-button admin-refresh" onClick={()=>void loadProducts()}>تحديث القائمة</button></div>
        {selectedProductId && <section className="product-orders-view">
          <div className="wizard-heading"><div><span className="eyebrow">إدارة طلبات المنتج</span><h2>{selectedProduct?.name_ar ?? 'منتج محذوف'}</h2><p className="panel-subtitle">{selectedProductOrders.length} طلب مرتبط بهذا المنتج</p></div><button type="button" className="secondary-button" onClick={()=>setSelectedProductId(null)}>العودة إلى المنتجات</button></div>
          <div className="product-orders-toolbar"><input className="admin-search" type="search" value={orderSearch} onChange={e=>setOrderSearch(e.target.value)} placeholder="ابحث برقم الطلب أو اسم الزبون أو الهاتف..." aria-label="البحث في طلبات المنتج"/><select value={filter} onChange={e=>setFilter(e.target.value)} aria-label="تصفية حالة طلبات المنتج"><option value="all">كل الحالات</option><option value="pending">قيد الانتظار</option><option value="confirmed">مؤكد</option><option value="shipped">تم الشحن</option><option value="delivered">تم التسليم</option><option value="cancelled">ملغى</option></select><button type="button" className="secondary-button" onClick={()=>void loadOrders()}>تحديث الطلبات</button></div>
          <div className="product-order-cards">{selectedProductOrders.filter(o=>{const term=normalizeSearch(orderSearch);return (filter==='all'||o.status===filter)&&(!term||[String(o.order_number),o.customer_name,o.customer_phone,o.wilaya,o.delivery_address].some(v=>normalizeSearch(v).includes(term)));}).map(o=><article className="product-order-card" key={o.id}>
            <button type="button" className="product-order-open" onClick={()=>setSelectedOrderId(o.id)}><span className="product-order-number">#{o.order_number}</span><strong>{o.customer_name}</strong><span>{new Date(o.created_at).toLocaleString('ar-DZ')}</span><b className={`order-status status-${o.status}`}>{statusNames[o.status]}</b><small>عرض التفاصيل ←</small></button>
            <div className="product-order-actions"><span>{o.quantity} قطعة · {formatPrice(o.total_price_dzd??o.unit_price_dzd*o.quantity)}</span><button type="button" className="delete-product-button" disabled={updatingOrderId!==null} onClick={()=>void deleteOrder(o)}>حذف الطلب</button></div>
          </article>)}
          {!selectedProductOrders.length&&<p className="state">لا توجد طلبات مسجلة لهذا المنتج حتى الآن.</p>}
          {selectedProductOrders.length>0&&!selectedProductOrders.some(o=>(filter==='all'||o.status===filter)&&(!normalizeSearch(orderSearch)||[String(o.order_number),o.customer_name,o.customer_phone,o.wilaya,o.delivery_address].some(v=>normalizeSearch(v).includes(normalizeSearch(orderSearch)))))&&<p className="state">لا توجد طلبات تطابق البحث أو الحالة المحددة.</p>}
          </div>
        </section>}
        {!selectedProductId && <div className="admin-product-grid">{visibleProducts.map(p=><article className="admin-product-card" key={p.id}>
          <button type="button" className="admin-product-card-open" aria-label={`عرض طلبات المنتج ${p.name_ar}`} onClick={()=>setSelectedProductId(p.id)}>
            <span className="admin-product-card-media">{p.image_urls?.[0]?<img src={p.image_urls[0]} alt="" loading="lazy"/>:<span>ب</span>}</span>
            <span className="admin-product-card-main">
              <span className="admin-product-card-title"><span><strong>{p.name_ar}</strong><small>{p.slug}</small></span><span className={'kind-pill '+((p.product_type??'own')==='affiliate'?'affiliate':'own')}>{p.product_type==='affiliate'?'Affiliate':p.supplier_fulfilled?'منتج مورد':'منتجي'}</span>{p.seller_id&&<span className={'kind-pill '+(p.is_published?'own':'affiliate')}>{p.is_published?'منتج بائع · منشور':'منتج بائع · يحتاج مراجعة'}</span>}</span>
              <span className="admin-product-card-meta"><span><small>{p.supplier_fulfilled?'السعر قبل التوصيل':'السعر'}</small><strong>{p.price_dzd?formatPrice(p.price_dzd):'—'}</strong></span>{p.supplier_fulfilled&&<span><small>ربحنا</small><strong>{formatPrice(p.supplier_margin_dzd||0)}</strong></span>}<span><small>{p.product_type==='affiliate'?'نقرات الإحالة':'المخزون'}</small><strong>{p.product_type==='affiliate'?(affiliateClickCounts[p.id]??0):p.stock_quantity}</strong></span><span><small>الصنف</small><strong>{categories.find(c=>c.id===p.category_id)?.name_ar??'غير مصنف'}</strong></span><span><small>الحالة</small><strong className={p.is_published?'published-label':'draft-label'}>{p.auto_hidden_for_stock?'مخفي آلياً':p.is_published?'منشور':'مخفي يدوياً'}</strong></span></span>
              <span className="product-card-hint">عرض جميع الطلبات المرتبطة بهذا المنتج ←</span>
            </span>
          </button>
          <div className="admin-product-card-actions"><button type="button" className="copy-product-button" disabled={!p.is_published} title={!p.is_published?'انشر المنتج أولاً ليصبح الرابط متاحاً للزبائن':''} onClick={()=>void copyProductLink(p)}>{p.is_published?'⧉ نسخ رابط المنتج':'مسودة — انشر أولاً'}</button>{p.seller_id&&!p.is_published&&<button type="button" className="primary-button" disabled={sellerBusy} onClick={()=>void approveSellerProduct(p)}>موافقة ونشر</button>}<button type="button" className="edit-product-button" disabled={busy} onClick={()=>startEdit(p)}>تعديل</button><button type="button" className="delete-product-button" disabled={busy} onClick={()=>void deleteProduct(p)}>حذف نهائي</button></div>
        </article>)}{!visibleProducts.length&&<p className="state">{products.length?'لا توجد منتجات تطابق البحث.':'لا توجد منتجات بعد.'}</p>}</div>}
        <section className="inventory-settings"><h3>إعدادات المخزون والأصناف</h3><div className="inventory-setting-row"><label>مدة السماح بعد نفاد المخزون (بالساعات)<input type="number" min="1" max="720" value={stockGraceHours} onChange={e=>setStockGraceHours(Number(e.target.value))}/></label><button type="button" className="secondary-button" disabled={savingStockSettings} onClick={()=>void saveStockGrace()}>{savingStockSettings?'جارٍ الحفظ...':'حفظ المدة'}</button></div><p className="panel-subtitle">بعد انتهاء المدة يخفي النظام المنتج تلقائياً. عند إعادة توفير المخزون يعود المنتج للظهور إذا كان منشوراً قبل نفاده.</p><div className="inventory-setting-row"><label>إضافة صنف جديد<input value={categoryName} onChange={e=>setCategoryName(e.target.value)} maxLength={80} placeholder="اسم الصنف"/></label><button type="button" className="secondary-button" onClick={()=>void addCategory()}>إضافة الصنف</button></div><div className="category-admin-list">{categories.map(c=><div key={c.id}><strong>{c.name_ar}</strong><button type="button" className="secondary-button" onClick={()=>void toggleCategory(c)}>{c.is_active?'إيقاف':'تفعيل'}</button></div>)}</div></section>
      </section> : tab==='orders' ? <section className="admin-panel">
         <div className="product-type-tabs order-source-tabs" aria-label="نوع الطلبات">
           <button type="button" className={orderSourceFilter==='all'?'active':''} onClick={()=>{setOrderSourceFilter('all');setSupplierTrackingFilter('all');}}>كل الطلبات ({orders.length})</button>
           <button type="button" className={orderSourceFilter==='own'?'active':''} onClick={()=>{setOrderSourceFilter('own');setSupplierTrackingFilter('all');}}>منتجات البركة ({orders.filter(o=>!o.supplier_fulfilled&&!o.seller_id).length})</button>
           <button type="button" className={orderSourceFilter==='supplier'?'active':''} onClick={()=>{setOrderSourceFilter('supplier');setSupplierTrackingFilter('all');}}>منتجات المورد ({supplierOrders.length})</button>
           <button type="button" className={orderSourceFilter==='seller'?'active':''} onClick={()=>{setOrderSourceFilter('seller');setSupplierTrackingFilter('all');}}>منتجات البائعين ({orders.filter(o=>Boolean(o.seller_id)&&!o.supplier_fulfilled).length})</button>
         </div>
         {orderSourceFilter==='supplier'&&<p className="panel-subtitle">هذه الطلبات تخص منتجات المورد؛ متابعتها منفصلة ولا تخصم من مخزون منتجات البركة الخاصة.</p>}
         {orderSourceFilter==='seller'&&<p className="panel-subtitle">هذه الطلبات تخص منتجات البائعين، وتبقى منفصلة عن منتجات البركة ومنتجات المورد.</p>}
        <div className="orders-heading"><div><h2>طلبات الزبائن <span className="admin-result-count">{visibleOrders.length} / {orders.length}</span></h2><input className="admin-search" type="search" value={orderSearch} onChange={e=>setOrderSearch(e.target.value)} placeholder="ابحث برقم الطلب أو الاسم أو الهاتف..." aria-label="البحث في الطلبات"/></div><div className="admin-list-actions"><button type="button" className="secondary-button admin-refresh" onClick={()=>void loadOrders()}>تحديث</button><select aria-label="فلترة حالة الطلب" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">كل الحالات</option><option value="pending">قيد الانتظار</option><option value="confirmed">مؤكد</option><option value="shipped">تم الشحن</option><option value="delivered">تم التسليم</option><option value="cancelled">ملغى</option></select></div></div>
        <div className="order-product-filter"><label>مراجعة المخاطر<select value={reviewFilter} onChange={e=>setReviewFilter(e.target.value as typeof reviewFilter)}><option value="all">كل الطلبات</option><option value="review">الطلبات المصنفة للمراجعة</option><option value="unreviewed">تنتظر مراجعة المدير</option></select></label><label>متابعة المورد<select value={supplierTrackingFilter} onChange={e=>setSupplierTrackingFilter(e.target.value)}><option value="all">كل الطلبات</option><option value="awaiting_copy">بانتظار النسخ</option><option value="copied">تم النسخ ولم يُرسل</option><option value="submitted">تم الإرسال / ينتظر التأكيد</option><option value="supplier_confirmed">أكد المورد</option><option value="supplier_shipped">شحن المورد</option><option value="supplier_delivered">سلّم المورد</option><option value="issue">توجد مشكلة</option></select></label><label>عرض طلبات المنتج<select value={productOrderFilter} onChange={e=>setProductOrderFilter(e.target.value)}><option value="all">كل المنتجات</option>{products.map(p=><option value={p.id} key={p.id}>{p.name_ar}</option>)}</select></label></div>
        <div className="order-product-groups">{sortedOrderGroups.map(([productId,group])=><section className="order-product-group" key={productId}><header><h3>{group.name}</h3><span>{group.orders.length} طلب</span></header><div className="order-summary-list">{group.orders.map(o=><button type="button" className="order-summary" key={o.id} onClick={()=>setSelectedOrderId(o.id)}><strong>#{o.order_number}</strong><span>{o.customer_name}</span><small>{new Date(o.created_at).toLocaleDateString('ar-DZ')}</small><b className={`order-status status-${o.status}`}>{statusNames[o.status]}</b>{o.review_status==='review'&&<small className={o.reviewed_at?'review-complete':'review-pending'}>{o.reviewed_at?'تمت مراجعة المخاطر':'تحتاج مراجعة'}</small>}<span className="summary-open">التفاصيل ←</span></button>)}</div></section>)}{!visibleOrders.length&&<p className="state">لا توجد طلبات تطابق البحث أو الفلتر.</p>}</div>
        {selectedOrder&&<div className="order-detail-backdrop" role="presentation" onClick={e=>{if(e.target===e.currentTarget)setSelectedOrderId(null);}}><section className="order-detail-dialog" role="dialog" aria-modal="true" aria-label={'تفاصيل الطلب '+selectedOrder.order_number}><div className="wizard-heading"><div><span className="eyebrow">تفاصيل الطلب</span><h2>طلب رقم #{selectedOrder.order_number}</h2></div><button type="button" className="secondary-button" onClick={()=>setSelectedOrderId(null)}>إغلاق</button></div><p className="order-detail-product">{selectedOrder.products?.name_ar??'منتج محذوف'} · {new Date(selectedOrder.created_at).toLocaleString('ar-DZ')}</p><div className="order-data"><span>الزبون: <b>{selectedOrder.customer_name}</b></span><span>الهاتف: <a href={`tel:${selectedOrder.customer_phone}`}>{selectedOrder.customer_phone}</a></span><span>الولاية: {selectedOrder.wilaya}</span><span>البلدية: {selectedOrder.commune||'غير مسجلة في الطلبات القديمة'}</span><span className="wide">العنوان: {selectedOrder.delivery_address}</span><span>الكمية: <b>{selectedOrder.quantity}</b></span><span>نوع الطلب: <b>{selectedOrder.supplier_fulfilled?'تنفيذ عبر المورد':'من مخزون المتجر'}</b></span><span>حالة المخزون: <b>{selectedOrder.supplier_fulfilled?'لا يحتاج حجز مخزون البركة':selectedOrder.inventory_reserved?'محجوز':'غير محجوز — ينتظر التأكيد'}</b></span><span>سعر الوحدة: {formatPrice(selectedOrder.unit_price_dzd)}</span>{!selectedOrder.supplier_fulfilled&&!selectedOrder.seller_id&&<span>تكلفة شراء الوحدة المسجلة وقت التأكيد: <b>{selectedOrder.own_purchase_cost_dzd==null?'غير مسجلة':formatPrice(selectedOrder.own_purchase_cost_dzd)}</b></span>}{selectedOrder.supplier_fulfilled&&<><span>رمز المنتج لدى المورد: <b>{selectedOrder.supplier_product_code||'غير مسجل'}</b></span><span>تكلفة المورد للوحدة: {formatPrice(selectedOrder.supplier_cost_dzd||0)}</span><span>ربح البركة للوحدة: {formatPrice(selectedOrder.supplier_margin_dzd||0)}</span></>}<span>طريقة التوصيل: {selectedOrder.delivery_method==='office'?'مكتب التوصيل':'إلى المنزل'}</span>{selectedOrder.delivery_method==='office'&&<span className="wide">عنوان مكتب المورد: <b>{selectedOrder.delivery_office_address||'غير محفوظ في هذا الطلب'}</b></span>}<span>تكلفة التوصيل: {formatPrice(selectedOrder.delivery_fee_dzd||0)}</span><span className="wide order-total">المبلغ النهائي شامل التوصيل: <b>{formatPrice(selectedOrder.total_price_dzd??selectedOrder.unit_price_dzd*selectedOrder.quantity)}</b></span>{selectedOrder.customer_note&&<span className="wide order-customer-note">ملاحظة الزبون: {selectedOrder.customer_note}</span>}</div>{selectedOrder.review_status==='review'&&<section className="order-risk-panel"><div className="order-risk-heading"><strong>مراجعة مخاطر الطلب</strong><span className="risk-score">درجة الخطورة: {selectedOrder.risk_score}/100</span></div><p>{selectedOrder.reviewed_at?'تمت مراجعة هذا الطلب.':'هذا الطلب مصنف للمراجعة اليدوية قبل اتخاذ قرار التأكيد.'}</p>{selectedOrder.risk_reasons.length>0&&<ul>{selectedOrder.risk_reasons.map(reason=><li key={reason}>{({same_phone_same_product_within_15m:'طلب متكرر لنفس المنتج من رقم الهاتف خلال 15 دقيقة',more_than_3_orders_from_phone_within_15m:'عدد طلبات مرتفع من رقم الهاتف خلال 15 دقيقة',multiple_phones_same_delivery_address_within_15m:'أرقام هواتف متعددة تستخدم عنوان التوصيل نفسه',placeholder_or_repeated_customer_name:'اسم غير واضح أو متكرر',placeholder_or_repeated_delivery_address:'عنوان غير واضح أو متكرر',repeated_digit_phone_number:'رقم هاتف يحتوي على أرقام متكررة'} as Record<string,string>)[reason]??reason}</li>)}</ul>}{selectedOrder.reviewed_at&&<small>وقت المراجعة: {new Date(selectedOrder.reviewed_at).toLocaleString('ar-DZ')} · تمت بواسطة حساب الإدارة.</small>}{!selectedOrder.reviewed_at&&<button type="button" className="secondary-button" disabled={updatingOrderId!==null} onClick={()=>void markOrderReviewed(selectedOrder)}>تمت مراجعة الطلب</button>}</section>}{selectedOrder.supplier_fulfilled&&<section className="supplier-tracking-panel"><div className="supplier-tracking-heading"><strong>متابعة تنفيذ المورد</strong><span className={`supplier-tracking-state supplier-tracking-${selectedOrder.supplier_tracking_status??'awaiting_copy'}`}>{supplierTrackingNames[selectedOrder.supplier_tracking_status??'awaiting_copy']}</span></div><p>هذه الحالة تخص إرسال الطلب إلى المورد ومتابعته فقط، ولا تغيّر حالة طلب الزبون أو المخزون.</p><label>تحديث مرحلة المورد<select aria-label="تحديث مرحلة تنفيذ المورد" disabled={updatingOrderId!==null} value={selectedOrder.supplier_tracking_status??'awaiting_copy'} onChange={e=>void updateSupplierTracking(selectedOrder,e.target.value as NonNullable<Order['supplier_tracking_status']>)}>{Object.entries(supplierTrackingNames).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>{selectedOrder.supplier_tracking_note&&<small>آخر ملاحظة: {selectedOrder.supplier_tracking_note}</small>}{selectedOrder.supplier_tracking_updated_at&&<small>آخر تحديث: {new Date(selectedOrder.supplier_tracking_updated_at).toLocaleString('ar-DZ')}</small>}</section>}<div className="order-contact-actions">{selectedOrder.supplier_fulfilled&&<button type="button" onClick={()=>void copySupplierOrder(selectedOrder)}>نسخ الطلب لإرساله للمورد</button>}<a href={`tel:${selectedOrder.customer_phone}`}>اتصال بالزبون</a><a href={'https://wa.me/'+selectedOrder.customer_phone.replace(/\D/g,'').replace(/^0/,'213')+'?text='+encodeURIComponent('السلام عليكم '+selectedOrder.customer_name+'، طلبك رقم #'+selectedOrder.order_number+' من متجر البركة. المنتج: '+(selectedOrder.products?.name_ar??'المنتج')+'. الكمية: '+selectedOrder.quantity+'. المبلغ النهائي شامل التوصيل: '+formatPrice(selectedOrder.total_price_dzd??selectedOrder.unit_price_dzd*selectedOrder.quantity)+'. '+(selectedOrder.status==='pending'?'يرجى تأكيد الطلب من فضلك.':'إذا كان لديك أي استفسار نحن في خدمتك.'))} target="_blank" rel="noreferrer">واتساب برسالة جاهزة</a><button type="button" onClick={()=>void navigator.clipboard?.writeText(selectedOrder.delivery_address)}>نسخ العنوان</button></div><div className="order-card-foot"><strong className={`order-status status-${selectedOrder.status}`}>{statusNames[selectedOrder.status]}</strong><select aria-label="تغيير حالة الطلب" value={selectedOrder.status} disabled={updatingOrderId!==null} onChange={e=>void updateStatus(selectedOrder,e.target.value as Order['status'])}><option value="pending" disabled={!canTransitionOrderStatus(selectedOrder.status,'pending')}>قيد الانتظار</option><option value="confirmed" disabled={!canTransitionOrderStatus(selectedOrder.status,'confirmed')}>تأكيد الطلب</option><option value="shipped" disabled={!canTransitionOrderStatus(selectedOrder.status,'shipped')}>تم الشحن</option><option value="delivered" disabled={!canTransitionOrderStatus(selectedOrder.status,'delivered')}>تم التسليم</option><option value="cancelled" disabled={!canTransitionOrderStatus(selectedOrder.status,'cancelled')}>إلغاء الطلب</option></select><button type="button" className="delete-product-button" disabled={updatingOrderId!==null} onClick={()=>void deleteOrder(selectedOrder)}>حذف الطلب نهائياً</button>{updatingOrderId===selectedOrder.id&&<small className="order-saving">جارٍ التحديث...</small>}</div></section></div>}
      </section> : tab==='messages' ? <section className="admin-panel">
        <div className="orders-heading"><div><h2>رسائل الزبائن <span className="admin-result-count">{visibleMessages.length} / {customerMessages.length}</span></h2><p className="panel-subtitle">الرسائل التي تحتاج إلى متابعة بشرية.</p><input className="admin-search" type="search" value={messageSearch} onChange={e=>setMessageSearch(e.target.value)} placeholder="ابحث في نص الرسالة أو اسم الزبون أو هاتفه..." aria-label="البحث في الرسائل"/></div><div className="admin-list-actions"><button type="button" className="secondary-button admin-refresh" onClick={()=>void loadCustomerMessages()}>تحديث</button><select value={messageFilter} onChange={e=>setMessageFilter(e.target.value)}><option value="all">كل الرسائل</option><option value="new">جديدة</option><option value="in_progress">قيد المعالجة</option><option value="resolved">تم الحل</option></select></div></div>
        <div className="message-inbox">{visibleMessages.map(m=><article className="customer-message-card" key={m.id}>
          <div className="order-card-head"><strong>{m.customer_name?.trim()||'زبون بدون اسم'}</strong><span>{new Date(m.created_at).toLocaleString('ar-DZ')}</span></div>
          <p className="customer-message-body">{m.message}</p>
          <div className="customer-message-meta"><span>الهاتف: {m.customer_phone ? <a href={`tel:${m.customer_phone}`}>{m.customer_phone}</a> : 'لم يترك رقم هاتف'}</span><span>المصدر: مساعد المتجر</span></div>
          <div className="order-card-foot"><strong>{messageStatusNames[m.status]}</strong><select aria-label="تغيير حالة الرسالة" disabled={messageUpdatingId!==null} value={m.status} onChange={e=>void updateCustomerMessage(m.id,e.target.value as CustomerMessage['status'])}><option value="new">جديدة</option><option value="in_progress">قيد المعالجة</option><option value="resolved">تم الحل</option></select></div>
        </article>)}{!visibleMessages.length&&<p className="state">لا توجد رسائل في هذا التصنيف.</p>}</div>
      </section> : tab==='sellers' ? <section className="admin-panel seller-admin-panel">
        <section className="knowledge-section">
          <div className="knowledge-section-head"><div><h3>إعدادات الاشتراك</h3><p>تظهر هذه البيانات للبائع قبل رفع إثبات الدفع.</p></div></div>
          <form className="knowledge-form" onSubmit={saveMarketplaceSettings}>
            <label>سعر الاشتراك بالدينار<input type="number" min="0" step="1" value={sellerPrice} onChange={e=>setSellerPrice(e.target.value)}/></label>
            <label>مدة الاشتراك بالأيام<input type="number" min="1" max="3650" value={sellerDays} onChange={e=>setSellerDays(e.target.value)}/></label>
            <label>اسم صاحب الحساب<input value={ccpName} onChange={e=>setCcpName(e.target.value)}/></label>
            <label>رقم الحساب / CCP / RIB<input value={ccpNumber} onChange={e=>setCcpNumber(e.target.value)}/></label>
            <label className="wide">بيانات التحويل البريدي<textarea rows={3} value={postalAccountDetails} onChange={e=>setPostalAccountDetails(e.target.value)} placeholder="رقم الحساب، المفتاح، اسم صاحب الحساب..."/></label>
            <label className="wide">بيانات التحويل البنكي<textarea rows={3} value={bankAccountDetails} onChange={e=>setBankAccountDetails(e.target.value)} placeholder="اسم البنك، رقم الحساب أو RIB، اسم صاحب الحساب..."/></label>
            <label className="wide">تعليمات الدفع<textarea rows={3} value={paymentInstructions} onChange={e=>setPaymentInstructions(e.target.value)}/></label>
            <div className="knowledge-actions wide"><button className="primary-button" disabled={sellerBusy}>حفظ إعدادات الاشتراك</button></div>
          </form>
        </section>
        <section className="knowledge-section">
          <div className="knowledge-section-head"><div><h3>البائعون المسجلون</h3><p>{sellerProfiles.length} متجر مسجل · {sellerProfiles.filter(x=>x.status==='active'&&x.subscription_status==='active'&&x.subscription_expires_at&&new Date(x.subscription_expires_at).getTime()>Date.now()).length} اشتراك نشط</p></div><button type="button" className="secondary-button" onClick={()=>void loadSellerRequests()}>تحديث</button></div>
          <div className="seller-admin-list">{sellerProfiles.map(p=><article className="seller-admin-request" key={p.user_id}>
            <div className="seller-admin-request-head"><div><strong>{p.store_name}</strong><small>{p.contact_phone||'—'} · {p.subscription_expires_at?'ينتهي '+new Date(p.subscription_expires_at).toLocaleDateString('ar-DZ'):'لا يوجد تاريخ انتهاء'}</small></div><span>{p.status==='active'?'نشط':p.status==='suspended'?'موقوف':p.status==='rejected'?'مرفوض':'قيد المراجعة'} · {p.subscription_expires_at&&new Date(p.subscription_expires_at).getTime()<=Date.now()?'اشتراك منتهي':p.subscription_status==='active'?'اشتراك نشط':p.subscription_status==='expired'?'منتهي':p.subscription_status==='pending'?'بانتظار الدفع':p.subscription_status}</span></div>
            {(p.status==='active'||p.status==='suspended')&&<div className="seller-admin-actions"><button type="button" className={p.status==='active'?'delete-product-button':'primary-button'} disabled={sellerBusy} onClick={()=>void updateSellerStatus(p,p.status==='suspended')}>{p.status==='active'?'إيقاف المتجر':'إعادة تفعيل المتجر'}</button></div>}
          </article>)}{!sellerProfiles.length&&<p className="state">لا يوجد بائعون مسجلون بعد.</p>}</div>
        </section>
        <section className="knowledge-section">
          <div className="knowledge-section-head"><div><h3>طلبات الاشتراك</h3><p>{sellerRequests.filter(x=>x.status==='pending').length} طلبات تنتظر المراجعة</p></div><button className="secondary-button" type="button" onClick={()=>void loadSellerRequests()}>تحديث</button></div>
          <div className="seller-admin-list">{sellerRequests.map(r=><article className="seller-admin-request" key={r.id}>
            <div className="seller-admin-request-head"><div><strong>{r.seller_profiles?.store_name||'متجر دون اسم'}</strong><small>{r.seller_profiles?.contact_phone||'—'} · {new Date(r.created_at).toLocaleString('ar-DZ')}</small></div><span>{r.status==='pending'?'قيد المراجعة':r.status==='approved'?'مقبول':'مرفوض'}</span></div>
            <p>طريقة الدفع: {r.payment_method==='ccp'?'CCP / بريد الجزائر':r.payment_method==='postal_transfer'?'تحويل بريدي':r.payment_method==='bank_transfer'?'تحويل بنكي':r.payment_method} {r.payment_reference?'· المرجع: '+r.payment_reference:''}</p>
            <div className="seller-admin-docs"><button type="button" className="secondary-button" onClick={()=>void openSellerDocument(r.proof_path)}>فتح إثبات الدفع</button>{r.status==='pending'&&<button type="button" className="secondary-button" onClick={()=>void openSellerDocument(r.identity_path)}>فتح بطاقة الهوية</button>}</div>
            {r.admin_note&&<p>ملاحظة الإدارة: {r.admin_note}</p>}
            {r.status==='pending'&&<div className="seller-admin-actions"><button type="button" className="primary-button" disabled={sellerBusy} onClick={()=>void reviewSellerRequest(r,true)}>موافقة وتفعيل</button><button type="button" className="delete-product-button" disabled={sellerBusy} onClick={()=>void reviewSellerRequest(r,false)}>رفض الطلب</button></div>}
          </article>)}{!sellerRequests.length&&<p className="state">لا توجد طلبات اشتراك حالياً.</p>}</div>
        </section>
      </section> : tab==='analytics' ? <section className="admin-panel analytics-center">
        <div className="knowledge-intro"><div><span className="eyebrow">BARAKA INTELLIGENCE</span><h2>التحليلات الذكية</h2><p>قراءة تشغيلية لآخر 30 يوماً من الطلبات والرسائل والمخزون. الأرقام مبنية على بيانات المتجر المحمّلة ولا تتضمن تخمينات.</p></div><button type="button" className="secondary-button" onClick={()=>{void loadProducts();void loadOrders();void loadCustomerMessages();}}>تحديث البيانات</button></div>
        <div className="analytics-grid">
          <article><span>الطلبات خلال 30 يوماً</span><strong>{storeAnalytics.orderCount}</strong></article>
          <article><span>طلبات تم تسليمها</span><strong>{storeAnalytics.deliveredCount}</strong></article>
          <article><span>قيمة المنتجات المسلّمة</span><strong>{formatPrice(storeAnalytics.deliveredRevenue)}</strong><small>قبل إضافة رسوم التوصيل</small></article>
          <article><span>رسوم التوصيل المحصلة</span><strong>{formatPrice(storeAnalytics.deliveryFeesTotal)}</strong><small>من الطلبات المسلّمة فقط</small></article>
          <article><span>طلبات تنتظر المتابعة</span><strong>{storeAnalytics.pendingCount}</strong></article>
          <article><span>رسائل الزبائن</span><strong>{storeAnalytics.messageCount}</strong></article>
          <article><span>أسئلة لم يفهمها المساعد</span><strong>{storeAnalytics.handoffCount}</strong></article>
          <article><span>نسبة إلغاء الطلبات</span><strong>{Math.round(storeAnalytics.cancellationRate*100)}%</strong><small>{storeAnalytics.cancelledCount} طلب ملغى</small></article>
        </div>
        <section className="analytics-section">
          <h3>الحسابات حسب مصدر الطلب</h3>
          <p className="panel-subtitle">الأرقام تخص آخر 30 يوماً والطلبات المسلّمة فقط. كل مصدر مستقل عن الآخر.</p>
          <div className="analytics-list">{storeAnalytics.salesBySource.map(source=><div key={source.key} className="source-account-row">
            <span><strong>{source.label}</strong><small>{source.orderCount} طلب · {source.units} قطعة</small></span>
            <span><strong>{formatPrice(source.productRevenue)}</strong><small>قيمة المنتجات</small></span>
            <span><strong>{formatPrice(source.deliveryFees)}</strong><small>رسوم التوصيل</small></span>
            {source.key==='supplier'
              ? <span><strong>{formatPrice(source.supplierCost ?? 0)}</strong><small>تكلفة المورد · الهامش المسجل {formatPrice(source.recordedMargin ?? 0)}</small></span>
              : source.key==='own'
                ? <span><strong>{formatPrice(source.ownRecordedGrossMargin ?? 0)}</strong><small>هامش إجمالي محسوب على {source.ownCostRecordedUnits ?? 0} قطعة · تكلفة مسجلة {formatPrice(source.ownRecordedCost ?? 0)} · تكلفة ناقصة لـ {source.ownCostMissingUnits ?? 0} قطعة</small></span>
                : <span><strong>غير محسوب</strong><small>عمولة المنصة للبائعين غير محددة</small></span>}
          </div>)}</div>
          <p className="panel-subtitle">هامش منتجات البركة المعروض إجمالي للقطع التي سُجلت تكلفتها فقط، وليس ربحاً صافياً؛ القطع ذات التكلفة الناقصة مستثناة. عمولة البائعين لا تُحسب قبل تحديد سياسة المنصة. رسوم التوصيل مفصولة عن قيمة المنتجات ولا تُعتبر ربحاً صافياً تلقائياً.</p>
        </section>
        <section className="analytics-section"><h3>اقتراحات تشغيلية</h3><p className="panel-subtitle">ملاحظات آلية قابلة للتحقق؛ لا تغيّر أي بيانات.</p><div className="analytics-insights">{storeAnalytics.insights.map(item=><article key={item.key}><strong>{item.title}</strong><p>{item.detail}</p></article>)}{!storeAnalytics.insights.length&&<p className="state">لا توجد تنبيهات كافية حالياً. استمر في جمع البيانات.</p>}</div></section>
        <div className="analytics-columns">
          <section className="analytics-section"><h3>المنتجات الأكثر تسليماً</h3>{storeAnalytics.topProducts.length?<div className="analytics-list">{storeAnalytics.topProducts.map(item=><div key={item.product_id}><span>{item.name}</span><strong>{item.quantity} قطعة · {formatPrice(item.revenue)}</strong></div>)}</div>:<p className="state">لا توجد طلبات مسلّمة خلال هذه الفترة.</p>}</section>
          <section className="analytics-section"><h3>أكثر نوايا الرسائل</h3>{storeAnalytics.topIntents.length?<div className="analytics-list">{storeAnalytics.topIntents.map(item=><div key={item.intent}><span>{item.intent==='assistant_handoff'?'سؤال لم يفهمه المساعد':item.intent}</span><strong>{item.count}</strong></div>)}</div>:<p className="state">لا توجد رسائل خلال هذه الفترة.</p>}</section>
        </div>
        <div className="analytics-columns">
          <section className="analytics-section"><h3>مخزون يحتاج انتباهاً</h3>{storeAnalytics.lowStockProducts.length?<div className="analytics-list">{storeAnalytics.lowStockProducts.map(item=><div key={item.id}><span>{item.name}</span><strong>{item.stock} متبقية</strong></div>)}</div>:<p className="state">لا توجد منتجات منشورة بمخزون منخفض.</p>}</section>
          <section className="analytics-section"><h3>اهتمام بمنتجات Affiliate</h3>{storeAnalytics.topAffiliateClicks.length?<div className="analytics-list">{storeAnalytics.topAffiliateClicks.map(item=><div key={item.product_id}><span>{item.name}</span><strong>{item.clicks} نقرة</strong></div>)}</div>:<p className="state">لا توجد نقرات Affiliate مسجلة.</p>}<small className="analytics-footnote">النقرات لا تعني مبيعات مؤكدة ولا تكشف عمولات فعلية.</small></section>
        </div>
      </section> : <section className="admin-panel knowledge-center">
        <div className="knowledge-intro"><div><span className="eyebrow">BARAKA INTELLIGENCE</span><h2>مركز معرفة المساعد</h2><p>راجع الأسئلة التي لم يفهمها المساعد، اجمع المتكرر منها، ثم أنشئ إجابات معتمدة. لا تُنشر أي إجابة تلقائياً.</p></div><div className="knowledge-summary"><strong>{learningMessages.length}</strong><span>سؤال غير مفهوم</span><strong>{learningGroups.length}</strong><span>مجموعة أسئلة</span><strong>{assistantKnowledge.filter(k=>k.is_active).length}</strong><span>معرفة منشورة</span></div></div>
        <section className="knowledge-section">
          <div className="knowledge-section-head"><div><h3>الأسئلة التي تحتاج مراجعة</h3><p>الأسئلة المرسلة بموافقة الزبون بعد إخفاء بيانات الاتصال.</p></div><button className="secondary-button" type="button" onClick={()=>void loadCustomerMessages()}>تحديث الأسئلة</button></div>
          <div className="knowledge-question-list">{learningGroups.map(group=><article className="knowledge-question" key={normalizeSearch(group.question)}><div><span className="knowledge-count">{group.items.length} {group.items.length===1?'مرة':'مرات'}</span><span className="knowledge-date">{new Date(group.items[0].created_at).toLocaleDateString('ar-DZ')}</span></div><p>{group.question}</p><small>{group.items.length>1?'مجموعة أسئلة متشابهة تقريبياً · ':''}{group.items.filter(x=>x.status==='resolved').length} تمت مراجعتها · {group.items.filter(x=>x.status!=='resolved').length} بانتظار المراجعة</small><div className="knowledge-actions"><button type="button" className="primary-button" onClick={()=>startKnowledgeFromQuestion(group.question)}>إنشاء إجابة لهذه المسألة</button>{group.items.some(x=>x.status!=='resolved')&&<button type="button" className="secondary-button" disabled={messageUpdatingId!==null} onClick={()=>void resolveCustomerMessages(group.items.filter(x=>x.status!=='resolved').map(x=>x.id))}>تعليم كمراجع</button>}</div></article>)}{!learningGroups.length&&<p className="state">لا توجد أسئلة غير مفهومة مسجلة حتى الآن. ستظهر هنا فقط الأسئلة التي وافق أصحابها على مشاركتها لتحسين المساعد.</p>}</div>
        </section>
        <section className="knowledge-section">
          <div className="knowledge-section-head"><div><h3>{editingKnowledgeId?'تعديل معرفة':'إضافة معرفة جديدة'}</h3><p>يمكن للمساعد اقتراح مسودة من إجابة معتمدة أو بيانات منتج حقيقية؛ راجعها دائماً قبل الحفظ والنشر.</p></div>{editingKnowledgeId&&<button type="button" className="secondary-button" disabled={knowledgeBusy} onClick={()=>{setEditingKnowledgeId(null);setKnowledgeDraft(emptyKnowledge);}}>إلغاء التعديل</button>}</div>
          <form className="knowledge-form" onSubmit={saveKnowledge}>
            <label>عنوان المعرفة<input required disabled={knowledgeBusy} maxLength={180} value={knowledgeDraft.title} onChange={e=>setKnowledgeDraft({...knowledgeDraft,title:e.target.value})} placeholder="مثال: مدة التوصيل"/></label>
            <label>التصنيف<input required disabled={knowledgeBusy} maxLength={80} value={knowledgeDraft.category} onChange={e=>setKnowledgeDraft({...knowledgeDraft,category:e.target.value})} placeholder="الشحن، الدفع، المنتجات..."/></label>
            <label className="wide">الأسئلة والكلمات البديلة<textarea rows={3} disabled={knowledgeBusy} value={knowledgeDraft.question_patterns} onChange={e=>setKnowledgeDraft({...knowledgeDraft,question_patterns:e.target.value})} placeholder="كل سؤال أو عبارة في سطر مستقل"/></label>
            <label className="wide">الإجابة المعتمدة<textarea required rows={5} disabled={knowledgeBusy} maxLength={4000} value={knowledgeDraft.answer} onChange={e=>setKnowledgeDraft({...knowledgeDraft,answer:e.target.value})} placeholder="اكتب إجابة دقيقة ومؤكدة من سياسات المتجر..."/></label>
            <div className="knowledge-actions wide"><button type="button" className="secondary-button" onClick={suggestCurrentKnowledgeAnswer} disabled={knowledgeBusy}>اقتراح إجابة موثوقة من المعرفة والمنتجات</button><small>يُستخدم السؤال الأول من الحقل أعلاه. الاقتراح لا يُنشر تلقائياً.</small></div>
            <label className="knowledge-publish"><input type="checkbox" disabled={knowledgeBusy} checked={knowledgeDraft.is_active} onChange={e=>setKnowledgeDraft({...knowledgeDraft,is_active:e.target.checked})}/> نشر هذه المعرفة للزبائن بعد الحفظ</label>
            <div className="knowledge-actions wide"><button className="primary-button" disabled={knowledgeBusy}>{knowledgeBusy?'جارٍ الحفظ...':editingKnowledgeId?'حفظ التعديلات':'حفظ المعرفة'}</button></div>
          </form>
        </section>
        <section className="knowledge-section">
          <div className="knowledge-section-head"><div><h3>قاعدة المعرفة</h3><p>{visibleKnowledge.length} من أصل {assistantKnowledge.length} معرفة</p></div><input className="admin-search" type="search" value={knowledgeSearch} onChange={e=>setKnowledgeSearch(e.target.value)} placeholder="ابحث في المعرفة..."/></div>
          <div className="knowledge-entry-list">{visibleKnowledge.map(item=><article className="knowledge-entry" key={item.id}><div className="knowledge-entry-head"><div><span className="knowledge-category">{item.category}</span><h4>{item.title}</h4></div><span className={item.is_active?'knowledge-live':'knowledge-draft'}>{item.is_active?'منشورة':'مسودة'}</span></div><p>{item.answer}</p>{item.question_patterns.length>0&&<small>عبارات البحث: {item.question_patterns.join(' · ')}</small>}<div className="knowledge-actions"><button type="button" className="secondary-button" disabled={knowledgeBusy} onClick={()=>editKnowledge(item)}>تعديل</button><button type="button" className="secondary-button" disabled={knowledgeBusy} onClick={()=>void toggleKnowledge(item)}>{item.is_active?'إيقاف النشر':'نشر'}</button><button type="button" className="delete-product-button" disabled={knowledgeBusy} onClick={()=>void deleteKnowledge(item)}>حذف</button></div></article>)}{!visibleKnowledge.length&&<p className="state">لا توجد معرفة محفوظة تطابق البحث.</p>}</div>
        </section>
      </section>}
      </div>
    </div>
  </main>;
}