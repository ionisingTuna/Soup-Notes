export type Model={id:string;rev:string;dir:string;sizes:number[];chunks:number[]};
export const tiers:Record<'standard'|'strong',{label:string;models:Model[]}>;
export const files:string[];
export const modelUrl:(model:Model,file:string)=>string;
