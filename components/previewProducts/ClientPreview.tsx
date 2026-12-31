import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { ErrorNotice } from "@/components/ErrorNotice";
import { SamplePhoto } from "@/components/SamplePhoto";
import { SkeletonBlock } from "@/components/Skeleton";
import { fileFormatName } from "@/data/fileFormats";
import { previewProducts } from "@/lib/api";
import { formatPhpShort as money } from "@/lib/money";
import { choiceLine, readProductionChoice, type ProductionTimeBody } from "@/lib/productionDays";
import {
  productError,
  unitLabel,
  type Choices,
  type ProductDraft,
  type ProductPreview,
} from "@/lib/previewProducts";
import { count, example, milli } from "@/lib/productForm";
import { useProductDenial } from "./Visit";
import { ProductSwitch, Chip, Field, Hint, Label } from "./Controls";

function ready(time: ProductionTimeBody) {
  const choice = readProductionChoice({ productionTime: time });
  return choice ? choiceLine(choice) : "";
}
type Props = {
  draft: ProductDraft;
  choices: Choices;
  fromStarter: boolean;
  validated: (ok: boolean) => void;
};
export function ClientPreview({ draft, choices, fromStarter, validated }: Props) {
  const handleDenial = useProductDenial();
  const [selection, set] = useState(() => example(draft, fromStarter));
  const [qty, quantity] = useState(String(selection.quantity));
  const [width, w] = useState(String((selection.widthMilli ?? 0) / 1000));
  const [height, h] = useState(String((selection.heightMilli ?? 0) / 1000));
  const [length, l] = useState(String((selection.lengthMilli ?? 0) / 1000));
  const [response, show] = useState<ProductPreview>();
  const [settled, settle] = useState<{ key: string; error?: string }>();
  const [attempt, retry] = useState(0);
  // The old product card stays editable during a re-quote, but an old
  // selection's total or refusal must never follow the customer’s next choice.
  const key = JSON.stringify([draft, selection, qty, width, height, length, attempt]);
  const loading = settled?.key !== key;
  const error = !loading ? settled?.error : undefined;
  const p = draft.pricing;
  const min = p?.mode === "each" ? (p.tiers[0]?.minQty ?? 1) : 1;
  const problem =
    count(qty) < min
      ? "Enter a quantity from " + min + " to 100,000."
      : p?.mode === "area" &&
          (!milli(width) || milli(width) > (p.printerMaxWidthFeet ?? 20) * 1000 || !milli(height))
        ? "Check the dimensions. Maximum width is " + p.printerMaxWidthFeet + " ft."
        : p?.mode === "length" && !milli(length)
          ? "Enter a positive length with up to three decimals."
          : "";
  useEffect(() => {
    let current = true;
    validated(false);
    const timer = setTimeout(() => {
      if (problem) return;
      previewProducts
        .preview(draft, {
          ...selection,
          quantity: count(qty),
          ...(p?.mode === "area"
            ? { widthMilli: milli(width), heightMilli: milli(height) }
            : p?.mode === "length"
              ? { lengthMilli: milli(length) }
              : {}),
        })
        .then((result) => {
          if (current) {
            show(result);
            settle({ key });
            validated(true);
          }
        })
        .catch(async (e) => {
          if (!(await handleDenial(e)) && current) {
            settle({ key, error: productError(e) });
          }
        });
    }, 220);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [key, draft, selection, qty, width, height, length, p, problem, validated, handleDenial]);
  const message = problem || error;
  const notice = message ? (
    <ErrorNotice message={message} onRetry={problem ? undefined : () => retry((n) => n + 1)} announce />
  ) : null;
  // The first quote can round to zero. Let the owner change the example
  // without changing the product minimum or waiting for a successful quote.
  const measurements = (
    <>
      {p?.mode === "area" ? (
        <>
          <Hint>
            Minimum charge for {(p.minWidthMilli ?? 0) / 1000} × {(p.minHeightMilli ?? 0) / 1000} ft. Widest
            print {p.printerMaxWidthFeet} ft.
          </Hint>
          <Field label="Width in feet" inputMode="decimal" value={width} onChange={w} />
          <Field label="Height in feet" inputMode="decimal" value={height} onChange={h} />
        </>
      ) : null}
      {p?.mode === "length" ? (
        <>
          <Hint>
            Minimum charge for {(p.minLengthMilli ?? 0) / 1000} {p.unit}.
          </Hint>
          <Field
            label={p.unit === "foot" ? "Length in feet" : "Length in metres"}
            inputMode="decimal"
            value={length}
            onChange={l}
          />
        </>
      ) : null}
    </>
  );
  const quantityField = <Field label="Quantity" inputMode="numeric" value={qty} onChange={quantity} />;
  if (!response && (p?.mode === "area" || p?.mode === "length"))
    return (
      <>
        <Label>Try an order</Label>
        {measurements}
        {quantityField}
        {notice ?? <SkeletonBlock className="h-20" />}
      </>
    );
  if (!response)
    return (
      notice ?? (
        <>
          <SkeletonBlock className="h-48" />
          <SkeletonBlock className="h-24" />
        </>
      )
    );
  const { item, quote } = response;
  const rates = item.pricing;
  const ids = selection.optionIds;
  return (
    <>
      {item.photos.slice(0, 1).map((photo) => (
        <SamplePhoto key={photo.fileId} fileId={photo.fileId} ratio="wide" altText={item.name} />
      ))}
      <View className="flex-row flex-wrap gap-2">
        {item.photos.slice(1).map((photo, i) => (
          <View key={photo.fileId} className="w-20">
            <SamplePhoto fileId={photo.fileId} altText={"Photo " + (i + 2)} gutter="tight" />
          </View>
        ))}
      </View>
      <Text className="text-h2 text-text-primary">{item.name}</Text>
      <Hint>{item.description}</Hint>
      <Label>
        {item.clientFromPriceMinor == null
          ? "Ask for a price"
          : "From " + money(item.clientFromPriceMinor) + " per " + unitLabel(rates)}
      </Label>
      {item.clientFromPriceMinor != null ? (
        <Hint>Rates shown are for 1 unit; your total below uses the exact quantity and options.</Hint>
      ) : null}
      {rates.mode === "each"
        ? rates.tiers.map((t) => (
            <Hint key={t.minQty}>
              {t.minQty}+ pieces · {money(t.clientPriceMinor)} each
            </Hint>
          ))
        : null}
      {rates.mode === "table" ? (
        <View className="flex-row flex-wrap gap-2">
          {rates.cells.map((c) => (
            <Chip
              key={c.id}
              label={c.size + " · " + c.material + " · " + money(c.clientPriceMinor)}
              selected={selection.cellId === c.id}
              onPress={() => set({ ...selection, cellId: c.id })}
            />
          ))}
        </View>
      ) : null}
      {measurements}
      {item.groups.map((g) => (
        <View key={g.name} className="gap-2">
          <Label>
            {g.name}
            {g.kind === "addon" ? " (optional)" : ""}
          </Label>
          <View className="flex-row flex-wrap gap-2">
            {g.options.map((o) => (
              <Chip
                key={o.id}
                label={o.name + (o.clientExtraMinor ? " +" + money(o.clientExtraMinor) : "")}
                selected={ids.includes(o.id)}
                onPress={() => {
                  const other = ids.filter((id) => !g.options.some((opt) => opt.id === id));
                  const optionIds =
                    g.kind === "spec"
                      ? [...other, o.id]
                      : ids.includes(o.id)
                        ? ids.filter((id) => id !== o.id)
                        : [...ids, o.id];
                  set({ ...selection, optionIds });
                }}
              />
            ))}
          </View>
        </View>
      ))}
      {item.rush ? (
        <View className="flex-row items-center gap-3">
          <View className="flex-1">
            <Label>Rush · {ready(item.rush.productionTime)}</Label>
            <Hint>+{money(item.rush.clientFeeMinor)} per order</Hint>
          </View>
          <ProductSwitch
            accessibilityLabel="Rush"
            value={selection.rush}
            onValueChange={(rush) => set({ ...selection, rush })}
          />
        </View>
      ) : null}
      {rates.mode !== "job" ? quantityField : null}
      {notice ??
        (loading ? (
          <SkeletonBlock className="h-20" />
        ) : (
          <View className="gg-panel gap-2" accessibilityLiveRegion="polite">
            <Text className="text-h3 text-text-primary">
              {quote.clientItemSubtotalMinor == null
                ? "Ask for a price"
                : "Total " + money(quote.clientItemSubtotalMinor)}
            </Text>
            <Hint>{ready(quote.productionTime)}</Hint>
          </View>
        ))}
      <Hint>
        Artwork · {item.formatCodes.map((code) => fileFormatName(code, choices.formats)).join(", ")}
      </Hint>
      {item.prep ? <Hint>{item.prep}</Hint> : null}
      {!loading && !error && quote.priceMinor != null ? (
        <View className="gg-card gap-1">
          <Label>Only you see this</Label>
          <Hint>You get {money(quote.priceMinor)} for this selection.</Hint>
          {quote.serviceFeeMinor != null ? (
            <Hint>GRIDGO fee {money(quote.serviceFeeMinor)} for this selection.</Hint>
          ) : null}
          {draft.groups.map((group) => {
            const active = group.options.filter((o) => o.active);
            if (group.kind !== "spec" || active.length !== 1 || !active[0].extraMinor) return null;
            const option = active[0];
            return (
              <Hint key={option.id}>
                {option.name} · {money(option.extraMinor)} per {unitLabel(rates)} included
              </Hint>
            );
          })}
        </View>
      ) : null}
    </>
  );
}
