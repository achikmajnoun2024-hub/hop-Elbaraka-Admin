import { normalizeQuestionForGrouping } from './knowledgeGrouping.js';

const stop = new Set(['انا','انت','هو','هي','هذا','هذه','هذي','من','في','على','عن','الى','هل','واش','وش','يا','و','او','ما','كيف','عندي','عندكم','نحب','حاب','اريد','please','the','is','are','do','you','for','and']);
const synonymGroups = [
  ['وقتاش','متى','امتى','شحال','قداه','مدة','تاخذ','time'],
  ['يوصل','توصل','التوصيل','توصيل','دليفري','livraison','delivery','shipping'],
  ['سلعة','سلعه','منتج','المنتج','product'],
  ['السعر','سعر','ثمن','بشحال','price','prix'],
  ['متوفر','كاين','موجود','disponible','available']
];
const synonymMap = new Map(synonymGroups.flatMap(group=>group.slice(0,-1).map(word=>[normalizeQuestionForGrouping(word),group[group.length-1]])));
function words(value) {
  return [...new Set(normalizeQuestionForGrouping(value).split(' ')
    .map(word => word.startsWith('ال') ? word.slice(2) : word)
    .filter(word => word.length > 1 && !stop.has(word))
    .map(word=>synonymMap.get(word)??word))];
}
function score(a,b) {
  const aa=new Set(words(a)), bb=new Set(words(b));
  let common=0; for(const word of aa) if(bb.has(word)) common++;
  return {common,value:(2*common)/(aa.size+bb.size||1)};
}
export function suggestKnowledgeDraft(question, knowledge, products) {
  const normalized=normalizeQuestionForGrouping(question);
  if(!normalized) return {kind:'none',reason:'السؤال فارغ.'};
  let best=null,bestScore=0;
  for(const entry of knowledge.filter(item=>item.is_active)) {
    for(const pattern of [entry.title,...(entry.question_patterns??[])]) {
      const match=score(question,pattern);
      if(match.common>=2 && match.value>bestScore) {best=entry;bestScore=match.value;}
    }
  }
  if(best && bestScore>=0.68) {
    return {kind:'knowledge',title:best.title,category:best.category,question_patterns:question,answer:best.answer,source:best.title,confidence:bestScore};
  }
  const candidates=products.filter(p=>p.is_published && p.product_type==='own' && p.stock_quantity>0)
    .map(p=>({product:p,match:score(question,p.name_ar+' '+(p.description_ar??''))}))
    .filter(x=>x.match.common>=1 && x.match.value>=0.22)
    .sort((a,b)=>b.match.value-a.match.value);
  if(candidates.length===1 || (candidates.length>1 && candidates[0].match.value-candidates[1].match.value>=0.18)) {
    const p=candidates[0].product;
    return {kind:'product',title:'معلومات حول '+p.name_ar,category:'المنتجات',question_patterns:question,
      answer:'بالنسبة إلى '+p.name_ar+': السعر '+new Intl.NumberFormat('ar-DZ',{maximumFractionDigits:0}).format(p.price_dzd)+' دج شامل التوصيل. '+(p.stock_quantity>0?'المنتج متوفر حالياً.':'المنتج غير متوفر حالياً.')+(p.description_ar?'\\nتفاصيل المنتج: '+p.description_ar:''),
      source:p.name_ar,confidence:candidates[0].match.value};
  }
  return {kind:'manual',title:question.slice(0,180),category:'general',question_patterns:question,answer:'',
    reason:candidates.length>1?'وجدت أكثر من منتج محتمل؛ يلزم تحديد المنتج الصحيح.':'لم أجد معرفة معتمدة أو منتجاً مطابقاً بدرجة كافية. لا توجد إجابة تلقائية موثوقة.'};
}
