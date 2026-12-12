import type { Order } from "@/lib/api";
import { printColourLabel, expressView, type ExpressPrint } from "@/lib/expressOrder";

/**
 * The new-Express-job alert (gridgo-supplier#304, report DCF1099B).
 *
 * GRIDGO writes one `shop_express_offer` row per offer, to the Owner and to
 * each Staff member of the shop. It reaches this phone three ways: the live
 * stream while the app is open, a push while it is open (the foreground
 * handler shows nothing itself), and a push the shop taps while it is closed.
 * All three end on the same full-screen alert, so the shop sees the clock, the
 * job and what the printing pays the moment the offer lands.
 *
 * This module is pure: what the alert says. `store/expressAlert.ts` decides
 * when it opens and `app/express-offer.tsx` draws it.
 */

export const EXPRESS_OFFER_TYPE = "shop_express_offer";

/** The alert's route. */
export function expressAlertHref(orderId: string): { pathname: "/express-offer"; params: { orderId: string } } {
  return { pathname: "/express-offer", params: { orderId } };
}

/** The same route as a plain path, for push routing. */
export function expressAlertPath(orderId: string): string {
  return `/express-offer?orderId=${encodeURIComponent(orderId)}`;
}

/**
 * GRIDGO wants a reason with every decline. The alert's Decline is one tap
 * inside a minute, so it sends this one rather than asking.
 */
export const ALERT_DECLINE_REASON = "Declined from the new-job alert";

export type ExpressAlertSummary = {
  /** "CLIENT · PICK UP" — uppercase in the copy, as the overline rule asks. */
  overline: string;
  /** The file's own name, or how many files. Null until known. */
  title: string | null;
  /** "12 pages · A4 · B&W · 3 copies". */
  specs: string | null;
  /** The shop's printing price: what it gets. GRIDGO's fee is never on it. */
  printingMinor: number | null;
};

const PAPER: Record<string, string> = { a4: "A4", short: "Short", long: "Long" };

function pagesWord(pages: number): string {
  return pages === 1 ? "1 page" : `${pages} pages`;
}

/** One value when every file shares it, else null. */
function shared<T>(prints: ExpressPrint[], pick: (print: ExpressPrint) => T): T | null {
  const first = pick(prints[0]);
  return prints.every((print) => pick(print) === first) ? first : null;
}

/**
 * What the alert says about the job. `names` maps a file id to the name it was
 * uploaded with; a file not read yet falls back to the job's own title.
 */
export function expressAlertSummary(
  order: Pick<Order, "title" | "supplierPriceMinor"> & Partial<Pick<Order, "orderType" | "expressOrder" | "fulfillmentMode">>,
  names: Record<string, string> = {},
): ExpressAlertSummary {
  const view = expressView(order);
  const overline = `CLIENT · ${order.fulfillmentMode === "delivery" ? "RIDER DELIVERY" : "PICK UP"}`;
  const printingMinor = typeof order.supplierPriceMinor === "number" ? order.supplierPriceMinor : null;
  if (!view || !view.prints.length) {
    return { overline, title: order.title || null, specs: null, printingMinor };
  }
  const prints = view.prints;
  const one = prints.length === 1 ? prints[0] : null;
  const title = one
    ? (one.fileId ? names[one.fileId] : undefined) ?? order.title ?? null
    : `${prints.length} files`;

  const paper = shared(prints, (print) => print.paper);
  const colour = shared(prints, (print) => print.colour);
  const copies = shared(prints, (print) => print.copies);
  // One file: pages per copy, then copies — the way the print dialog asks.
  // Several: every printed page, copies included, since they differ.
  const pages = one ? one.pages : view.totalPages;
  const specs = [
    pages != null ? pagesWord(pages) : null,
    paper ? (PAPER[paper] ?? paper) : null,
    colour ? printColourLabel(colour) : prints.some((print) => print.colour === "colour") ? "B&W and colour" : null,
    one && copies != null ? (copies === 1 ? "1 copy" : `${copies} copies`) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return { overline, title, specs: specs || null, printingMinor };
}

/** One file in the alert's "To print" card: its name and its own settings. */
export type ExpressPrintRow = {
  key: string;
  name: string;
  specs: string;
  /** "8 pages full colour": GRIDGO's own measure, never called photos. Null when not sent. */
  colour: string | null;
};

/**
 * The "To print" card (report 14BC3220, P1-R1): one row per file, each with
 * the name it was uploaded with and its own pages, paper, colour and copies.
 * A file not named yet falls back to the job's own title.
 */
export function expressPrintRows(
  order: Pick<Order, "title"> & Partial<Pick<Order, "orderType" | "expressOrder">>,
  names: Record<string, string> = {},
): ExpressPrintRow[] {
  const view = expressView(order);
  if (!view) return [];
  const many = view.prints.length > 1;
  return view.prints.map((print, index) => {
    const named = print.fileId ? names[print.fileId] : undefined;
    const name = named ?? (many ? `File ${index + 1}` : (order.title ?? "Your file"));
    const specs = [
      print.pages != null ? pagesWord(print.pages) : null,
      PAPER[print.paper] ?? print.paper,
      printColourLabel(print.colour),
      print.copies === 1 ? "1 copy" : `${print.copies} copies`,
    ]
      .filter(Boolean)
      .join(" · ");
    const full = print.colour === "bw" ? null : print.fullColourPages;
    const colour = full == null ? null : `${full === 1 ? "1 page" : `${full} pages`} full colour`;
    return { key: `${print.fileId ?? "file"}-${index}`, name, specs, colour };
  });
}

/** Where the work leaves the shop: said under the page count. */
export function handoffLine(order: Partial<Pick<Order, "fulfillmentMode">>): string {
  return order.fulfillmentMode === "delivery" ? "A rider picks it up here" : "Client picks up here";
}

/**
 * Whether a missed minute sends this offer straight to the next shop. A3 and
 * Plans are the client's manual choice (`requiresManualSelection`), so for
 * them the alert does not promise a next shop.
 */
export function goesToNextShop(order: Partial<Pick<Order, "expressOrder">>): boolean {
  const express = order.expressOrder as { product?: { requiresManualSelection?: unknown }; fromKnock?: unknown } | null | undefined;
  // A knock's job is this shop's only: GRIDGO never passes it on (api#583, CEO Q2 A).
  if (express?.fromKnock === true) return false;
  return express?.product?.requiresManualSelection !== true;
}

/** The letter in the alert's round badge: whoever is holding the phone. */
export function initialOf(name: string | null | undefined): string {
  const letter = name?.trim().charAt(0);
  return letter ? letter.toUpperCase() : "G";
}
