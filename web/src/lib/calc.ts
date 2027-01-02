import { language, rtlNumber, type Language } from './i18n';
import { metres } from './shape';

// Pure calculation, no UI. There is one house per family. The results are for
// all houses in YOUR loan: 1 house if each family has its own loan, or 2-3
// houses if families take one loan together. Budget and cost always cover the
// same families, so they can be compared.

export interface Family { applicants: number; netPerPerson: number[]; savings: number; otherLoans: number }

// An offer from a bank. null = not entered: the default from Admin → General values is used.
export interface Offer {
  on: boolean; total: number;
  old: boolean; // from an earlier year: calculate again with the interest of today
  government: number | null; // the part from KfW, inside the total
  interest: number | null; governmentInterest: number | null; repayment: number | null; // percent per year
  freeMonths: number | null; // months without repayment while the house is built
}

export interface Finance {
  families: Family[]; // always 3; the first one is yours
  loanFamilies: number; // how many families share your loan: 1 = only yours
  estimated: boolean;
  houses: number; attached: boolean; houseSize: number; plotSize: number;
  basement: boolean; garage: boolean; flatRoof: boolean;
  heatPump: boolean; solar: boolean; workshop: boolean;
  weights: number[]; // area score: land price, transport, supermarkets, culture, quiet; the sum is 100
  workshopTools: number; // € for foundation, power and machines of the workshop
  offer: Offer;
  language: Language; // the language of the screens, saved for each user
  places: SavedPlace[]; // "How do I get there?": the own places of the user, at most 10
  mainPlace: SavedPlace | null; // destination at the top of a place, null = Hauptbahnhof
  walkMinutes: number; // the window "Within n min on foot", 1 to 30
  landPrices: LandPrice[]; // own prices for places without an official land value, at most 100
  savedPoints: SavedPlace[]; // places the user keeps (stars on the map), private, at most 100
}

// value = € per m², date = ISO day on which it was typed.
export interface LandPrice { lng: number; lat: number; value: number; date: string }
export const MAX_PRICES = 100;
export const today = () => { const now = new Date(); return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
// The nearest own price up to 1 km from the place.
export function ownPrice(prices: LandPrice[], lng: number, lat: number) {
  const near = prices.map(price => ({ price, distance: metres([lng, lat], [price.lng, price.lat]) })).filter(p => p.distance <= 1000);
  return near.sort((a, b) => a.distance - b.distance)[0] ?? null;
}

export interface SavedPlace { name: string; lng: number; lat: number } // name '' = a point on the map
export const MAX_SAVED = 100;
// The saved place at this point (up to 30 m away).
export const savedAt = (saved: SavedPlace[], lng: number, lat: number) => saved.find(p => metres([lng, lat], [p.lng, p.lat]) <= 30);
// Unchanged names of these places are translated on the screen.
export const DEFAULT_PLACES: SavedPlace[] = [
  { name: 'City center (Rathaus)', lat: 53.55049, lng: 9.99472 },
  { name: 'Central station (Hamburg Hbf)', lat: 53.55249, lng: 10.00694 },
  { name: 'Airport', lat: 53.63249, lng: 10.0067 },
];

export interface Values {
  interest: number; repayment: number; maxPaymentPercent: number;
  oldInterest: number; governmentLoan: number; governmentInterest: number; freeMonths: number;
  buildingAttached: number; buildingSeparate: number; basement: number; garage: number; plantedFlatRoof: number;
  heatPump: number; solar: number; workshop: number;
  landMarketFactor: number; sideCostsPercent: number; outsideWork: number;
}

export const DEFAULT_VALUES: Values = {
  interest: 4.2, repayment: 2, maxPaymentPercent: 35,
  // Checked 29 Dec 2026. interest: market average for 10 years (von-poll.com).
  // oldInterest: average in summer 2025 (Interhyp). governmentLoan: highest KfW 297
  // loan without the QNG label. governmentInterest: KfW 297 with 35 years.
  oldInterest: 3.6, governmentLoan: 100000, governmentInterest: 2.7, freeMonths: 15,
  buildingAttached: 3000, buildingSeparate: 3500, basement: 80000, garage: 25000, plantedFlatRoof: 15000,
  // Checked 29 Dec 2026. Heat pump: middle of 15,000-31,000 (air-water, installed; ADAC via cleanthinking.de).
  // Solar: 10 kWp without battery (ADAC). Workshop: top of 6,000-20,000 for a wooden
  // building of 15-30 m² without foundation (clean-invoice.com).
  heatPump: 23000, solar: 14300, workshop: 20000,
  landMarketFactor: 1.3, sideCostsPercent: 25, outsideWork: 30000,
};

// No money values here: every user types his own in the setup.
export const DEFAULT_FINANCE: Finance = {
  families: [
    { applicants: 2, netPerPerson: [0, 0], savings: 0, otherLoans: 0 },
    { applicants: 2, netPerPerson: [0, 0], savings: 0, otherLoans: 0 },
    { applicants: 2, netPerPerson: [0, 0], savings: 0, otherLoans: 0 },
  ],
  loanFamilies: 1, estimated: false,
  houses: 2, attached: true, houseSize: 130, plotSize: 350, basement: false, garage: false, flatRoof: false,
  language: 'en', places: DEFAULT_PLACES, mainPlace: null, walkMinutes: 10, landPrices: [], savedPoints: [],
  heatPump: false, solar: false, workshop: false, workshopTools: 0, weights: [30, 30, 15, 10, 15],
  offer: { on: false, total: 0, old: false, government: null, interest: null, governmentInterest: null, repayment: null, freeMonths: null },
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

// Farsi: the word یورو after the number reads better inside right-to-left text than the € sign.
export const money = (n: number) => language() === 'fa'
  ? rtlNumber(`${new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 0 }).format(n)}\u00a0یورو`)
  : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n);

export const netOf = (family: Family) => family.netPerPerson.slice(0, family.applicants).reduce((sum, n) => sum + (n || 0), 0);
export const inLoan = (f: Finance) => f.families.slice(0, f.loanFamilies);

export function budgetOf(f: Finance, v: Values) {
  const families = inLoan(f);
  const net = families.reduce((sum, family) => sum + netOf(family), 0);
  const otherLoans = families.reduce((sum, family) => sum + family.otherLoans, 0);
  const savings = families.reduce((sum, family) => sum + family.savings, 0);
  const maxPayment = Math.max(0, (net * v.maxPaymentPercent) / 100 - otherLoans);
  // The rule: how big is the loan if you pay at most this much per month?
  const ruleLoan = (maxPayment * 12) / ((v.interest + v.repayment) / 100);
  // A bank offer is better than the rule, so it replaces it.
  const hasOffer = f.offer.on && f.offer.total > 0;
  const loan = hasOffer ? calculateOffer(f.offer, v).loan : ruleLoan;
  return { net, maxPayment, ruleLoan, hasOffer, loan, budget: loan + savings };
}

const perMonth = (amount: number, percent: number) => (amount * percent) / 100 / 12;

// Fills empty fields with the defaults and calculates the monthly payment.
// An old offer is changed to today: you pay the same per month, but with the
// interest of today the bank part is smaller. The KfW part stays the same.
export function calculateOffer(offer: Offer, v: Values) {
  const government = Math.min(offer.government ?? v.governmentLoan, offer.total);
  const governmentInterest = offer.governmentInterest ?? v.governmentInterest;
  const interest = offer.interest ?? (offer.old ? v.oldInterest : v.interest);
  const repayment = offer.repayment ?? v.repayment;
  const freeMonths = offer.freeMonths ?? v.freeMonths;
  const interestNow = offer.old ? v.interest : interest;
  const offerBank = offer.total - government;
  const bank = interestNow + repayment > 0 ? (offerBank * (interest + repayment)) / (interestNow + repayment) : offerBank;
  return {
    government, governmentInterest, interest, interestNow, repayment, freeMonths,
    loan: bank + government,
    // Only interest, when the bank has paid out everything.
    building: perMonth(bank, interestNow) + perMonth(government, governmentInterest),
    payment: perMonth(bank, interestNow + repayment) + perMonth(government, governmentInterest + repayment),
    sameLoanNow: perMonth(offerBank, interestNow + repayment) + perMonth(government, governmentInterest + repayment),
  };
}

// Everything except the land. It is the same in every area.
export function buildingCost(f: Finance, v: Values) {
  const n = f.loanFamilies; // n = number of houses in this loan
  const house = n * f.houseSize * (f.attached ? v.buildingAttached : v.buildingSeparate);
  const sideCosts = (house * v.sideCostsPercent) / 100;
  const extras = n * ((f.basement ? v.basement : 0) + (f.garage ? v.garage : 0) + (f.flatRoof ? v.plantedFlatRoof : 0)
    + (f.heatPump ? v.heatPump : 0) + (f.solar ? v.solar : 0) + (f.workshop ? v.workshop + f.workshopTools : 0));
  const outsideWork = n * v.outsideWork;
  return { house, sideCosts, extras, outsideWork, sum: house + sideCosts + extras + outsideWork };
}

// Total cost = landFactor × land value + building cost. The map uses the same
// factor to color thousands of zones, so map and panel always agree.
export const landFactor = (f: Finance, v: Values, state: string) =>
  f.loanFamilies * f.plotSize * v.landMarketFactor * (1 + feePercent(state) / 100);

export function calculate(f: Finance, v: Values, landValue: number, state: string) {
  const money = budgetOf(f, v);
  const building = buildingCost(f, v);
  const land = f.loanFamilies * f.plotSize * landValue * v.landMarketFactor;
  const landWithFees = landFactor(f, v, state) * landValue;
  const total = landWithFees + building.sum;
  return {
    ...money, ...building, land, fees: landWithFees - land, total,
    missing: Math.max(0, total - money.budget),
    priceScore: Math.min(100, Math.round((money.budget / total) * 100)),
  };
}

// A plot that is for sale: its asking price, shared by all houses, plus fees and
// the building of the houses in your loan. null = the state is not known.
export function plotTotal(price: number, state: string | null, f: Finance, v: Values): number | null {
  if (!state || !(state in PURCHASE_TAX)) return null;
  return price * f.loanFamilies / f.houses * (1 + feePercent(state) / 100) + buildingCost(f, v).sum;
}

// Change one weight and spread the rest, so the sum stays 100.
export function changeWeight(weights: number[], index: number, value: number) {
  const rest = weights.reduce((sum, n, i) => (i === index ? sum : sum + n), 0);
  return weights.map((n, i) =>
    i === index ? value : rest === 0 ? (100 - value) / (weights.length - 1) : (n / rest) * (100 - value));
}
