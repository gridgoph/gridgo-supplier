/**
 * A listing that changed on GRIDGO while the shop worked on it (Add products
 * A3, review B2). The visit's draft is rebased onto GRIDGO's latest table:
 *
 * - a field the shop did not touch in this visit takes GRIDGO's new value
 *   (a box, the unit, the minimum, a row name, the ready time);
 * - a field the shop changed keeps the shop's value, a cleared box included;
 * - a field both changed to different values is a conflict the shop must
 *   settle, one by one, before the next save;
 * - a listing GRIDGO no longer has, or has replaced, is said before saving.
 *
 * "Touched" is measured against `draft.baseline`: the table as GRIDGO held it
 * when this visit read it (a new listing's baseline is its clean defaults).
 */

import type { AddProductsReadyTime, AddProductsService } from "@/lib/addProducts";
import { ADD_PRODUCTS_COPY } from "@/lib/addProducts";
import {
  defaultServiceDraft,
  derivePricedOptions,
  readyChipLabel,
  snapshotOf,
  unitPhrase,
  type ServicePriceDraft,
  type TableSnapshot,
} from "@/lib/addProductsPricing";
import { boxLabel, expressReadyLabel } from "@/lib/addProductsSave";

const COPY = ADD_PRODUCTS_COPY.stale;

/** One field both sides changed: `id` names it (`cell:<key>`, `unit`, `minimum`, `readyTime`, `express`, `name:<row>`). */
export type StaleConflict = {
  id: string;
  label: string;
  mine: string;
  theirs: string;
};

export type ListingChange = "gone" | "replaced" | null;

export type StaleRebase = {
  draft: ServicePriceDraft;
  /** GRIDGO's changes taken into the draft, one line each ("Blue paper / A0: ₱30 → ₱35"). */
  taken: string[];
  conflicts: StaleConflict[];
  listing: ListingChange;
  /** GRIDGO's latest table, to apply "Use GRIDGO's" from. */
  latest: TableSnapshot;
  /** The shop's own values, to apply "Keep yours" from. */
  mine: TableSnapshot;
};

const peso = (value: string | undefined) => (value ? `₱${value}` : "empty");

function unitKey(unit: TableSnapshot["unit"]): string {
  return `${unit.code}|${unit.packQty ?? ""}|${unit.customName ?? ""}`;
}

type Field = {
  id: string;
  label: string;
  base: string;
  mine: string;
  theirs: string;
  show: (value: string) => string;
};

function fieldsOf(
  service: AddProductsService,
  base: TableSnapshot,
  mine: TableSnapshot,
  theirs: TableSnapshot,
  readyTimes: AddProductsReadyTime[],
): Field[] {
  const fields: Field[] = [];
  const cellKeys = [...new Set([...Object.keys(base.cells), ...Object.keys(mine.cells), ...Object.keys(theirs.cells)])];
  for (const key of cellKeys) {
    fields.push({
      id: `cell:${key}`,
      label: boxLabel(service, key),
      base: base.cells[key] ?? "",
      mine: mine.cells[key] ?? "",
      theirs: theirs.cells[key] ?? "",
      show: (v) => peso(v || undefined),
    });
  }
  const unitText = new Map<string, string>(
    [base.unit, mine.unit, theirs.unit].map((u) => [unitKey(u), unitPhrase(u)] as const),
  );
  fields.push({
    id: "unit",
    label: COPY.unit,
    base: unitKey(base.unit),
    mine: unitKey(mine.unit),
    theirs: unitKey(theirs.unit),
    show: (v) => unitText.get(v) ?? v,
  });
  fields.push({
    id: "minimum",
    label: COPY.minimum,
    base: String(base.minimum ?? ""),
    mine: String(mine.minimum ?? ""),
    theirs: String(theirs.minimum ?? ""),
    show: (v) => v,
  });
  fields.push({
    id: "readyTime",
    label: COPY.readyTime,
    base: base.readyTime ?? "",
    mine: mine.readyTime ?? "",
    theirs: theirs.readyTime ?? "",
    show: (v) => (v ? readyChipLabel(v as NonNullable<TableSnapshot["readyTime"]>, readyTimes) : COPY.otherTime),
  });
  fields.push({
    id: "express",
    label: COPY.readyTime,
    base: String(base.express ?? ""),
    mine: String(mine.express ?? ""),
    theirs: String(theirs.express ?? ""),
    show: (v) => (v === "same_day" ? expressReadyLabel("same_day") : v ? expressReadyLabel(Number(v)) : COPY.otherTime),
  });
  const rows = service.table?.rows.filter((row) => row.renamable) ?? [];
  for (const row of rows) {
    fields.push({
      id: `name:${row.key}`,
      label: row.label,
      base: base.rowNames[row.key] ?? "",
      mine: mine.rowNames[row.key] ?? "",
      theirs: theirs.rowNames[row.key] ?? "",
      show: (v) => v || row.label,
    });
  }
  return fields;
}

/** Put one field of `from` into `draft`. */
export function applyField(
  service: AddProductsService,
  draft: ServicePriceDraft,
  id: string,
  from: TableSnapshot,
): ServicePriceDraft {
  if (id.startsWith("cell:")) {
    const key = id.slice(5);
    const cellInputs = { ...draft.cellInputs };
    if (from.cells[key]) cellInputs[key] = from.cells[key];
    else delete cellInputs[key];
    return { ...draft, cellInputs, prices: derivePricedOptions(service, cellInputs) };
  }
  if (id.startsWith("name:")) {
    const key = id.slice(5);
    const rowNames = { ...draft.rowNames };
    if (from.rowNames[key]) rowNames[key] = from.rowNames[key];
    else delete rowNames[key];
    return { ...draft, rowNames };
  }
  switch (id) {
    case "unit":
      return { ...draft, unit: { ...from.unit } };
    case "minimum":
      return { ...draft, minimumOrderPieces: from.minimum, chosenMinimumPieces: from.minimum };
    // GRIDGO's time is one the chips cannot show: none is chosen, so nothing overwrites it unseen (review C2).
    case "readyTime":
      return service.readyChips ? { ...draft, readyTime: from.readyTime, readyNeedsChoice: from.readyTime === null } : draft;
    case "express":
      return service.express ? { ...draft, expressReadyTime: from.express, readyNeedsChoice: from.express === null } : draft;
    default:
      return draft;
  }
}

/**
 * Rebase `draft` onto GRIDGO's latest table (`latest`, null when the listing
 * is gone). The returned draft carries GRIDGO's new version and baseline.
 */
export function rebaseDraft(
  service: AddProductsService,
  draft: ServicePriceDraft,
  latest: ServicePriceDraft | null,
  readyTimes: AddProductsReadyTime[],
): StaleRebase {
  const clean = defaultServiceDraft(service);
  const base = draft.baseline ?? snapshotOf(clean);
  const mine = snapshotOf(draft);
  if (!latest) {
    // Gone: nothing to take from GRIDGO; the next save makes the listing again from the shop's entries.
    return {
      draft: { ...draft, existingItemId: null, existingItemVersion: null, savedPrices: [], baseline: null },
      taken: [],
      conflicts: [],
      listing: draft.existingItemId ? "gone" : null,
      latest: snapshotOf(clean),
      mine,
    };
  }
  const theirs = latest.baseline ?? snapshotOf(latest);
  const listing: ListingChange =
    draft.existingItemId && latest.existingItemId && draft.existingItemId !== latest.existingItemId ? "replaced" : null;
  let next: ServicePriceDraft = {
    ...draft,
    existingItemId: latest.existingItemId,
    existingItemVersion: latest.existingItemVersion,
    savedPrices: latest.savedPrices,
    baseline: theirs,
  };
  const taken: string[] = [];
  const conflicts: StaleConflict[] = [];
  for (const field of fieldsOf(service, base, mine, theirs, readyTimes)) {
    const shopChanged = field.mine !== field.base;
    const gridgoChanged = field.theirs !== field.base;
    if (!gridgoChanged || field.mine === field.theirs) continue;
    if (!shopChanged) {
      next = applyField(service, next, field.id, theirs);
      taken.push(`${field.label}: ${field.show(field.base)} → ${field.show(field.theirs)}`);
      continue;
    }
    conflicts.push({ id: field.id, label: field.label, mine: field.show(field.mine), theirs: field.show(field.theirs) });
  }
  return { draft: next, taken, conflicts, listing, latest: theirs, mine };
}
