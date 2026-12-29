import type { PaperEditor, PaperPrices } from "@/lib/paperPrices";

export const paper: PaperEditor = {
  shopId: "shop", version: "version-1", canEdit: true,
  services: { documents: true, plans: true, scanCopy: true },
  twoSided: true, trueScale: true, printerWidthInches: 36, needsPrinterWidth: false,
  sizes: {
    documents: { a4: true, short: true, long: true, a3: false },
    plans: { a2: true, "20x30": true, a1: true, "24x36": true, "30x40": true, a0: true, "36x42": true },
  },
  listings: [
    { itemId: "doc", supplierServiceId: "line1", name: "Office prints", productType: "documents",
      reviewStatus: "approved", editable: true, table: false,
      expressPricing: { a4: { bw: 500, light: 755, full: 1000 }, short: { bw: 500 }, long: { full: 1200 } },
      approvedExpressPricing: null },
    { itemId: "plan", supplierServiceId: "line2", name: "Plan prints", productType: "plans",
      reviewStatus: "pending", editable: true, table: true,
      expressPricing: { plans: {
        whiteprint: { a1: { bw: 4000, colour: 6000 }, "24x36": { bw: 4000, colour: 6000 }, a0: { bw: 7000 }, "36x42": { bw: 7000 } },
        blue_ink: { a1: { blue: 4500 }, "24x36": { blue: 4500 } },
      } },
      approvedExpressPricing: { plans: { whiteprint: { a1: { bw: 3500 }, "24x36": { bw: 3500 } } } } },
  ],
  minimumScanFeeMinor: 500,
  scanners: [
    { supplierServiceId: "line1", enabled: true, maxScanWidthMm: 610, scanFeesMinor: { a4: 550, a3: 1500, a1: 3000 } },
    { supplierServiceId: "line2", enabled: false, maxScanWidthMm: null, scanFeesMinor: {} },
  ],
};
export const staffPaper: PaperPrices = { shopId: paper.shopId, version: paper.version, services: paper.services, canEdit: false };
