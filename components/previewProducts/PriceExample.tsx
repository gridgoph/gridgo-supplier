import { useEffect, useMemo, useState } from "react";
import { Text, View } from "react-native";
import { useIsFocused } from "expo-router";
import { ErrorNotice } from "@/components/ErrorNotice";
import { previewProducts } from "@/lib/api";
import { formatPhpShort as money } from "@/lib/money";
import {
  productError,
  unitLabel,
  type PricePreview,
  type PriceDraft,
  type Selection,
} from "@/lib/previewProducts";
import { count, example, milli, priceInputs, type Form } from "@/lib/productForm";
import { useProductDenial } from "./Visit";
import { ProductSwitch, Chip, Field, Hint, Label } from "./Controls";

function prepare(form: Form): { draft?: PriceDraft; complete?: boolean; error?: string } {
  try {
    return priceInputs(form);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Check your prices." };
  }
}

type Inputs = {
  qty?: string;
  width?: string;
  height?: string;
  length?: string;
  optionIds?: string[];
  cellId?: string;
  rush?: boolean;
};
function sample(d: PriceDraft, inputs: Inputs) {
  const p = d.pricing,
    defaults = example(d);
  const {
    qty = String(defaults.quantity),
    width = String((defaults.widthMilli ?? 0) / 1000),
    height = String((defaults.heightMilli ?? 0) / 1000),
    length = String((defaults.lengthMilli ?? 0) / 1000),
  } = inputs;
  const selection: Selection = {
    ...defaults,
    quantity: count(qty),
    optionIds: inputs.optionIds ?? defaults.optionIds,
    rush: !!d.rush && !!inputs.rush,
  };
  let error = "";
  if (p.mode === "table" && p.cells.some((c) => c.id === inputs.cellId)) selection.cellId = inputs.cellId;
  if (p.mode === "area") {
    selection.widthMilli = milli(width);
    selection.heightMilli = milli(height);
    if (
      !selection.widthMilli ||
      !selection.heightMilli ||
      selection.widthMilli > (p.printerMaxWidthFeet ?? 20) * 1000
    )
      error = "Enter positive dimensions up to " + p.printerMaxWidthFeet + " ft wide.";
  }
  if (p.mode === "length") {
    selection.lengthMilli = milli(length);
    if (!selection.lengthMilli) error = "Enter a positive length.";
  }
  if (selection.quantity < defaults.quantity)
    error = "Enter a quantity from " + defaults.quantity + " to 100,000.";
  return { selection, qty, width, height, length, error };
}

// The input boxes remain mounted while editing. Use only the response for
// this exact draft and sample, including when the owner clears an amount.
export function usePriceExample(form: Form, ratesOnly = false) {
  const focused = useIsFocused();
  const handleDenial = useProductDenial();
  const [inputs, set] = useState<Inputs>({});
  const [attempt, retry] = useState(0);
  const [reply, receive] = useState<{ key: string; result?: PricePreview; error?: string }>();
  const prepared = useMemo(() => prepare(form), [form]);
  const draft = prepared.draft;
  const order = draft && prepared.complete && !ratesOnly ? sample(draft, inputs) : undefined;
  const key = JSON.stringify([draft, order, attempt]);
  useEffect(() => {
    if (!focused || !draft) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const result = await previewProducts.pricePreview(draft, order?.error ? undefined : order?.selection);
        if (active) receive({ key, result });
      } catch (e) {
        if (!handleDenial(e) && active) receive({ key, error: productError(e) });
      }
    }, 240);
    return () => {
      active = false;
      clearTimeout(timer);
    };
    // The serialized key includes pricing and selection, but no unrelated fields.
  }, [key, focused, handleDenial]); // eslint-disable-line react-hooks/exhaustive-deps
  const result = reply?.key === key ? reply.result : undefined;
  const error = prepared.error || order?.error || (reply?.key === key ? reply.error : undefined);
  return {
    order,
    draft,
    result,
    error,
    retry: () => retry((a) => a + 1),
    change: (patch: Inputs) => set((prev) => ({ ...prev, ...patch })),
  };
}

export function PriceExample({ model }: { model: ReturnType<typeof usePriceExample> }) {
  const { order, draft, result, error, retry, change } = model;
  const p = draft?.pricing;
  const quote = result?.quote;
  const extras = p?.mode === "ask";
  const shop = extras ? quote?.extrasMinor : quote?.priceMinor;
  const client = extras ? quote?.clientExtrasMinor : quote?.clientItemSubtotalMinor;
  return (
    <>
      {order && p ? (
        <View className="gg-panel gap-3">
          <Label>Try an order</Label>
          <Hint>Exact server total for this quantity and options.</Hint>
          {p.mode !== "job" ? (
            <View className="flex-row items-center gap-3">
              <View className="w-24">
                <Field
                  label="Example quantity"
                  compact
                  inputMode="numeric"
                  value={order.qty}
                  onChange={(qty) => change({ qty })}
                />
              </View>
              <View className="flex-1">
                <Hint>
                  {p.mode === "pack" ? "Packs of " + p.packQty : p.mode === "unit" ? p.unit : "Quantity"}
                </Hint>
              </View>
            </View>
          ) : null}
          {p.mode === "area" ? (
            <View className="flex-row gap-2">
              <View className="flex-1">
                <Field
                  label="Example width (ft)"
                  inputMode="decimal"
                  value={order.width}
                  onChange={(width) => change({ width })}
                />
              </View>
              <View className="flex-1">
                <Field
                  label="Example height (ft)"
                  inputMode="decimal"
                  value={order.height}
                  onChange={(height) => change({ height })}
                />
              </View>
            </View>
          ) : null}
          {p.mode === "length" ? (
            <Field
              label={"Example length (" + unitLabel(p) + ")"}
              inputMode="decimal"
              value={order.length}
              onChange={(length) => change({ length })}
            />
          ) : null}
          {p.mode === "table" ? (
            <View className="flex-row flex-wrap gap-2">
              {p.cells.map((c) => (
                <Chip
                  key={c.id}
                  label={c.size + " · " + c.material}
                  selected={order.selection.cellId === c.id}
                  onPress={() => change({ cellId: c.id })}
                />
              ))}
            </View>
          ) : null}
          {draft.groups.map((g, i) => {
            const options = g.options.filter((o) => o.active);
            if (g.kind === "spec" && options.length === 1 && !options[0].extraMinor) return null;
            const ids = order.selection.optionIds;
            return (
              <View key={i} className="gap-2">
                <Label>
                  {g.name}
                  {g.kind === "addon" ? " (optional)" : ""}
                </Label>
                <View className="flex-row flex-wrap gap-2">
                  {options.map((o) => (
                    <Chip
                      key={o.id}
                      label={o.name + (o.extraMinor ? " +" + money(o.extraMinor) : "")}
                      selected={ids.includes(o.id)}
                      onPress={() =>
                        change({
                          optionIds:
                            g.kind === "spec"
                              ? [...ids.filter((id) => !options.some((x) => x.id === id)), o.id]
                              : ids.includes(o.id)
                                ? ids.filter((id) => id !== o.id)
                                : [...ids, o.id],
                        })
                      }
                    />
                  ))}
                </View>
              </View>
            );
          })}
          {draft.rush ? (
            <View className="flex-row items-center justify-between">
              <Label>Rush</Label>
              <ProductSwitch
                accessibilityLabel="Example rush"
                value={order.selection.rush}
                onValueChange={(rush) => change({ rush })}
              />
            </View>
          ) : null}
          {extras ? <Hint>Quote required. Extras only apply once you send your quote.</Hint> : null}
          {extras ? (
            <View className="gap-2" accessibilityLiveRegion="polite">
              <View className="flex-row gap-2">
                <View className="flex-1 gap-1">
                  <Hint>Base price</Hint>
                  <Text className="text-h3 text-text-primary">Quote required</Text>
                </View>
                {!error && (shop || client) ? (
                  <View className="flex-1 gap-1">
                    <Hint>Selected extras</Hint>
                    <Text className="text-h3 text-text-primary">
                      {client != null ? "+" + money(client) : "—"}
                    </Text>
                    {shop != null ? <Hint>You get +{money(shop)}</Hint> : null}
                  </View>
                ) : null}
              </View>
            </View>
          ) : (
            <View className="flex-row flex-wrap gap-2" accessibilityLiveRegion="polite">
              {(
                [
                  ["You get", shop],
                  ["GRIDGO fee", quote?.serviceFeeMinor],
                  ["Clients see", client],
                ] as const
              ).map(([label, amount]) => (
                <View className="min-w-[96px] flex-1 gap-1" key={label}>
                  <Hint>{label}</Hint>
                  <Text className="text-h3 text-text-primary">
                    {amount == null || error ? "—" : money(amount)}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </View>
      ) : null}
      {error ? (
        <ErrorNotice message={error} announce onRetry={order?.error || !draft ? undefined : retry} />
      ) : null}
    </>
  );
}
