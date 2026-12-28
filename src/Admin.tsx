import { useEffect, useState } from 'react';
import type { FormEvent, ChangeEvent } from 'react';
import { supabase, formatPrice } from './lib/supabase';
import type { Product } from './lib/supabase';

const storeUrl = import.meta.env.VITE_STORE_URL || 'https://achikmajnoun2024-hub.github.io/Shop-Elbaraka/';

type CustomerMessage = { id:string; customer_name:string|null; customer_phone:string|null; message:string; intent:string; status:'new'|'in_progress'|'resolved'; created_at:string; };

type Order = {
  id: string; order_number: number; product_id: string; quantity: number;
  unit_price_dzd: number; customer_name: string; customer_phone: string;
  wilaya: string; delivery_address: string; customer_note: string | null;
  status: 'pending' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';
  created_at: string;
  products?: { name_ar: string; slug: string } | null;
};

const emptyProduct = {
  name_ar: '', name_fr: '', description_ar: '', description_fr: '',
  price_dzd: '', compare_at_price_dzd: '', stock_quantity: '1',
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
  const [tab, setTab] = useState<'products'|'orders'|'messages'>('products');
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [customerMessages, setCustomerMessages] = useState<CustomerMessage[]>([]);
  const [messageFilter, setMessageFilter] = useState('all');
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState(emptyProduct);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState('all');
  const [orderSearch, setOrderSearch] = useState('');
  const [messageSearch, setMessageSearch] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);

  async function verifyAdmin() {
    if (!supabase) return false;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setAuthorized(false); setEmail(''); return false; }
    const { data, error } = await supabase.from('admin_users').select('user_id').eq('user_id', user.id).maybeSingle();
    if (error || !data) {
      await supabase.auth.signOut();
      setAuthorized(false); setEmail('');
      setNotice('هذا الحساب غير مصرح له بإدارة المتجر.');
      return false;
    }
    setEmail(user.email ?? '');
    setAuthorized(true);
    return true;
  }

  useEffect(() => {
    let active = true;
    async function init() { await verifyAdmin(); if (active) setChecking(false); }
    void init();
    const { data: listener } = supabase!.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') setRecoveryMode(true);
      window.setTimeout(() => { if (active) void verifyAdmin().finally(() => active && setChecking(false)); }, 0);
    });
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, []);

  async function requestPasswordReset(userEmail: string) {
    if (!userEmail) return 'أدخل البريد الإلكتروني أولاً.';
    const redirectTo = 'https://achikmajnoun2024-hub.github.io/hop-Elbaraka-Admin/?reset=1';
    const { error } = await supabase!.auth.resetPasswordForEmail(userEmail, { redirectTo });
    return error ? `Supabase: ${error.message}` : null;
  }

  async function saveNewPassword() {
    if (newPassword.length < 8) { setNotice('كلمة المرور الجديدة يجب أن تتكون من 8 أحرف على الأقل.'); return; }
    setRecoveryBusy(true);
    const { error } = await supabase!.auth.updateUser({ password: newPassword });
    setRecoveryBusy(false);
    if (error) { setNotice('تعذر تحديث كلمة المرور. أعد طلب رابط استعادة جديد.'); return; }
    setNewPassword('');
    window.history.replaceState({}, document.title, window.location.pathname);
    setRecoveryMode(false);
    setNotice('تم تحديث كلمة المرور بنجاح. يمكنك الآن استخدام كلمة المرور الجديدة.');
    await verifyAdmin();
  }

  async function login(userEmail: string, password: string) {
    const { error } = await supabase!.auth.signInWithPassword({ email: userEmail, password });
    if (error) return 'تعذر تسجيل الدخول. تحقق من البريد وكلمة المرور.';
    const ok = await verifyAdmin();
    return ok ? null : 'الحساب غير مضاف إلى قائمة مديري المتجر.';
  }

  async function loadProducts() {
    const { data, error } = await supabase!.from('products').select('*').order('created_at', { ascending: false });
    if (error) setNotice('تعذر تحميل المنتجات.');
    else setProducts((data ?? []) as Product[]);
  }
  async function loadCustomerMessages() {
    const { data, error } = await supabase!.from('customer_messages').select('*').order('created_at', { ascending: false });
    if (error) setNotice('تعذر تحميل رسائل الزبائن.');
    else setCustomerMessages((data ?? []) as CustomerMessage[]);
  }
  async function updateCustomerMessage(id:string,status:CustomerMessage['status']) {
    const { error } = await supabase!.from('customer_messages').update({status,updated_at:new Date().toISOString()}).eq('id',id);
    setNotice(error ? 'تعذر تحديث حالة الرسالة.' : 'تم تحديث حالة الرسالة.');
    if(!error) await loadCustomerMessages();
  }
  async function loadOrders() {
    const { data, error } = await supabase!.from('orders')
      .select('*, products(name_ar, slug)').order('created_at', { ascending: false });
    if (error) setNotice('تعذر تحميل الطلبات.');
    else setOrders((data ?? []) as Order[]);
  }
  useEffect(() => {
    if (authorized) { void loadProducts(); void loadOrders(); void loadCustomerMessages(); }
  }, [authorized]);

  function startEdit(product: Product) {
    setEditing(product.id);
    setDraft({
      name_ar: product.name_ar, name_fr: product.name_fr ?? '',
      description_ar: product.description_ar ?? '', description_fr: product.description_fr ?? '',
      price_dzd: String(product.price_dzd), compare_at_price_dzd: product.compare_at_price_dzd == null ? '' : String(product.compare_at_price_dzd),
      stock_quantity: String(product.stock_quantity), is_published: product.is_published,
      image_urls: product.image_urls ?? [],
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function resetDraft() { setEditing(null); setDraft(emptyProduct); }

  async function uploadImages(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (!files.length) return;
    setBusy(true); setNotice('');
    const urls = [...draft.image_urls];
    for (const file of files) {
      if (!file.type.startsWith('image/') || file.size > 5 * 1024 * 1024) {
        setNotice('يسمح بصور لا يتجاوز حجم الواحدة 5 ميغابايت.'); continue;
      }
      const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const path = `products/${crypto.randomUUID()}.${ext}`;
      const { error } = await supabase!.storage.from('store-images').upload(path, file, { contentType: file.type, upsert: false });
      if (error) { setNotice('فشل رفع صورة. تحقق من صلاحيات التخزين.'); continue; }
      urls.push(supabase!.storage.from('store-images').getPublicUrl(path).data.publicUrl);
    }
    setDraft(d => ({ ...d, image_urls: urls }));
    setBusy(false); e.target.value = '';
  }

  async function saveProduct(e: FormEvent) {
    e.preventDefault();
    const price = Number(draft.price_dzd);
    const stock = Number(draft.stock_quantity);
    const compare = draft.compare_at_price_dzd.trim() ? Number(draft.compare_at_price_dzd) : null;
    if (!draft.name_ar.trim() || !Number.isFinite(price) || price < 0 || !Number.isInteger(stock) || stock < 0 ||
      (compare !== null && (!Number.isFinite(compare) || compare < price))) {
      setNotice('راجع الاسم والسعر والمخزون وسعر التخفيض.'); return;
    }
    setBusy(true); setNotice('');
    const payload = {
      name_ar: draft.name_ar.trim(), name_fr: draft.name_fr.trim() || null,
      description_ar: draft.description_ar.trim() || null, description_fr: draft.description_fr.trim() || null,
      price_dzd: price, compare_at_price_dzd: compare, stock_quantity: stock,
      is_published: draft.is_published, image_urls: draft.image_urls,
    };
    const result = editing
      ? await supabase!.from('products').update(payload).eq('id', editing)
      : await supabase!.from('products').insert({ ...payload, slug: makeSlug(draft.name_ar) });
    if (result.error) setNotice('لم يتم حفظ المنتج. تحقق من البيانات وحاول مجدداً.');
    else { setNotice(editing ? 'تم تحديث المنتج.' : 'تمت إضافة المنتج بنجاح.'); resetDraft(); await loadProducts(); }
    setBusy(false);
  }

  async function deleteProduct(product: Product) {
    if (!window.confirm(`هل تريد حذف المنتج «${product.name_ar}»؟`)) return;
    const { error } = await supabase!.from('products').delete().eq('id', product.id);
    setNotice(error ? 'لا يمكن حذف المنتج؛ قد يكون مرتبطاً بطلبات سابقة.' : 'تم حذف المنتج.');
    if (!error) await loadProducts();
  }
  async function updateStatus(order: Order, status: Order['status']) {
    if (order.status === status || updatingOrderId) return;
    if (status === 'cancelled' && !window.confirm(`هل تريد إلغاء الطلب #${order.order_number}؟ ستُعاد الكمية إلى المخزون تلقائياً.`)) return;
    if (order.status === 'cancelled' && status !== 'cancelled' &&
      !window.confirm(`إعادة فتح الطلب #${order.order_number} ستحجز الكمية من المخزون مجدداً. هل تريد المتابعة؟`)) return;
    setUpdatingOrderId(order.id);
    setNotice('');
    const { error } = await supabase!.from('orders').update({ status }).eq('id', order.id);
    if (error) {
      setNotice(error.message.toLowerCase().includes('insufficient stock')
        ? 'لا يمكن إعادة فتح الطلب: المخزون الحالي لا يكفي للكمية المطلوبة.'
        : 'تعذر تحديث حالة الطلب. تحقق من الاتصال ثم حدّث القائمة.');
    } else {
      setNotice('تم تحديث حالة الطلب والمخزون حسب الحالة الجديدة.');
      await loadOrders();
      await loadProducts();
    }
    setUpdatingOrderId(null);
  }
  async function logout() { await supabase!.auth.signOut(); setAuthorized(false); }

  if (recoveryMode) return <main className="admin-login"><form className="admin-login-card" onSubmit={e=>{e.preventDefault(); void saveNewPassword();}}><span className="eyebrow">SHOP ELBARAKA · ADMIN</span><h1>تعيين كلمة مرور جديدة</h1><p>أدخل كلمة مرور جديدة لحساب المدير.</p><label>كلمة المرور الجديدة<input type="password" minLength={8} autoComplete="new-password" required value={newPassword} onChange={e=>setNewPassword(e.target.value)}/></label>{notice && <p className="error-message">{notice}</p>}<button className="primary-button full" disabled={recoveryBusy}>{recoveryBusy ? 'جارٍ الحفظ...' : 'حفظ كلمة المرور'}</button></form></main>;
  if (checking) return <main className="state">جارٍ التحقق من صلاحيات المدير...</main>;
  if (!authorized) return <Login onLogin={login} onForgot={requestPasswordReset}/>;

  const normalizeSearch = (value:string) => value.toLocaleLowerCase('ar').normalize('NFKD')
    .replace(/[\\u064B-\\u065F\\u0670]/g,'').replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي')
    .replace(/[ـ]/g,'').replace(/\\s+/g,' ').trim();
  const orderTerm = normalizeSearch(orderSearch);
  const visibleOrders = orders.filter(o => {
    const statusMatch = filter === 'all' || o.status === filter;
    const searchMatch = !orderTerm || [String(o.order_number),o.customer_name,o.customer_phone,o.wilaya,o.delivery_address,o.products?.name_ar ?? '']
      .some(value => normalizeSearch(value).includes(orderTerm));
    return statusMatch && searchMatch;
  });
  const messageTerm = normalizeSearch(messageSearch);
  const visibleMessages = customerMessages.filter(m => {
    const statusMatch = messageFilter === 'all' || m.status === messageFilter;
    const searchMatch = !messageTerm || [m.customer_name ?? '',m.customer_phone ?? '',m.message]
      .some(value => normalizeSearch(value).includes(messageTerm));
    return statusMatch && searchMatch;
  });
  const productTerm = normalizeSearch(productSearch);
  const visibleProducts = products.filter(p => !productTerm || [p.name_ar,p.name_fr ?? '',p.slug]
    .some(value => normalizeSearch(value).includes(productTerm)));
  const messageStatusNames:Record<CustomerMessage['status'],string>={new:'جديدة',in_progress:'قيد المعالجة',resolved:'تم الحل'};
  const statusNames: Record<Order['status'], string> = {
    pending: 'قيد الانتظار', confirmed: 'مؤكد', shipped: 'تم الشحن',
    delivered: 'تم التسليم', cancelled: 'ملغى',
  };
  return <main className="admin-shell" dir="rtl">
    <header className="admin-top"><a href={storeUrl} className="brand"><span className="brand-mark">ب</span><span>إدارة متجر البركة<small>{email}</small></span></a><button className="secondary-button" onClick={logout}>تسجيل الخروج</button></header>
    <div className="admin-wrap"><div className="admin-title"><div><span className="eyebrow">لوحة التحكم</span><h1>مرحباً بك في إدارة المتجر</h1><p>تحكم في منتجاتك وطلبات الزبائن من مكان واحد.</p></div><a className="secondary-button" href={storeUrl}>عرض المتجر</a></div>
      <div className="admin-stats"><div><span>كل المنتجات</span><strong>{products.length}</strong></div><div><span>كل الطلبات</span><strong>{orders.length}</strong></div><div><span>طلبات جديدة</span><strong>{orders.filter(o=>o.status==='pending').length}</strong></div><div><span>رسائل غير معالجة</span><strong>{customerMessages.filter(m=>m.status==='new').length}</strong></div></div>
      <nav className="admin-tabs"><button className={tab==='products'?'active':''} onClick={()=>setTab('products')}>المنتجات</button><button className={tab==='orders'?'active':''} onClick={()=>setTab('orders')}>الطلبات</button><button className={tab==='messages'?'active':''} onClick={()=>{setTab('messages');void loadCustomerMessages()}}>رسائل الزبائن {customerMessages.filter(m=>m.status==='new').length>0&&<span className="tab-count">{customerMessages.filter(m=>m.status==='new').length}</span>}</button></nav>
      {notice && <p className="admin-notice">{notice}</p>}
      {tab==='products' ? <section className="admin-panel">
        <h2>{editing ? 'تعديل المنتج' : 'إضافة منتج جديد'}</h2>
        <form className="admin-product-form" onSubmit={saveProduct}>
          <label>اسم المنتج بالعربية<input required maxLength={180} value={draft.name_ar} onChange={e=>setDraft({...draft,name_ar:e.target.value})}/></label>
          <label>اسم المنتج بالفرنسية (اختياري)<input value={draft.name_fr} onChange={e=>setDraft({...draft,name_fr:e.target.value})}/></label>
          <label>السعر النهائي بالدينار الجزائري (شامل التوصيل)<input required type="number" min="0" step="1" value={draft.price_dzd} onChange={e=>setDraft({...draft,price_dzd:e.target.value})}/><small>هذا هو المبلغ النهائي الذي سيظهر للزبون، ولا تضاف إليه رسوم توصيل أخرى.</small></label>
          <label>السعر السابق قبل التخفيض (شامل التوصيل)<input type="number" min="0" step="1" value={draft.compare_at_price_dzd} onChange={e=>setDraft({...draft,compare_at_price_dzd:e.target.value})}/></label>
          <label>الكمية المتوفرة<input required type="number" min="0" step="1" value={draft.stock_quantity} onChange={e=>setDraft({...draft,stock_quantity:e.target.value})}/></label>
          <label className="wide">الوصف بالعربية<textarea rows={3} value={draft.description_ar} onChange={e=>setDraft({...draft,description_ar:e.target.value})}/></label>
          <label className="wide">الوصف بالفرنسية (اختياري)<textarea rows={2} value={draft.description_fr} onChange={e=>setDraft({...draft,description_fr:e.target.value})}/></label>
          <label className="wide">صور المنتج<input type="file" accept="image/*" multiple onChange={uploadImages}/><small>الحد الأقصى 5 ميغابايت للصورة الواحدة.</small></label>
          {draft.image_urls.length>0 && <div className="admin-image-list wide">{draft.image_urls.map((url,i)=><div key={url}><img src={url} alt="صورة المنتج"/><button type="button" onClick={()=>setDraft(d=>({...d,image_urls:d.image_urls.filter((_,n)=>n!==i)}))}>إزالة</button></div>)}</div>}
          <label className="check-label wide"><input type="checkbox" checked={draft.is_published} onChange={e=>setDraft({...draft,is_published:e.target.checked})}/> نشر المنتج في واجهة المتجر</label>
          <div className="form-actions wide"><button className="primary-button" disabled={busy}>{busy?'جارٍ الحفظ...':editing?'حفظ التعديلات':'إضافة المنتج'}</button>{editing && <button type="button" className="secondary-button" onClick={resetDraft}>إلغاء التعديل</button>}</div>
        </form>
        <div className="admin-list-heading"><h2 className="subheading">قائمة المنتجات <span className="admin-result-count">{visibleProducts.length} / {products.length}</span></h2><input className="admin-search" type="search" value={productSearch} onChange={e=>setProductSearch(e.target.value)} placeholder="ابحث باسم المنتج أو رابطه..." aria-label="البحث في المنتجات"/><button type="button" className="secondary-button admin-refresh" onClick={()=>void loadProducts()}>تحديث القائمة</button></div>
        <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>المنتج</th><th>السعر النهائي</th><th>المخزون</th><th>الحالة</th><th>الإجراءات</th></tr></thead><tbody>
          {visibleProducts.map(p=><tr key={p.id}><td><strong>{p.name_ar}</strong><small className="slug">{p.slug}</small></td><td>{formatPrice(p.price_dzd)}</td><td>{p.stock_quantity}</td><td>{p.is_published?'منشور':'مسودة'}</td><td className="actions"><button onClick={()=>startEdit(p)}>تعديل</button><button onClick={()=>void navigator.clipboard?.writeText(`${storeUrl}#/product/${p.slug}`)}>نسخ الرابط</button><button className="danger-text" onClick={()=>void deleteProduct(p)}>حذف</button></td></tr>)}
          {!visibleProducts.length && <tr><td colSpan={5}>{products.length ? 'لا توجد منتجات تطابق البحث.' : 'لا توجد منتجات بعد.'}</td></tr>}
        </tbody></table></div>
      </section> : tab==='orders' ? <section className="admin-panel"><div className="orders-heading"><div><h2>طلبات الزبائن <span className="admin-result-count">{visibleOrders.length} / {orders.length}</span></h2><input className="admin-search" type="search" value={orderSearch} onChange={e=>setOrderSearch(e.target.value)} placeholder="ابحث برقم الطلب أو الاسم أو الهاتف أو الولاية..." aria-label="البحث في الطلبات"/></div><div className="admin-list-actions"><button type="button" className="secondary-button admin-refresh" onClick={()=>void loadOrders()}>تحديث</button><select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">كل الحالات</option><option value="pending">قيد الانتظار</option><option value="confirmed">مؤكد</option><option value="shipped">تم الشحن</option><option value="delivered">تم التسليم</option><option value="cancelled">ملغى</option></select></div></div>
        <div className="order-cards">{visibleOrders.map(o=>{
          const whatsappPhone = o.customer_phone.replace(/\D/g,'').replace(/^0/,'213');
          return <article className="order-card" key={o.id}>
            <div className="order-card-head"><strong>طلب رقم #{o.order_number}</strong><span>{new Date(o.created_at).toLocaleString('ar-DZ')}</span></div>
            <h3>{o.products?.name_ar ?? 'منتج محذوف'}</h3>
            <div className="order-data">
              <span>الزبون: <b>{o.customer_name}</b></span>
              <span>الهاتف: <a href={`tel:${o.customer_phone}`}>{o.customer_phone}</a></span>
              <span>الولاية: {o.wilaya}</span><span>العنوان: {o.delivery_address}</span>
              <span>الكمية: <b>{o.quantity}</b></span><span>سعر الوحدة: {formatPrice(o.unit_price_dzd)}</span>
              <span className="wide order-total">المبلغ النهائي شامل التوصيل: <b>{formatPrice(o.unit_price_dzd*o.quantity)}</b></span>
              {o.customer_note && <span className="wide order-customer-note">ملاحظة الزبون: {o.customer_note}</span>}
            </div>
            <div className="order-contact-actions">
              <a href={`tel:${o.customer_phone}`}>اتصال بالزبون</a>
              <a href={`https://wa.me/${whatsappPhone}?text=${encodeURIComponent(`السلام عليكم ${o.customer_name}، نتواصل معك بخصوص طلبك رقم #${o.order_number} من متجر البركة. المنتج: ${o.products?.name_ar ?? "المنتج"}. الكمية: ${o.quantity}. المبلغ النهائي شامل التوصيل: ${formatPrice(o.unit_price_dzd*o.quantity)}. ${o.status === "pending" ? "يرجى تأكيد الطلب من فضلك." : "إذا كان لديك أي استفسار نحن في خدمتك."}`)}`} target="_blank" rel="noreferrer">واتساب برسالة جاهزة</a>
              <button type="button" onClick={()=>void navigator.clipboard?.writeText(o.delivery_address)}>نسخ العنوان</button>
            </div>
            <div className="order-card-foot"><strong className={`order-status status-${o.status}`}>{statusNames[o.status]}</strong>
              <select aria-label={`تغيير حالة الطلب رقم ${o.order_number}`} value={o.status} disabled={updatingOrderId!==null} onChange={e=>void updateStatus(o,e.target.value as Order['status'])}>
                <option value="pending">قيد الانتظار</option><option value="confirmed">تأكيد الطلب</option><option value="shipped">تم الشحن</option><option value="delivered">تم التسليم</option><option value="cancelled">إلغاء الطلب</option>
              </select>
              {updatingOrderId===o.id && <small className="order-saving">جارٍ تحديث الطلب...</small>}
            </div>
          </article>;
        })}{!visibleOrders.length && <p className="state">لا توجد طلبات في هذا التصنيف.</p>}</div>
      </section> : <section className="admin-panel">
        <div className="orders-heading"><div><h2>رسائل الزبائن <span className="admin-result-count">{visibleMessages.length} / {customerMessages.length}</span></h2><p className="panel-subtitle">الرسائل التي تحتاج إلى متابعة بشرية.</p><input className="admin-search" type="search" value={messageSearch} onChange={e=>setMessageSearch(e.target.value)} placeholder="ابحث في نص الرسالة أو اسم الزبون أو هاتفه..." aria-label="البحث في الرسائل"/></div><div className="admin-list-actions"><button type="button" className="secondary-button admin-refresh" onClick={()=>void loadCustomerMessages()}>تحديث</button><select value={messageFilter} onChange={e=>setMessageFilter(e.target.value)}><option value="all">كل الرسائل</option><option value="new">جديدة</option><option value="in_progress">قيد المعالجة</option><option value="resolved">تم الحل</option></select></div></div>
        <div className="message-inbox">{visibleMessages.map(m=><article className="customer-message-card" key={m.id}>
          <div className="order-card-head"><strong>{m.customer_name?.trim()||'زبون بدون اسم'}</strong><span>{new Date(m.created_at).toLocaleString('ar-DZ')}</span></div>
          <p className="customer-message-body">{m.message}</p>
          <div className="customer-message-meta"><span>الهاتف: {m.customer_phone ? <a href={`tel:${m.customer_phone}`}>{m.customer_phone}</a> : 'لم يترك رقم هاتف'}</span><span>المصدر: مساعد المتجر</span></div>
          <div className="order-card-foot"><strong>{messageStatusNames[m.status]}</strong><select aria-label="تغيير حالة الرسالة" value={m.status} onChange={e=>void updateCustomerMessage(m.id,e.target.value as CustomerMessage['status'])}><option value="new">جديدة</option><option value="in_progress">قيد المعالجة</option><option value="resolved">تم الحل</option></select></div>
        </article>)}{!visibleMessages.length&&<p className="state">لا توجد رسائل في هذا التصنيف.</p>}</div>
      </section>}
    </div>
  </main>;
}