import { type Href } from "expo-router";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";

import { Pressable } from "@/components/Pressable";
import { SecondaryButton } from "@/components/SecondaryButton";
import { useAddProductsHref } from "@/hooks/useAddProductsHref";
import { listSupplierServices } from "@/lib/api";
import { formatPhpShort } from "@/lib/money";
import {
  columns, feeKey, fitsPrinter, listingCell, printerWidths, scannerLabel, scannerWidths,
  scanSizes, sizeName, sizes, tiers, titles, type PaperEditor, type PaperListing, type PrinterWidth, type Product,
} from "@/lib/paperPrices";
import { Note, Toggle, WidthPicker, type Fields } from "./PaperControls";
import { PaperPriceGrid } from "./PaperPriceGrid";

type Props = Fields & { row: PaperEditor; open: (href: Href) => void };

export function PrinterWidthPicker({ row, draft, change, disabled }: Omit<Props, "open">) {
  return (
    <WidthPicker label="Widest paper your printer takes" options={printerWidths} disabled={disabled}
      value={Number(draft.width ?? row.printerWidthInches) || null} format={n => n + " in"} onChange={n => change("width", n)} />
  );
}

function AddProducts({ open, disabled, edit }: Pick<Props, "open" | "disabled"> & { edit?: boolean }) {
  const href = useAddProductsHref();
  const target = edit && href === "/shop/add-products"
    ? { pathname: href, params: { from: "home" } } as const : href;
  return <SecondaryButton label="Add products" disabled={disabled} onPress={() => open(target)} />;
}

function ListingHelp({ item, open, disabled }: Pick<Props, "open" | "disabled"> & { item: PaperListing }) {
  if (item.readOnlyReason === "legacy_conversion_changed") {
    return <Note>Options changed during review. Ask Operations to return this listing for changes.</Note>;
  }
  if (!item.editable && !item.readOnlyReason) return <Note>This listing is read-only. Check it in Add products.</Note>;
  if (item.productType === "plans" && !item.expressPricing) {
    return <Note>This listing uses its existing pricing rules. Adding rates changes how it’s priced after review.</Note>;
  }
  const protectedSizes = Object.keys(item.readOnlySizes ?? {}).map(sizeName);
  const options = Object.keys(item.conversionPrices ?? {}).map(sizeName);
  const locked = item.readOnlyReason ? "These" : protectedSizes.join(", ");
  return (
    <>
      {options.length ? <Text className="text-body text-text-secondary">
        {"Prices from listing options · " + options.join(", ")}
      </Text> : null}
      {locked ? (
        <Pressable accessibilityRole="button" accessibilityLabel={"View listing options for " + item.name}
          disabled={disabled} className="min-h-11 rounded-field bg-success-soft p-3"
          onPress={() => open({ pathname: "/shop/[id]", params: { id: item.itemId, full: "1" } })}>
          <Text className="text-body text-text-primary">{locked + " option prices don’t fit this grid."}</Text>
          <Text className="text-body font-bold text-text-primary underline">View listing options</Text>
        </Pressable>
      ) : null}
    </>
  );
}

export function PrintPrices({ row, product, open, ...fields }: Props & { product: Product }) {
  const { draft, change, disabled } = fields;
  const plans = product === "plans";
  const width = (draft.width ?? row.printerWidthInches) as PrinterWidth | null;
  const items = row.listings.filter(item => item.productType === product);
  const showAddProducts = !items.length || items.some(item => !item.editable || item.table ||
    item.readOnlyReason || item.readOnlySizes || item.conversionPrices);
  const capability = plans ? "trueScale" : "twoSided";
  const label = plans ? "Can print true to scale" : "Can print on two sides";
  return (
    <>
      {plans ? <>
        <PrinterWidthPicker row={row} {...fields} />
        <Note>Wider sizes turn off automatically. Your prices and size choices are kept.</Note>
      </> : <Note>Whole pesos per page. A dash means there’s no price in this box.</Note>}
      {items.map((item, index) => (
        <View key={item.itemId} className="gap-2">
          <Text className="text-body-lg font-black text-text-primary">
            {items.length > 1 ? (index + 1) + ". " : ""}{item.name}
          </Text>
          <ListingHelp item={item} open={open} disabled={disabled} />
          {item.reviewStatus === "pending" ? <Note>Pending review. Approved prices still apply.</Note> : null}
          {plans && item.table ? <Text className="text-caption text-text-secondary">Sizes in the same column share a price.</Text> : null}
          <PaperPriceGrid {...fields} name={item.name} unit={plans ? "Per sheet" : "Per page"} rows={tiers[product]}
            boxes={columns(item).filter(([size]) => fitsPrinter(size, width))} readOnly={!item.editable}
            cell={(size, tier) => listingCell(item, size, tier)} />
        </View>
      ))}
      {!items.length ? <Note>{"Add a " + titles[product] + " listing to set prices."}</Note> : null}
      {showAddProducts ? <AddProducts open={open} disabled={disabled} edit={items.length > 0} /> : null}
      <View className="flex-row items-center gap-3 rounded-card border border-outline bg-surface px-4 py-2">
        <View className="flex-1">
          <Text className="text-body-lg font-black text-text-primary">{label}</Text>
          <Text className="text-caption text-text-secondary">{plans ? "Needed for architects and engineers" : "Each side counts as one page"}</Text>
        </View>
        <Toggle label={label} value={Boolean(draft[capability] ?? row[capability])} disabled={disabled} onChange={v => change(capability, v)} />
      </View>
      <View className="gap-2 rounded-card border border-outline bg-surface p-3">
        <Text className="text-body font-black text-text-primary">Sizes you offer</Text>
        <Text className="text-caption text-text-secondary">Switch a size off to pause it without losing your prices.</Text>
        <View className="flex-row flex-wrap justify-between gap-2">
          {sizes[product].filter(size => fitsPrinter(size, width)).map(size => (
            <View key={size} className="w-[48%] flex-row items-center justify-between gap-1">
              <Text className="flex-1 text-body text-text-primary">{sizeName(size)}</Text>
              <Toggle label={sizeName(size)} value={Boolean(draft["size:" + size] ?? row.sizes[product][size])}
                disabled={disabled} onChange={v => change("size:" + size, v)} />
            </View>
          ))}
        </View>
      </View>
      {items.length ? <Text className="text-body text-text-secondary">Enter new prices in whole pesos. Approved prices stay in use until changes pass review.</Text> : null}
    </>
  );
}

export function ScanPrices({ row, open, ...fields }: Props) {
  const { draft, change, disabled } = fields;
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    let active = true;
    if (row.scanners.some(line => !row.listings.some(item => item.supplierServiceId === line.supplierServiceId))) void listSupplierServices().then(lines => {
      if (active) setNames(Object.fromEntries(lines.map(line => [line.id, line.categoryCode.replace(/_/g, " ")])));
    }).catch(() => { /* The listing names and line numbers still identify this shop's scanners. */ });
    return () => { active = false; };
  }, [row]);
  return (
    <>
      {!row.scanners.length ? <>
        <Note>Add a print service before setting up a scanner.</Note>
        <AddProducts open={open} disabled={disabled} />
      </> : null}
      {row.scanners.map((line, index) => {
        const id = line.supplierServiceId;
        const name = row.listings.filter(item => item.supplierServiceId === id).map(item => item.name).join(", ") || names[id];
        const title = "Scanner " + (index + 1) + (name ? " · " + name : "");
        const mm = Number(draft["mm:" + id] ?? line.maxScanWidthMm) || null;
        return (
          <View key={id} className="gap-3 border-b border-outline pb-3">
            <View className="flex-row items-center gap-3">
              <Text className="flex-1 text-body-lg font-black text-text-primary">{title}</Text>
              <Toggle disabled={disabled} label={title} value={Boolean(draft["enabled:" + id] ?? line.enabled)}
                onChange={v => change("enabled:" + id, v)} />
            </View>
            <WidthPicker label="Widest original your scanner takes" options={scannerWidths} value={mm}
              format={scannerLabel} disabled={disabled} onChange={v => change("mm:" + id, v)} />
            {mm ? <>
              <Text className="text-body font-black text-text-primary">Scan fee per sheet · {scannerLabel(mm)}</Text>
              <Text className="text-caption text-text-secondary">
                {row.minimumScanFeeMinor === 0 ? "Enter 0 for a free scan." : "Minimum " + formatPhpShort(row.minimumScanFeeMinor) + "."} Leave blank to remove a fee. Wider fees are kept.
              </Text>
              <PaperPriceGrid {...fields} scan name={title} unit="Original" rows={[{ label: "Scan fee", hint: "Added to print", ink: "scan" }]}
                boxes={scanSizes(mm).map(size => [size])}
                cell={size => ({ key: feeKey(id, size), amount: line.scanFeesMinor[size] ?? null })} />
            </> : null}
          </View>
        );
      })}
      <Note>Clients pay your scan fee, plus your print price and the GRIDGO fee. Turn on Scan and copy for the shop and each scanner you use.</Note>
    </>
  );
}
