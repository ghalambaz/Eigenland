export type FeeState = 'Hamburg' | 'Niedersachsen' | 'Schleswig-Holstein';
export interface FinanceInput { applicants:number; netPerPerson:number[]; savings:number; otherLoans:number; houses:number; attached:boolean; houseSize:number; plotSize:number; basement:boolean; garage:boolean; flatRoof:boolean; }
export interface CostOptions { basement:number; garage:number; plantedFlatRoof:number; buildingAttached:number; buildingSeparate:number; }
export const DEFAULT_OPTIONS:CostOptions={basement:80000,garage:25000,plantedFlatRoof:15000,buildingAttached:3000,buildingSeparate:3500};
export const FEE_RATES:Record<FeeState,number>={Hamburg:.1107,Niedersachsen:.1057,'Schleswig-Holstein':.1207};
export const money=(n:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'EUR',maximumFractionDigits:0}).format(n);
export function calculate(input:FinanceInput, officialValue:number, state:FeeState, options:CostOptions=DEFAULT_OPTIONS){
 const householdNet=input.netPerPerson.slice(0,input.applicants).reduce((a,b)=>a+(Number(b)||0),0);
 const maxPayment=Math.max(0,householdNet*.35-input.otherLoans);
 const loan=maxPayment*12/.062;
 const budget=loan+input.savings;
 const land=input.plotSize*officialValue*1.3;
 const landWithFees=land*(1+FEE_RATES[state]);
 const house=input.houseSize*(input.attached?options.buildingAttached:options.buildingSeparate)*input.houses;
 const extras=(input.basement?options.basement*input.houses:0)+(input.garage?options.garage*input.houses:0)+(input.flatRoof?options.plantedFlatRoof*input.houses:0);
 const total=landWithFees+house*1.25+30000+extras;
 return {householdNet,maxPayment,loan,budget,land,landWithFees,house,extras,total,missing:Math.max(0,total-budget),priceScore:Math.min(100,Math.round(budget/total*100))};
}
export function normalizeWeights(weights:number[],changedIndex:number,value:number){const next=[...weights];next[changedIndex]=Math.max(0,Math.min(100,value));const rest=next.reduce((s,n,i)=>i===changedIndex?s:s+n,0);if(rest===0){next.forEach((_,i)=>{if(i!==changedIndex)next[i]=(100-next[changedIndex])/(next.length-1)});}else{next.forEach((n,i)=>{if(i!==changedIndex)next[i]=n/rest*(100-next[changedIndex])});}return next.map(n=>Math.round(n*10)/10);}
