// Schleswig-Holstein does not allow apps to copy its land values. This is the official
// statistic instead: average price paid for building-ready land for homes in 2025,
// for a whole district: [€ per m², number of sales]. It is not the value of a place.
// Source: Statistikamt Nord, report M I 6 - j 25 SH, 26 Aug 2026. Checked 30 Dec 2026.
// "Auszugsweise Vervielfältigung und Verbreitung mit Quellenangabe gestattet".
export const AVERAGES_SOURCE = 'https://www.statistik-nord.de/fileadmin/Dokumente/M_I_6_j25_SH.pdf';
export const AVERAGES: Record<string, [number, number]> = { // the key is the district id
  DEF01: [343.36, 5], DEF03: [311.87, 3], DEF04: [214.67, 15], DEF05: [66.90, 136], // DEF02 Kiel is secret in the source
  DEF06: [164.46, 16], DEF07: [85.63, 138], DEF08: [244.72, 56], DEF09: [176.56, 31], DEF0A: [70.42, 11],
  DEF0B: [134.98, 112], DEF0C: [116.66, 96], DEF0D: [159.37, 38], DEF0E: [145.72, 43], DEF0F: [344.60, 11],
};
