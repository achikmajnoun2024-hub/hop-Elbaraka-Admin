export type ProductCategoryOption={id:string;slug:string;name_ar:string};
export function classifyProductCategory(value:string,categories?:ProductCategoryOption[]):string|null;
export function createCategorySlug(value:string,suffix?:string):string;
