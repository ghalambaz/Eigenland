// Pure calculation, no UI. All results are for ONE house and ONE household:
// each house belongs to one household with its own loan.

export interface Finance {
  applicants: number; netPerPerson: number[]; savings: number; otherLoans: number; estimated: boolean;
  houses: number; attached: boolean; houseSize: number; plotSize: number;
  basement: boolean; garage: boolean; flatRoof: boolean;
}

export interface Values {
  interest: number; repayment: number; maxPaymentPercent: number;
  buildingAttached: number; buildingSeparate: number; basement: number; garage: number; plantedFlatRoof: number;
  landMarketFactor: number; sideCostsPercent: number; outsideWork: number;
}

export const DEFAULT_VALUES: Values = {
  interest: 4.2, repayment: 2, maxPaymentPercent: 35,
  buildingAttached: 3000, buildingSeparate: 3500, basement: 80000, garage: 25000, plantedFlatRoof: 15000,
  landMarketFactor: 1.3, sideCostsPercent: 25, outsideWork: 30000,
};

export const DEFAULT_FINANCE: Finance = {
  applicants: 2, netPerPerson: [0, 0], savings: 0, otherLoans: 0, estimated: false,
  houses: 2, attached: true, houseSize: 130, plotSize: 350, basement: false, garage: false, flatRoof: false,
};

// Grunderwerbsteuer in percent, checked 29 Dec 2026.
export const PURCHASE_TAX: Record<string, number> = {
  'Baden-Württemberg': 5, Bayern: 3.5, Berlin: 6, Brandenburg: 6.5, Bremen: 5.5, Hamburg: 5.5, Hessen: 6,
  'Mecklenburg-Vorpommern': 6, Niedersachsen: 5, 'Nordrhein-Westfalen': 6.5, 'Rheinland-Pfalz': 5, Saarland: 6.5,
  Sachsen: 5.5, 'Sachsen-Anhalt': 5, 'Schleswig-Holstein': 6.5, Thüringen: 5,
};
export const NOTARY_PERCENT = 2;
export const BROKER_PERCENT = 3.57;
export const feePercent = (state: string) => PURCHASE_TAX[state] + NOTARY_PERCENT + BROKER_PERCENT;

export const money = (n: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n);

export function budgetOf(f: Finance, v: Values) {
  const householdNet = f.netPerPerson.slice(0, f.applicants).reduce((sum, n) => sum + (n || 0), 0);
  const maxPayment = Math.max(0, (householdNet * v.maxPaymentPercent) / 100 - f.otherLoans);
  const loan = (maxPayment * 12) / ((v.interest + v.repayment) / 100);
  return { householdNet, maxPayment, loan, budget: loan + f.savings };
}

// Everything except the land. It is the same in every area.
export function buildingCost(f: Finance, v: Values) {
  const house = f.houseSize * (f.attached ? v.buildingAttached : v.buildingSeparate);
  const sideCosts = (house * v.sideCostsPercent) / 100;
  const extras = (f.basement ? v.basement : 0) + (f.garage ? v.garage : 0) + (f.flatRoof ? v.plantedFlatRoof : 0);
  return { house, sideCosts, extras, outsideWork: v.outsideWork, sum: house + sideCosts + extras + v.outsideWork };
}

// Total cost = landFactor × land value + building cost. The map uses the same
// factor to color thousands of zones, so map and panel always agree.
export const landFactor = (f: Finance, v: Values, state: string) =>
  f.plotSize * v.landMarketFactor * (1 + feePercent(state) / 100);

export function calculate(f: Finance, v: Values, landValue: number, state: string) {
  const money = budgetOf(f, v);
  const building = buildingCost(f, v);
  const land = f.plotSize * landValue * v.landMarketFactor;
  const landWithFees = landFactor(f, v, state) * landValue;
  const total = landWithFees + building.sum;
  return {
    ...money, ...building, land, fees: landWithFees - land, total,
    missing: Math.max(0, total - money.budget),
    priceScore: Math.min(100, Math.round((money.budget / total) * 100)),
  };
}

// Change one weight and spread the rest, so the sum stays 100.
export function changeWeight(weights: number[], index: number, value: number) {
  const rest = weights.reduce((sum, n, i) => (i === index ? sum : sum + n), 0);
  return weights.map((n, i) =>
    i === index ? value : rest === 0 ? (100 - value) / (weights.length - 1) : (n / rest) * (100 - value));
}
