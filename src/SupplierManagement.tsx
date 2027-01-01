import { useEffect, useMemo, useState } from 'react';
import { supabase, formatPrice } from './lib/supabase';

type Supplier = { id:string; name:string; slug:string; delivery_service:string; is_active:boolean };
type Rate = { wilaya:string; home_fee_dzd:number|null; office_fee_dzd:number|null; delivery_days:string|null; is_available:boolean; office_address:string|null };
type PendingSupplierImage = { file:File; productId:string; preview:string };
type SupplierProduct = { id:string; name_ar:string; price_dzd:number; stock_quantity:number; supplier_id:string|null; supplier_fulfilled:boolean; supplier_cost_dzd:number|null; supplier_margin_dzd:number|null; supplier_product_code:string|null; supplier_stock_quantity:number|null; product_type:'own'|'affiliate'; is_published:boolean };
type SupplierOrder = { id:string; order_number:number; product_id:string|null; product_name?:string; customer_name:string; customer_phone:string; wilaya:string; quantity:number; total_price_dzd:number; status:string; supplier_id?:string|null; supplier_product_code?:string|null; supplier_cost_dzd?:number|null; supplier_margin_dzd?:number|null; created_at:string; products?:{name_ar:string;slug:string}|null };
const wilayas = ['أدرار','الشلف','الأغواط','أم البواقي','باتنة','بجاية','بسكرة','بشار','البليدة','البويرة','تمنراست','تبسة','تلمسان','تيارت','تيزي وزو','الجزائر','الجلفة','جيجل','سطيف','سعيدة','سكيكدة','سيدي بلعباس','عنابة','قالمة','قسنطينة','المدية','مستغانم','المسيلة','معسكر','ورقلة','وهران','البيض','إليزي','برج بوعريريج','بومرداس','الطارف','تندوف','تيسمسيلت','الوادي','خنشلة','سوق أهراس','تيبازة','ميلة','عين الدفلى','النعامة','عين تموشنت','غرداية','غليزان','تقرت','المغير','المنيعة','أولاد جلال','بني عباس','عين صالح','عين قزام','جانت','برج باجي مختار','تيميمون'];

export default function SupplierManagement() {
 const [suppliers,setSuppliers]=useState<Supplier[]>([]);
 const [selectedId,setSelectedId]=useState('');
 const [rates,setRates]=useState<Rate[]>([]);
 const [products,setProducts]=useState<SupplierProduct[]>([]);
 const [orders,setOrders]=useState<SupplierOrder[]>([]);
 const [name,setName]=useState('');
 const [service,setService]=useState('Express');
 const [editingSupplier,setEditingSupplier]=useState(false);
 const [newWilaya,setNewWilaya]=useState('');
 const [newHome,setNewHome]=useState('');
 const [newOffice,setNewOffice]=useState('');
 const [newDays,setNewDays]=useState('');
 const [newOfficeAddress,setNewOfficeAddress]=useState('');
 const [activeSection,setActiveSection]=useState<'products'|'delivery'|'orders'>('products');
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState('');
 const [imageBusy,setImageBusy]=useState(false);
 const [imageNotice,setImageNotice]=useState('');
 const [pendingImages,setPendingImages]=useState<PendingSupplierImage[]>([]);
 const selected=suppliers.find(s=>s.id===selectedId)??null;
 const supplierProducts=useMemo(()=>products.filter(p=>p.supplier_id===selectedId),[products,selectedId]);
 const supplierOrders=useMemo(()=>orders.filter(o=>o.supplier_id===selectedId),[orders,selectedId]);
 async function loadSuppliers(preferred?:string) {
  const {data,error}=await supabase!.from('suppliers').select('id,name,slug,delivery_service,is_active').order('name');
  if(error){setNotice('تعذر تحميل الموردين. تحقق من الصلاحيات والاتصال.');return;}
  const rows=(data??[]) as Supplier[];setSuppliers(rows);
  const next=preferred??selectedId;
  if(next&&rows.some(s=>s.id===next))setSelectedId(next);else if(rows[0])setSelectedId(rows[0].id);else setSelectedId('');
 }
 async function loadDetails(id:string) {
  if(!id)return;
  const [r,p,o]=await Promise.all([
   supabase!.from('supplier_delivery_rates').select('wilaya,home_fee_dzd,office_fee_dzd,delivery_days,is_available,office_address').eq('supplier_id',id).order('wilaya'),
   supabase!.rpc('admin_get_products',{p_offset:0,p_limit:500}),
   supabase!.rpc('admin_get_orders')
  ]);
  if(r.error||p.error||o.error){setNotice('تعذر تحميل بعض تفاصيل المورد. حدّث الصفحة أو تحقق من صلاحيات الإدارة.');return;}
  setRates((r.data??[]) as Rate[]);setProducts((p.data??[]) as SupplierProduct[]);
  setOrders(((o.data??[]) as SupplierOrder[]).filter(x=>x.supplier_id===id).map(x=>({...x,product_name:x.products?.name_ar})));
 }
 useEffect(()=>{void loadSuppliers();},[]);
 useEffect(()=>{if(selectedId)void loadDetails(selectedId);else{setRates([]);setProducts([]);setOrders([]);}},[selectedId]);
 function startCreate(){setEditingSupplier(true);setSelectedId('');setName('');setService('Express');setActiveSection('products');}
 function startEdit(){if(!selected)return;setEditingSupplier(true);setName(selected.name);setService(selected.delivery_service);}
 async function saveSupplier(){
  const clean=name.trim();if(clean.length<2){setNotice('أدخل اسماً واضحاً للمورد.');return;}
  setBusy(true);setNotice('');
  const slug=clean.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')+'-'+Date.now().toString(36);
  const result=selectedId
   ? await supabase!.from('suppliers').update({name:clean,delivery_service:service,updated_at:new Date().toISOString()}).eq('id',selectedId).select('id').maybeSingle()
   : await supabase!.from('suppliers').insert({name:clean,slug,delivery_service:service,is_active:true}).select('id').single();
  setBusy(false);
  if(result.error||!result.data){setNotice('لم يتم حفظ المورد. تحقق من الاسم والصلاحيات.');return;}
  const id=result.data.id;setEditingSupplier(false);setNotice('تم حفظ بيانات المورد.');await loadSuppliers(id);
 }
 async function toggleSupplier(){
  if(!selected)return;
  if(!window.confirm((selected.is_active?'إيقاف':'تفعيل')+' المورد '+selected.name+'؟ تغيير الحالة لا يخفي المنتجات المنشورة تلقائياً ولا يلغي الطلبات الحالية.'))return;
  setBusy(true);
  const {error}=await supabase!.from('suppliers').update({is_active:!selected.is_active,updated_at:new Date().toISOString()}).eq('id',selected.id);
  setBusy(false);if(error){setNotice('تعذر تغيير حالة المورد.');return;}setNotice('تم تحديث حالة المورد.');await loadSuppliers(selected.id);
 }
 async function saveRate(rate:Rate):Promise<boolean>{
  if(!selected)return false;
  const home=rate.home_fee_dzd===null?null:Number(rate.home_fee_dzd),office=rate.office_fee_dzd===null?null:Number(rate.office_fee_dzd);
  if((home!==null&&(!Number.isInteger(home)||home<0))||(office!==null&&(!Number.isInteger(office)||office<0))){setNotice('رسوم التوصيل يجب أن تكون أرقاماً صحيحة غير سالبة.');return false;}
  setBusy(true);setNotice('');
  const {data:existing,error:readError}=await supabase!.from('supplier_delivery_rates').select('wilaya').eq('supplier_id',selected.id).eq('wilaya',rate.wilaya);
  if(readError){setBusy(false);setNotice('تعذر قراءة سعر التوصيل قبل تحديثه.');return false;}
  const payload={supplier_id:selected.id,wilaya:rate.wilaya,home_fee_dzd:home,office_fee_dzd:office,delivery_days:rate.delivery_days?.trim()||null,is_available:rate.is_available,office_address:rate.office_address?.trim()||null,updated_at:new Date().toISOString()};
  const result=existing?.length
   ? await supabase!.from('supplier_delivery_rates').update(payload).eq('supplier_id',selected.id).eq('wilaya',rate.wilaya)
   : await supabase!.from('supplier_delivery_rates').insert(payload);
  setBusy(false);if(result.error){setNotice('لم يتم حفظ سعر الولاية. تحقق من البيانات.');return false;}
  setNotice('تم حفظ سعر توصيل '+rate.wilaya+' لهذا المورد فقط.');await loadDetails(selected.id);return true;
 }
 async function removeRate(wilaya:string){
  if(!selected||!window.confirm('حذف سعر توصيل '+wilaya+' لهذا المورد؟'))return;
  setBusy(true);const {error}=await supabase!.from('supplier_delivery_rates').delete().eq('supplier_id',selected.id).eq('wilaya',wilaya);setBusy(false);
  if(error){setNotice('تعذر حذف سعر الولاية.');return;}setNotice('تم حذف سعر الولاية.');await loadDetails(selected.id);
 }
 async function addRate(){
  if(!newWilaya){setNotice('اختر الولاية أولاً.');return;}
  if(newHome===''&&newOffice===''){setNotice('أدخل سعر التوصيل إلى المنزل أو المكتب على الأقل.');return;}
  const rate:Rate={wilaya:newWilaya,home_fee_dzd:newHome===''?null:Number(newHome),office_fee_dzd:newOffice===''?null:Number(newOffice),delivery_days:newDays,is_available:true,office_address:newOfficeAddress.trim()||null};
  const saved=await saveRate(rate);if(saved){setNewWilaya('');setNewHome('');setNewOffice('');setNewDays('');setNewOfficeAddress('');}
 }
 function selectSupplierImages(files:FileList|null){
  if(!files?.length)return;
  const accepted=Array.from(files).filter(file=>file.type.startsWith('image/'));
  const rejected=files.length-accepted.length;
  if(!accepted.length){setImageNotice('لم يتم العثور على ملفات صور صالحة. اختر صوراً بصيغ JPG أو PNG أو WEBP وغيرها.');return;}
  setPendingImages(current=>[...current,...accepted.map(file=>({file,productId:'',preview:URL.createObjectURL(file)}))]);
  setImageNotice(rejected?('تمت إضافة '+accepted.length+' صورة، وتجاهل '+rejected+' ملف غير صوري.'):'تمت إضافة '+accepted.length+' صورة. اختر المنتج المناسب لكل صورة ثم ارفعها.');
 }
 function removePendingImage(index:number){
  setPendingImages(current=>{const item=current[index];if(item)URL.revokeObjectURL(item.preview);return current.filter((_,i)=>i!==index);});
 }
 async function uploadMappedSupplierImages(){
  if(!pendingImages.length){setImageNotice('أضف الصور أولاً.');return;}
  if(pendingImages.some(item=>!item.productId)){setImageNotice('حدّد المنتج المناسب لكل صورة قبل الرفع.');return;}
  setImageBusy(true);setImageNotice('جارٍ رفع الصور وربطها بالمنتجات المحددة...');
  try{
   const {data:authData,error:authError}=await supabase!.auth.getSession();
   if(authError||!authData.session)throw new Error('انتهت جلسة الإدارة. سجّل الدخول مجدداً ثم أعد المحاولة.');
   if(!selected)throw new Error('اختر المورد أولاً ثم أعد رفع الصور.');
   const {data:supplier,error:supplierError}=await supabase!.from('suppliers').select('id,slug').eq('id',selected.id).single();
   if(supplierError||!supplier)throw new Error('تعذر العثور على سجل المورد المحدد.');
   const grouped=new Map<string,string[]>();
   for(let i=0;i<pendingImages.length;i++){
    const item=pendingImages[i];
    const product=supplierProducts.find(p=>p.id===item.productId);
    if(!product)throw new Error('تعذر تحديد المنتج لإحدى الصور. حدّث الصفحة وأعد الاختيار.');
    const safeName=item.file.name.replace(/[^a-zA-Z0-9._-]/g,'_').slice(-90)||'image';
    const objectPath='suppliers/'+supplier.slug+'/'+product.supplier_product_code+'/'+Date.now()+'-'+i+'-'+safeName;
    const {error:uploadError}=await supabase!.storage.from('store-images').upload(objectPath,item.file,{contentType:item.file.type||'application/octet-stream',upsert:false,cacheControl:'31536000'});
    if(uploadError)throw new Error('تعذر رفع "'+item.file.name+'": '+uploadError.message);
    const {data:publicData}=supabase!.storage.from('store-images').getPublicUrl(objectPath);
    if(!publicData?.publicUrl)throw new Error('تعذر إنشاء رابط الصورة "'+item.file.name+'".');
    grouped.set(product.id,[...(grouped.get(product.id)||[]),publicData.publicUrl]);
   }
   for(const [productId,newUrls] of grouped){
    const {data:product,error:readError}=await supabase!.from('products').select('id,image_urls,supplier_id').eq('id',productId).maybeSingle();
    if(readError)throw new Error('تم رفع الصور لكن تعذرت قراءة بيانات المنتج: '+readError.message);
    if(!product||product.supplier_id!==supplier.id)throw new Error('تم رفع الصور لكن المنتج المحدد لا ينتمي إلى هذا المورد. أعد تحميل قائمة المنتجات ثم حاول مجدداً.');
    const existing=Array.isArray(product.image_urls)?product.image_urls.filter((url:string)=>typeof url==='string'):[];
    const merged=[...existing,...newUrls.filter(url=>!existing.includes(url))];
    const {data:updated,error:updateError}=await supabase!.from('products').update({image_urls:merged}).eq('id',productId).select('id,image_urls').maybeSingle();
    if(updateError)throw new Error('تم رفع الصور لكن قاعدة البيانات رفضت ربطها: '+updateError.message);
    if(!updated)throw new Error('تم رفع الصور لكن لم يتم تحديث سجل المنتج. تحقق من صلاحية حساب الإدارة ثم أعد المحاولة؛ لم يتم حذف الصور المرفوعة.');
   }
   pendingImages.forEach(item=>URL.revokeObjectURL(item.preview));setPendingImages([]);
   setImageNotice('تم رفع وربط '+pendingImages.length+' صورة بالمنتجات التي اخترتها. لم يتم نشر أو تغيير حالة أي منتج.');
   await loadDetails(selectedId);
  }catch(error){setImageNotice(error instanceof Error?error.message:'حدث خطأ أثناء رفع الصور.');}
  finally{setImageBusy(false);}
 }
 async function assignProduct(p:SupplierProduct,code:string,cost:string,margin:string,stock:string){
  if(!selected)return;const c=Number(cost),m=Number(margin);
  const quantity=stock.trim()===''?null:Number(stock);if(!code.trim()||!Number.isFinite(c)||c<=0||!Number.isFinite(m)||m<0||(quantity!==null&&(!Number.isInteger(quantity)||quantity<0))){setNotice('أدخل رمز المورد وتكلفة الجملة والربح والمخزون بشكل صحيح.');return;}
  setBusy(true);
  const {error}=await supabase!.from('products').update({supplier_id:selected.id,supplier_fulfilled:true,supplier_product_code:code.trim(),supplier_cost_dzd:c,supplier_margin_dzd:m,supplier_stock_quantity:quantity,price_dzd:c+m,stock_quantity:0,product_type:'own'}).eq('id',p.id);
  setBusy(false);if(error){setNotice('تعذر ربط المنتج بالمورد.');return;}setNotice('تم ربط المنتج بالمورد وتحديث سعره إلى '+formatPrice(c+m)+'.');await loadDetails(selected.id);
 }
 async function unlinkProduct(p:SupplierProduct){
  if(!window.confirm('فصل المنتج عن المورد؟ ستبقى بيانات سعره ورمزه محفوظة كمنتج غير مرتبط.'))return;
  setBusy(true);const {error}=await supabase!.from('products').update({supplier_id:null,supplier_fulfilled:false,supplier_stock_quantity:null}).eq('id',p.id);setBusy(false);
  if(error){setNotice('تعذر فصل المنتج.');return;}setNotice('تم فصل المنتج عن المورد.');await loadDetails(selectedId);
 }
 return <section className="admin-panel supplier-management" dir="rtl">
  <div className="supplier-manager-head"><div><span className="eyebrow">SUPPLIER OPERATIONS</span><h2>إدارة الموردين</h2><p className="panel-subtitle">بيانات الموردين وتكاليفهم وتوصيلهم وطلبات منتجاتهم — داخل لوحة الإدارة فقط.</p></div><button className="primary-button" type="button" onClick={startCreate}>＋ إضافة مورد</button></div>
  {notice&&<p className="admin-notice">{notice}</p>}
  <div className="supplier-manager-layout">
   <aside className="supplier-list"><h3>الموردون ({suppliers.length})</h3>{suppliers.map(s=><button type="button" key={s.id} className={selectedId===s.id?'active':''} onClick={()=>{setEditingSupplier(false);setSelectedId(s.id);setActiveSection('products');}}><strong>{s.name}</strong><small>{s.delivery_service} · {s.is_active?'نشط':'متوقف'}</small></button>)}{!suppliers.length&&<p className="state">لا يوجد موردون مسجلون.</p>}</aside>
   <div className="supplier-workspace">
    {editingSupplier?<section className="supplier-section"><h3>{selectedId?'تعديل بيانات المورد':'إضافة مورد جديد'}</h3><label>اسم المورد<input value={name} onChange={e=>setName(e.target.value)} maxLength={120} placeholder="مثال: مورد جديد"/></label><label>خدمة التوصيل<input value={service} onChange={e=>setService(e.target.value)} maxLength={80} placeholder="Express"/></label><div className="supplier-actions"><button className="primary-button" type="button" disabled={busy} onClick={()=>void saveSupplier()}>حفظ المورد</button><button className="secondary-button" type="button" onClick={()=>setEditingSupplier(false)}>إلغاء</button></div></section>
    :selected?<>
     <section className="supplier-section"><div className="supplier-section-head"><div><h3>{selected.name}</h3><p>{selected.delivery_service} · {selected.is_active?'مورد نشط':'مورد متوقف'} · {supplierProducts.length} منتج · {supplierOrders.length} طلب</p></div><div className="supplier-actions"><button type="button" className="secondary-button" onClick={startEdit}>تعديل</button><button type="button" className="secondary-button" disabled={busy} onClick={()=>void toggleSupplier()}>{selected.is_active?'إيقاف المورد':'تفعيل المورد'}</button><button type="button" className="secondary-button" onClick={()=>void loadDetails(selected.id)}>تحديث</button></div></div></section>
     <nav className="supplier-detail-tabs" aria-label="أقسام المورد">
      <button type="button" className={activeSection==='products'?'active':''} onClick={()=>setActiveSection('products')}>المنتجات <span>{supplierProducts.length}</span></button>
      <button type="button" className={activeSection==='delivery'?'active':''} onClick={()=>setActiveSection('delivery')}>التوصيل <span>{rates.length}</span></button>
      <button type="button" className={activeSection==='orders'?'active':''} onClick={()=>setActiveSection('orders')}>الطلبات <span>{supplierOrders.length}</span></button>
     </nav>
     {activeSection==='products'&&<>
      {<section className="supplier-section"><h3>صور منتجات {selected.name}</h3><p className="panel-subtitle">كل صورة تُربط بمنتج من هذا المورد فقط. اختر الصور، عيّن المنتج لكل صورة، ثم ارفعها.</p><label className="supplier-image-picker">اختيار صور من الجهاز<input type="file" accept="image/*" multiple disabled={imageBusy} onChange={e=>{selectSupplierImages(e.target.files);e.currentTarget.value='';}}/></label>{pendingImages.length>0&&<><p className="panel-subtitle">الصور المختارة: {pendingImages.length} — حدّد المنتج لكل صورة:</p><div className="supplier-image-review">{pendingImages.map((item,index)=><article className="supplier-image-review-card" key={item.preview}><img src={item.preview} alt={item.file.name}/><div><strong>{item.file.name}</strong><small>{Math.round(item.file.size/1024)} KB</small><label>المنتج التابع له الصورة<select value={item.productId} disabled={imageBusy} onChange={e=>setPendingImages(current=>current.map((x,i)=>i===index?{...x,productId:e.target.value}:x))}><option value="">اختر منتجاً من {selected.name}</option>{supplierProducts.map(p=><option key={p.id} value={p.id}>{p.name_ar} · {p.supplier_product_code||'بدون رمز'}</option>)}</select></label><button type="button" className="secondary-button" disabled={imageBusy} onClick={()=>removePendingImage(index)}>إزالة الصورة</button></div></article>)}</div><div className="supplier-actions"><button type="button" className="primary-button" disabled={imageBusy||pendingImages.some(x=>!x.productId)} onClick={()=>void uploadMappedSupplierImages()}>{imageBusy?'جارٍ الرفع...':'رفع الصور وربطها بالمنتجات'}</button><button type="button" className="secondary-button" disabled={imageBusy} onClick={()=>{pendingImages.forEach(x=>URL.revokeObjectURL(x.preview));setPendingImages([]);}}>إلغاء الصور المختارة</button></div></>}{imageBusy&&<p>يرجى إبقاء الصفحة مفتوحة حتى انتهاء الرفع...</p>}{imageNotice&&<p className="admin-notice">{imageNotice}</p>}</section>
      <section className="supplier-section"><div className="supplier-section-head"><div><h3>منتجات {selected.name}</h3><p>لا تظهر بيانات التكلفة والربح ورمز المورد للزبائن.</p></div></div><div className="supplier-products">{supplierProducts.map(p=><SupplierProductRow key={p.id} product={p} busy={busy} onSave={(code,cost,margin,stock)=>void assignProduct(p,code,cost,margin,stock)} onUnlink={()=>void unlinkProduct(p)}/>)}</div>{!supplierProducts.length&&<p className="state">لا توجد منتجات مرتبطة بهذا المورد بعد.</p>}</section>
      <section className="supplier-section"><h3>ربط منتج موجود بـ {selected.name}</h3><p>تظهر هنا المنتجات غير المرتبطة بأي مورد فقط.</p><div className="supplier-unlinked">{products.filter(p=>!p.supplier_id&&p.supplier_fulfilled&&p.product_type==='own').map(p=><SupplierProductRow key={p.id} product={p} busy={busy} onSave={(code,cost,margin,stock)=>void assignProduct(p,code,cost,margin,stock)} compact/>)}{!products.some(p=>!p.supplier_id&&p.supplier_fulfilled&&p.product_type==='own')&&<p className="state">لا توجد منتجات غير مرتبطة حالياً.</p>}</div></section>
     </>}
     {activeSection==='delivery'&&<section className="supplier-section"><div className="supplier-section-head"><div><h3>جدول توصيل {selected.name}</h3><p>هذه التعريفات خاصة بهذا المورد وحده ولا تختلط بتعريفات الموردين الآخرين أو توصيل منتجات المتجر الخاصة.</p></div></div>
      <div className="supplier-rate-add"><label>الولاية<select value={newWilaya} onChange={e=>setNewWilaya(e.target.value)}><option value="">اختر الولاية</option>{wilayas.filter(w=>!rates.some(r=>r.wilaya===w)).map(w=><option key={w}>{w}</option>)}</select></label><label>توصيل المنزل (دج)<input inputMode="numeric" type="number" min="0" value={newHome} onChange={e=>setNewHome(e.target.value)}/></label><label>توصيل المكتب (دج)<input inputMode="numeric" type="number" min="0" value={newOffice} onChange={e=>setNewOffice(e.target.value)}/></label><label>مدة التوصيل<input value={newDays} onChange={e=>setNewDays(e.target.value)} placeholder="2-4 أيام"/></label><label className="supplier-rate-address">عنوان مكتب التوصيل<input value={newOfficeAddress} onChange={e=>setNewOfficeAddress(e.target.value)} placeholder="عنوان المكتب لدى هذا المورد"/></label><button type="button" className="primary-button" disabled={busy} onClick={()=>void addRate()}>إضافة ولاية</button></div>
      <div className="supplier-rate-list">{rates.map((r,i)=><SupplierRateRow key={r.wilaya+'-'+i} rate={r} busy={busy} onSave={saveRate} onDelete={()=>void removeRate(r.wilaya)}/>)}</div>
      {!rates.length&&<p className="state">لا توجد تعريفات توصيل لهذا المورد. أضف الولايات وأسعارها.</p>}
     </section>}
     {activeSection==='orders'&&<section className="supplier-section"><div className="supplier-section-head"><div><h3>طلبات {selected.name}</h3><p>طلبات المنتجات المرتبطة بهذا المورد فقط. لا تظهر هنا طلبات الموردين الآخرين أو منتجات البركة الخاصة.</p></div></div>{supplierOrders.length?<div className="supplier-order-list">{supplierOrders.map(o=><article key={o.id}><strong>#{o.order_number} · {o.customer_name}</strong><span>{o.product_name||'منتج المورد'} · {o.quantity} قطعة · {formatPrice(o.total_price_dzd)}</span><span>{o.wilaya} · {o.customer_phone}</span><small>رمز المنتج لدى المورد: {o.supplier_product_code||'—'} · تكلفة الجملة: {o.supplier_cost_dzd==null?'—':formatPrice(o.supplier_cost_dzd)} · هامش المتجر: {o.supplier_margin_dzd==null?'—':formatPrice(o.supplier_margin_dzd)}</small><b>{({pending:'قيد الانتظار',confirmed:'مؤكد',shipped:'تم الشحن',delivered:'تم التسليم',cancelled:'ملغي'} as Record<string,string>)[o.status]??o.status}</b></article>)}</div>:<p className="state">لا توجد طلبات لهذا المورد حتى الآن.</p>}</section>}
    </>:<p className="state">اختر مورداً أو أضف مورداً جديداً للبدء.</p>}
   </div>
  </div>
 </section>;
}
function SupplierProductRow({product:p,busy,onSave,onUnlink,compact=false}:{product:SupplierProduct;busy:boolean;onSave:(code:string,cost:string,margin:string,stock:string)=>void;onUnlink?:()=>void;compact?:boolean}){
 const [code,setCode]=useState(p.supplier_product_code??'');const [cost,setCost]=useState(p.supplier_cost_dzd==null?'':String(p.supplier_cost_dzd));const [margin,setMargin]=useState(p.supplier_margin_dzd==null?'':String(p.supplier_margin_dzd));const [stock,setStock]=useState(p.supplier_stock_quantity==null?'':String(p.supplier_stock_quantity));
 return <article className="supplier-product-row"><div className="supplier-product-title"><strong>{p.name_ar}</strong><small>{p.is_published?'منشور':'مسودة'} · سعر البيع الحالي {formatPrice(p.price_dzd)}</small></div><label>رمز المورد<input value={code} onChange={e=>setCode(e.target.value)} placeholder="SKU"/></label><label>سعر الجملة<input type="number" min="1" value={cost} onChange={e=>setCost(e.target.value)}/></label><label>ربح المتجر<input type="number" min="0" value={margin} onChange={e=>setMargin(e.target.value)}/></label><label>مخزون المورد<input type="number" min="0" value={stock} onChange={e=>setStock(e.target.value)} placeholder="غير معروف"/></label><div className="supplier-product-actions"><strong>سعر البيع: {cost!==''&&margin!==''?formatPrice(Number(cost)+Number(margin)):'—'}</strong><button type="button" className="primary-button" disabled={busy} onClick={()=>onSave(code,cost,margin,stock)}>حفظ وربط</button>{onUnlink&&!compact&&<button type="button" className="secondary-button" disabled={busy} onClick={onUnlink}>فصل المورد</button>}</div></article>;
}
function SupplierRateRow({rate,busy,onSave,onDelete}:{rate:Rate;busy:boolean;onSave:(rate:Rate)=>Promise<boolean>;onDelete:()=>void}){
 const [home,setHome]=useState(rate.home_fee_dzd==null?'':String(rate.home_fee_dzd));const [office,setOffice]=useState(rate.office_fee_dzd==null?'':String(rate.office_fee_dzd));const [days,setDays]=useState(rate.delivery_days??'');const [available,setAvailable]=useState(rate.is_available);const [officeAddress,setOfficeAddress]=useState(rate.office_address??'');
 useEffect(()=>{setHome(rate.home_fee_dzd==null?'':String(rate.home_fee_dzd));setOffice(rate.office_fee_dzd==null?'':String(rate.office_fee_dzd));setDays(rate.delivery_days??'');setAvailable(rate.is_available);setOfficeAddress(rate.office_address??'');},[rate.home_fee_dzd,rate.office_fee_dzd,rate.delivery_days,rate.is_available,rate.office_address]);
 return <article className="supplier-rate-row"><strong>{rate.wilaya}</strong><label>منزل<input type="number" min="0" value={home} onChange={e=>setHome(e.target.value)}/></label><label>مكتب<input type="number" min="0" value={office} onChange={e=>setOffice(e.target.value)}/></label><label>المدة<input value={days} onChange={e=>setDays(e.target.value)} placeholder="—"/></label><label className="supplier-rate-address">عنوان المكتب<input value={officeAddress} onChange={e=>setOfficeAddress(e.target.value)} placeholder="عنوان المكتب"/></label><label className="supplier-rate-available"><input type="checkbox" checked={available} onChange={e=>setAvailable(e.target.checked)}/>متاح</label><div><button type="button" className="secondary-button" disabled={busy} onClick={()=>void onSave({...rate,home_fee_dzd:home===''?null:Number(home),office_fee_dzd:office===''?null:Number(office),delivery_days:days,is_available:available,office_address:officeAddress})}>حفظ</button><button type="button" className="delete-product-button" disabled={busy} onClick={onDelete}>حذف</button></div></article>;
}
