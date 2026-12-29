const RULES=[
{slug:'phones-electronics',words:['هاتف','موبايل','تابلت','الكترون','إلكترون','كاميرا']},
{slug:'phone-accessories',words:['غطاء','كفر','حافظة','حامي شاشة','حماية الشاشة','حامل هاتف','accessoire']},
{slug:'charging-cables',words:['شاحن','شحن','كابل','كيبل','سلك','usb','type c','تايب سي','power bank','باور بانك']},
{slug:'audio-headphones',words:['سماعة','سماعات','هيدفون','ايربودز','بلوتوث','مكبر صوت','سبيكر','speaker','headphone']},
{slug:'watches',words:['ساعة','ساعات','watch','smartwatch']},
{slug:'car-accessories',words:['سيارة','سيارات','car','auto','نفاخ','منفاخ']},
{slug:'home-lighting',words:['مصباح','إضاءة','اضاءة','منزل','مطبخ','لمبة','led']},
{slug:'personal-care',words:['عناية','حلاقة','شعر','بشرة','تجميل','فرشاة']}
];
export function classifyProductCategory(value,categories=[]){
 const text=String(value||'').toLocaleLowerCase().normalize('NFKC').replace(/[أإآ]/g,'ا');
 const rule=RULES.find(item=>item.words.some(word=>text.includes(String(word).toLocaleLowerCase().normalize('NFKC').replace(/[أإآ]/g,'ا'))));
 return categories.find(c=>c.slug===(rule?.slug??'other'))?.id??null;
}
