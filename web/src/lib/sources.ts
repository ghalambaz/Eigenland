// Sources that no other list of the app holds: pages to find land, and the
// sources of the prices and start values. The page "Sources" shows them together
// with the lists of the collectors, the book and the companies.
export interface Entry { name: string; url: string; about?: string }

// Offers of building plots. No service gives them as data, so a person reads
// these pages. Each was opened on LAND_CHECKED. The texts say what was there.
export const LAND_CHECKED = '2026-12-31';
export const LAND: Entry[] = [
  { name: 'Hamburg: city property office (LIG)', url: 'https://immobilien-lig.hamburg.de/leistungen/immobilienangebote', about: 'No plot to buy for a single-family or semi-detached house was listed.' },
  { name: 'Winsen (Luhe): municipal building areas', url: 'https://www.winsen.de/bauen-wirtschaft/bauen-umwelt/staedt-baugebiete/', about: 'One list of interested people for all city plots: register there. Tender pages for "Am Luhedeich" had no closing date.' },
  { name: 'Seevetal: plots on Baupilot', url: 'https://www.baupilot.com/seevetal', about: 'Hittfeld "Nördlich Göhlenbach": applications were open until 30 November 2026.' },
  { name: 'Seevetal: municipality', url: 'https://www.seevetal.de/wirtschaft-bauen/bauen-und-wohnen-in-seevetal/baugrundstuecke-in-seevetal/', about: 'The municipality says it has only a few plots of its own.' },
  { name: 'Norderstedt: sale of plots', url: 'https://www.norderstedt.de/Wirtschaft-und-Entwicklung/Grundst%C3%BCcke/Grundst%C3%BCcksverkauf/', about: 'No free building plots at the moment.' },
  { name: 'Buchholz: new building areas', url: 'https://www.buchholz.de/rathaus/planen-bauen-mobilitaet-umwelt/bauen/neubaugebiete-in-buchholz/', about: 'A list of new building areas as PDF, no single offers on the page.' },
  { name: 'Bad Oldesloe: list of empty plots', url: 'https://www.badoldesloe.de/Politik-und-Verwaltung/Stadtentwicklung/Baulandkataster/', about: 'An overview of unbuilt plots. These are not offers.' },
  { name: 'Ahrensburg: town website', url: 'https://www.ahrensburg.de/', about: 'No page about plot sales was found in the menu.' },
];

export const MONEY_CHECKED = '2026-12-29';
export const MONEY: Entry[] = [
  { name: 'Statistikamt Nord, report M I 6 - j 25 SH', url: 'https://www.statistik-nord.de/fileadmin/Dokumente/M_I_6_j25_SH.pdf', about: 'Average land price of each district in Schleswig-Holstein, 2025.' },
  { name: 'KfW 297', url: 'https://www.kfw.de/297', about: 'Government loan: amount and interest.' },
  { name: 'von-poll.com', url: 'https://www.von-poll.com', about: 'Market interest rate for 10 years.' },
  { name: 'Interhyp', url: 'https://www.interhyp.de', about: 'Interest rate of summer 2025.' },
  { name: 'ADAC', url: 'https://www.adac.de', about: 'Price of solar panels and of a heat pump.' },
  { name: 'cleanthinking.de', url: 'https://www.cleanthinking.de', about: 'Price of a heat pump.' },
  { name: 'clean-invoice.com', url: 'https://clean-invoice.com', about: 'Price of a wooden workshop building.' },
];

export const MAP: Entry[] = [
  { name: 'OpenFreeMap', url: 'https://openfreemap.org', about: 'The street map in the background.' },
  { name: 'Nuts2json (Eurostat)', url: 'https://github.com/eurostat/Nuts2json', about: 'The borders of the districts.' },
  { name: 'Land value map of Schleswig-Holstein', url: 'https://danord.gdi-sh.de/viewer/resources/apps/VBORIS/index.html?lang=de', about: 'Only to look: the app may not copy these values.' },
  { name: 'Building plans of Schleswig-Holstein', url: 'https://www.schleswig-holstein.de/bauleitplanung', about: 'Only to look.' },
];

export const sixMonthsOld = (day: string) => Date.now() - new Date(day).getTime() > 182 * 24 * 3600 * 1000;
