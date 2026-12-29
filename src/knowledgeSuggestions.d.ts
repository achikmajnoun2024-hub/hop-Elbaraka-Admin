import type { Product } from './lib/supabase';
export type KnowledgeSuggestion = {kind:'knowledge'|'product'|'manual';title:string;category:string;question_patterns:string;answer:string;source?:string;confidence?:number;reason?:string};
export function suggestKnowledgeDraft(question:string,knowledge:{title:string;category:string;question_patterns:string[];answer:string;is_active:boolean}[],products:Product[]):KnowledgeSuggestion;
