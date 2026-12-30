export type SimilarQuestionRecord<T> = { question:string; item:T };
export type SimilarQuestionGroup<T> = { question:string; items:T[]; similarity:number };
export function normalizeQuestionForGrouping(value:string):string;
export function groupSimilarQuestions<T>(records:SimilarQuestionRecord<T>[], threshold?:number):SimilarQuestionGroup<T>[];
export function cleanLearningQuestion(value:string):string;
