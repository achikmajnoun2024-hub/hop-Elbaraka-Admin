const stopWords = new Set([
  'انا','انت','انتم','هو','هي','هذا','هذه','هذي','ذلك','لي','من','في','على','عن','الى','هل','واش','وش','يا','و','او','ب','ل','ال','ما','ماذا','كيف','عندي','عندكم','نحب','حاب','اريد','اراه','من فضلك','لو سمحت','please','the','a','an','is','are','do','does','i','you','we','it','to','for','of','and','or','my','your'
]);
const aliases = new Map();
function alias(words, canonical) { for (const word of words.split(' ')) aliases.set(normalizeQuestionForGrouping(word), canonical); }
alias('وقتاش متى امتى شحال قداه مدة وقت وقتها تاخذ', 'time');
alias('يوصل توصيل توصل وصل يوصلني يوصلولي دليفري دليفريه livraison delivery shipping ship', 'delivery');
alias('سلعة منتج المنتجات بضاعة حاجة article product item', 'product');
alias('تأخر متأخر تأخرت يتأخر retard late delayed delay', 'delay');
alias('سعر ثمن سوم بشحال بكم price prix', 'price');
alias('كاين متوفر موجود توفر disponible available availability', 'available');
alias('طلب كوموند commande order', 'order');
alias('نلغي الغاء الغاءه annuler annulation cancel cancellation', 'cancel');
alias('نرجع ارجاع استرجاع تبديل استبدال retour refund return exchange', 'return');
alias('كيفاش كيف طريقة methode method', 'method');
alias('وين اين فين مكان location address adresse', 'location');
alias('دفع نخلص خلاص paiement payment pay', 'payment');
alias('نهار ايام يوم jours days jour', 'day');

export function cleanLearningQuestion(value) {
  return String(value ?? '').replace(/^سؤال لم يفهمه المساعد \\(مراجعة المعرفة\\):\\s*/,'').trim();
}

export function normalizeQuestionForGrouping(value) {
  return String(value ?? '').toLocaleLowerCase('ar').normalize('NFKC').normalize('NFD')
    .replace(/[\u064B-\u065F\u0670]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي')
    .replace(/[ة]/g, 'ه').replace(/[ـ]/g, '').replace(/[’']/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();
}
function tokens(question) {
  return [...new Set(normalizeQuestionForGrouping(question).split(' ')
    .map(word => word.startsWith('لل') ? word.slice(2) : word.startsWith('ال') ? word.slice(2) : word)
    .filter(word => word.length > 1 && !stopWords.has(word))
    .map(word => aliases.get(word) ?? word))];
}
function similarity(a, b) {
  const aa = new Set(a), bb = new Set(b);
  let shared = 0;
  for (const token of aa) if (bb.has(token)) shared++;
  return { shared, score: (2 * shared) / (aa.size + bb.size || 1) };
}
export function groupSimilarQuestions(records, threshold = 0.62) {
  const groups = [];
  for (const record of records) {
    const question = String(record.question ?? '').trim();
    const normalized = normalizeQuestionForGrouping(question);
    if (!normalized) continue;
    const currentTokens = tokens(question);
    let best = null, bestScore = 0;
    for (const group of groups) {
      if (group.normalized === normalized) { best = group; bestScore = 1; break; }
      const match = similarity(currentTokens, group.tokens);
      if (match.shared >= 2 && match.score >= threshold && match.score > bestScore) {
        best = group; bestScore = match.score;
      }
    }
    if (best) {
      best.items.push(record.item);
      best.similarity = Math.max(best.similarity, bestScore);
    } else {
      groups.push({ question, normalized, tokens: currentTokens, items: [record.item], similarity: 1 });
    }
  }
  return groups.map(({question,items,similarity:score})=>({question,items,similarity:score}))
    .sort((a,b)=>b.items.length-a.items.length);
}
