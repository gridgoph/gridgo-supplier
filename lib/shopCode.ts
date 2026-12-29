export type ShopCode = {
  code: string;
  url: string;
  shopId: string;
  shopName: string;
  paused: boolean;
  version: number;
  signStatus: "not_ordered" | "requested" | "printing" | "installed";
  stats: { scansThisWeek: number; orders: number; newUsers: number };
};

/** Never put a different shop or an arbitrary URL on a permanent sign. */
export function readShopCode(body: { shopCode?: ShopCode }, shopId: string): ShopCode {
  const row = body?.shopCode;
  if (!row || row.shopId !== shopId || !shopId || typeof row.code !== "string" ||
      !/^[A-Z]{2}-[0-9]{4}$/.test(row.code) || row.url !== `https://gridgo.talasora.com/s/${row.code}` ||
      typeof row.shopName !== "string" || !row.shopName.trim() || typeof row.paused !== "boolean" ||
      !Number.isSafeInteger(row.version) ||
      !["not_ordered", "requested", "printing", "installed"].includes(row.signStatus) ||
      !row.stats || ![row.stats.scansThisWeek, row.stats.orders, row.stats.newUsers]
        .every((n) => Number.isSafeInteger(n) && n >= 0)) {
    throw new Error("Couldn’t confirm this shop’s QR. Try again.");
  }
  return row;
}

export const printTypes = {
  "sign.pdf": "application/pdf",
  "sign.svg": "image/svg+xml",
  "qr.svg": "image/svg+xml",
} as const;

export type ShopPrint = keyof typeof printTypes;
