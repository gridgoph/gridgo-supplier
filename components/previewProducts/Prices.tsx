import { useState } from "react";
import { Text, View } from "react-native";
import { MoneyField } from "@/components/controls/MoneyField";
import { SecondaryButton } from "@/components/SecondaryButton";
import {
  banner,
  illustration,
  matchingExample,
  milli,
  newCell,
  newOption,
  rushWithAsk,
  unsavedModes,
  wholePesos,
  type Form,
  type Update,
} from "@/lib/productForm";
import {
  categoryLabel,
  eligibleLines,
  modes,
  productName,
  type PricePreview,
  type Mode,
  type Choices,
} from "@/lib/previewProducts";
import { formatPhpShort as money } from "@/lib/money";
import { PriceExample, usePriceExample } from "./PriceExample";
import { askConfirm, askPick } from "@/store/sheets";
import { ProductSwitch, Chip, Field, Hint, IconAction, Label, Row, Sticker } from "./Controls";

type Fields = { f: Form; update: Update };
function replace<T>(rows: T[], i: number, value: T) {
  return rows.map((old, index) => (index === i ? value : old));
}
function without<T>(rows: T[], i: number) {
  return rows.filter((_, index) => index !== i);
}

type Rates = PricePreview["item"]["pricing"];
function clientRate(rates: Rates | undefined, key?: string | number) {
  const entry =
    rates?.mode === "each"
      ? rates.tiers.find((t) => t.minQty === key)
      : rates?.mode === "table"
        ? rates.cells.find((c) => c.id === key)
        : rates && "clientPriceMinor" in rates
          ? rates
          : undefined;
  return {
    client: entry?.clientPriceMinor == null ? "—" : money(entry.clientPriceMinor),
    fee: entry?.serviceFeeMinor != null ? "Fee " + money(entry.serviceFeeMinor) : null,
  };
}

function Matrix({ f, update, rates }: Fields & { rates?: Rates }) {
  const [editing, setEditing] = useState<"sizes" | "materials" | null>(f.sizes[0] ? null : "sizes");
  const axis = (key: "sizes" | "materials") => {
    const sizes = key === "sizes",
      name = sizes ? "size" : "material",
      labels = f[key];
    return (
      <View className="gap-2">
        {labels.map((v, i) => {
          const fieldLabel = (sizes ? "Size " : "Material ") + (i + 1);
          return (
            <View className="gap-1" key={i}>
              <Label>{fieldLabel}</Label>
              <View className="flex-row items-center gap-2">
                <View className="min-w-0 flex-1">
                  <Field
                    compact
                    label={fieldLabel}
                    value={v}
                    placeholder={sizes ? "A4" : "Matte"}
                    maxLength={24}
                    onChange={(text) => update({ [key]: replace(labels, i, text) })}
                  />
                </View>
                {labels.length > 1 ? (
                  <IconAction
                    label="×"
                    accessibilityLabel={"Remove " + name + " " + (i + 1)}
                    onPress={() =>
                      update({
                        [key]: without(labels, i),
                        matrix: sizes ? without(f.matrix, i) : f.matrix.map((row) => without(row, i)),
                      })
                    }
                  />
                ) : null}
              </View>
            </View>
          );
        })}
        {labels.length < (sizes ? 6 : 4) ? (
          <SecondaryButton
            label={"Add " + name}
            onPress={() =>
              update({
                [key]: [...labels, ""],
                matrix: sizes
                  ? [...f.matrix, f.materials.map(newCell)]
                  : f.matrix.map((row) => [...row, newCell()]),
              })
            }
          />
        ) : null}
      </View>
    );
  };
  return (
    <>
      <Hint>Set your sizes and materials. Leave unavailable prices blank.</Hint>
      <View className="flex-row gap-2">
        {(["sizes", "materials"] as const).map((k) => (
          <Chip
            key={k}
            label={k === "sizes" ? "Edit sizes" : "Edit materials"}
            selected={editing === k}
            onPress={() => setEditing(editing === k ? null : k)}
          />
        ))}
      </View>
      {editing ? axis(editing) : null}
      {f.materials.length <= 2 ? (
        <View className="gap-2 pb-1" testID="price-matrix-compact">
          <View className="flex-row items-center gap-2">
            <View className="w-14 shrink-0">
              <Label>Size</Label>
            </View>
            {f.materials.map((m, j) => (
              <View key={j} className="min-w-0 flex-1">
                <Label>{m || "Material " + (j + 1)}</Label>
              </View>
            ))}
          </View>
          {f.matrix.map((row, i) => (
            <View className="flex-row items-start gap-2" key={i}>
              <View className="w-14 shrink-0 pt-3">
                <Label>{f.sizes[i] || "Size " + (i + 1)}</Label>
              </View>
              {row.map((cell, j) => {
                const rate = clientRate(rates, cell.id);
                return (
                  <View key={cell.id} className="min-w-0 flex-1">
                    <MoneyField
                      size="product"
                      preserveInput
                      accessibilityLabel={
                        (f.sizes[i] || "Size " + (i + 1)) + " " + (f.materials[j] || "Material " + (j + 1))
                      }
                      placeholder="Off"
                      wholePesos={wholePesos(f.subcategoryCode)}
                      value={cell.price}
                      onChange={(price) =>
                        update({ matrix: replace(f.matrix, i, replace(row, j, { ...cell, price })) })
                      }
                    />
                    <Text className="mt-1 text-caption text-text-secondary">
                      {cell.price ? "1 unit: " + rate.client + (rate.fee ? " · " + rate.fee : "") : "Off"}
                    </Text>
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      ) : (
        <View className="gap-3 pb-1" testID="price-matrix-grouped">
          {f.matrix.map((row, i) => {
            const sizeLabel = f.sizes[i] || "Size " + (i + 1);
            return (
              <View key={i} className="gap-2 rounded-field border border-outline p-3">
                <Label>{sizeLabel}</Label>
                <View className="flex-row flex-wrap gap-2">
                  {row.map((cell, j) => {
                    const materialLabel = f.materials[j] || "Material " + (j + 1);
                    const rate = clientRate(rates, cell.id);
                    return (
                      <View key={cell.id} className="min-w-[120px] flex-1 gap-1">
                        <Hint>{materialLabel}</Hint>
                        <MoneyField
                          size="product"
                          preserveInput
                          accessibilityLabel={sizeLabel + " " + materialLabel}
                          placeholder="Off"
                          wholePesos={wholePesos(f.subcategoryCode)}
                          value={cell.price}
                          onChange={(price) =>
                            update({ matrix: replace(f.matrix, i, replace(row, j, { ...cell, price })) })
                          }
                        />
                        <Text className="text-caption text-text-secondary">
                          {cell.price ? "1 unit: " + rate.client + (rate.fee ? " · " + rate.fee : "") : "Off"}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </View>
            );
          })}
        </View>
      )}
    </>
  );
}

type PriceFields = Fields & {
  choices: Choices;
  showExampleRates: boolean;
  choicesPage: () => void;
  services: () => void;
};
export function Prices(props: PriceFields) {
  const { f } = props;
  // A fresh sample on mode/choice changes, never a stale cell or choice.
  return <PriceForm {...props} key={JSON.stringify([f.mode, f.groups])} />;
}
function PriceForm({
  f,
  update,
  choices: c,
  showExampleRates,
  choicesPage,
  services,
}: PriceFields) {
  const example = usePriceExample(f);
  const rates = example.result?.item.pricing;
  const match = showExampleRates ? matchingExample(example.draft, c.catalogue) : undefined;
  const mode = f.mode;
  const tarp = f.subcategoryCode === banner;
  const whole = wholePesos(f.subcategoryCode) && ["each", "table", "pack"].includes(mode);
  const lines = eligibleLines(c, f.subcategoryCode);
  const type = c.catalogue.find((t) => t.code === f.subcategoryCode);
  async function chooseType() {
    const value = await askPick({
      title: "Product type",
      selected: f.subcategoryCode ?? "custom",
      options: [
        { value: "custom", label: "Something else" },
        ...c.types.map((t) => ({ value: t.code, label: productName(t) })),
      ],
    });
    if (!value || value === (f.subcategoryCode ?? "custom")) return;
    const type = c.types.find((t) => t.code === value);
    // Reopened photo IDs don't identify samples. Never carry artwork from
    // one type to another or silently discard the owner's own pictures.
    if (
      f.photoFileIds.length &&
      !(await askConfirm({
        question: "Change product type and remove photos?",
        consequence:
          "This clears the photos from the form. Add new photos before review. Saved photos stay until you save.",
        confirmLabel: "Change type and remove photos",
        cancelLabel: "Keep current type",
        destructive: true,
      }))
    )
      return;
    const categoryCode = type?.categoryCode ?? f.categoryCode;
    const eligible = eligibleLines(c, type?.code).filter((l) => l.categoryCode === categoryCode);
    update({
      custom: !type,
      photoFileIds: [],
      samplePhotoId: undefined,
      subcategoryCode: type?.code,
      categoryCode,
      supplierServiceId:
        eligible.length === 1 ? eligible[0].id : eligible.find((l) => l.id === f.supplierServiceId)?.id,
    });
  }
  async function chooseMode() {
    const value = await askPick({
      title: "How do you charge?",
      selected: mode,
      options: Object.entries(modes)
        .filter(([key]) => !tarp || key === "area" || key === "ask")
        .map(([value, label]) => ({ value, label })),
    });
    if (value && Object.hasOwn(modes, value)) update({ mode: value as Mode });
  }
  return (
    <>
      {match?.starter ? (
        <Hint>Prices match the example rates for {match.starter.name}. Check what your shop charges.</Hint>
      ) : null}
      <View className="flex-row items-center gap-2">
        <Sticker name={illustration(f.subcategoryCode)} size={64} />
        <View className="flex-1">
          <Field
            label="Product name"
            placeholder="Acrylic key rings"
            value={f.name}
            onChange={(name) => update({ name })}
          />
        </View>
      </View>
      <Row
        title="Product type"
        icon="h-services"
        detail={type ? productName(type) : f.custom ? "Something else" : "Choose a type"}
        onPress={chooseType}
      />
      {!lines.length || f.custom ? <SecondaryButton label="Services you offer" onPress={services} /> : null}
      {f.custom || lines.length !== 1 || lines[0]?.id !== f.supplierServiceId ? (
        <>
          <Label>Where does it fit?</Label>
          <View className="flex-row flex-wrap gap-2">
            {lines.map((l, i) => (
              <Chip
                key={l.id}
                label={
                  categoryLabel(l.categoryCode, l.name, true) +
                  (lines.filter((x) => x.categoryCode === l.categoryCode).length > 1
                    ? " · Line " + (i + 1)
                    : "") +
                  (l.state === "live" ? "" : " · Not live")
                }
                selected={l.id === f.supplierServiceId}
                onPress={() => update({ categoryCode: l.categoryCode, supplierServiceId: l.id })}
              />
            ))}
          </View>
        </>
      ) : null}
      {f.custom && !f.subcategoryCode ? (
        <Hint>GRIDGO will match this to a product type in your category during review.</Hint>
      ) : null}
      <Field
        label="Description"
        placeholder="Material, size and what you include"
        value={f.description}
        maxLength={500}
        onChange={(description) => update({ description })}
      />
      <View className="gg-card gap-4">
        <Row icon="h-coins" title="How do you charge?" detail={modes[mode]} onPress={chooseMode} />
        <Row
          icon="swatches"
          title="Choices and extras"
          detail={f.groups.map((g) => g.name).join(", ") || "Add a choice"}
          onPress={choicesPage}
        />
      </View>
      {unsavedModes(f).length ? (
        <Hint>
          Details from your other ways to charge stay here while you edit. Saving keeps only “{modes[mode]}”.
        </Hint>
      ) : null}
      {mode === "area" || (mode === "ask" && (tarp || f.custom || f.width)) ? (
        <Field
          label={
            mode === "ask" && !tarp
              ? "Printer width in feet (optional)"
              : "Widest your printer takes, in feet"
          }
          placeholder="1 to 20"
          value={f.width}
          inputMode="numeric"
          onChange={(width) => update({ width })}
        />
      ) : null}
      {mode === "area" ? (
        <>
          <Label>Smallest size you charge for</Label>
          <View className="flex-row gap-2">
            {(["minW", "minH"] as const).map((k) => (
              <View key={k} className="flex-1">
                <Field
                  label={k === "minW" ? "Width in feet" : "Height in feet"}
                  inputMode="decimal"
                  value={f[k]}
                  onChange={(value) => update({ [k]: value })}
                />
              </View>
            ))}
          </View>
          {milli(f.minW) > 0 && milli(f.minH) > 0 && milli(f.minW) <= Number(f.width) * 1000 ? (
            <Hint>
              Smaller prints are charged as {f.minW} × {f.minH} ft.
            </Hint>
          ) : null}
        </>
      ) : null}
      {mode === "length" ? (
        <>
          <View className="flex-row gap-2">
            {(["metre", "foot"] as const).map((unit) => (
              <Chip
                key={unit}
                selected={f.lengthUnit === unit}
                label={unit === "metre" ? "Metres" : "Feet"}
                onPress={() => update({ lengthUnit: unit })}
              />
            ))}
          </View>
          <Field
            label="Shortest length you charge for"
            inputMode="decimal"
            value={f.minLength}
            onChange={(minLength) => update({ minLength })}
          />
        </>
      ) : null}
      {mode === "unit" ? (
        <Field
          label="Unit name"
          placeholder="Ream, set or roll"
          value={f.unit}
          onChange={(unit) => update({ unit })}
        />
      ) : null}
      {mode === "pack" ? (
        <Field
          label="Pieces in each pack"
          inputMode="numeric"
          value={f.pack}
          onChange={(pack) => update({ pack })}
        />
      ) : null}
      {mode === "ask" ? (
        <>
          <Hint>Clients send the size and details. Include their selected extras when you quote.</Hint>
          {f.rush ? <Hint>{rushWithAsk}</Hint> : null}
        </>
      ) : (
        <View className="gg-card gap-3">
          {whole ? <Hint>Enter whole pesos.</Hint> : null}
          {mode !== "table" ? (
            <View className="flex-row items-center gap-2">
              <View className="w-16">
                <Label>{mode === "each" ? "From qty" : "Price"}</Label>
              </View>
              <View className="flex-1">
                <Label>You get</Label>
              </View>
              <View className="w-20">
                <Label>Clients see</Label>
              </View>
              {mode === "each" && f.tiers.length > 1 ? <View className="w-11" /> : null}
            </View>
          ) : null}
          {mode === "table" ? (
            <Matrix f={f} update={update} rates={rates} />
          ) : mode === "each" ? (
            <>
              {f.tiers.map((t, i) => (
                <View key={i} className="flex-row items-center gap-2">
                  <View className="w-16">
                    <Field
                      label={"Minimum quantity " + (i + 1)}
                      compact
                      inputMode="numeric"
                      value={t.qty}
                      onChange={(qty) => update({ tiers: replace(f.tiers, i, { ...t, qty }) })}
                    />
                  </View>
                  <View className="flex-1">
                    <MoneyField
                      size="product"
                      preserveInput
                      wholePesos={whole}
                      accessibilityLabel={"Your price " + (i + 1)}
                      value={t.price}
                      onChange={(price) => update({ tiers: replace(f.tiers, i, { ...t, price }) })}
                    />
                  </View>
                  <View className="w-20">
                    <Label>{t.price ? clientRate(rates, Number(t.qty)).client : "—"}</Label>
                    {t.price && clientRate(rates, Number(t.qty)).fee ? (
                      <Text className="text-caption text-text-secondary">
                        {clientRate(rates, Number(t.qty)).fee}
                      </Text>
                    ) : null}
                  </View>
                  {f.tiers.length > 1 ? (
                    <IconAction
                      label="×"
                      accessibilityLabel={"Remove step " + (i + 1)}
                      onPress={() => update({ tiers: without(f.tiers, i) })}
                    />
                  ) : null}
                </View>
              ))}
              {f.tiers.length < 20 ? (
                <SecondaryButton
                  label="Add a step"
                  onPress={() => update({ tiers: [...f.tiers, { qty: "", price: "" }] })}
                />
              ) : null}
            </>
          ) : (
            <View className="flex-row items-center gap-2">
              <View className="w-16">
                <Hint>
                  {mode === "area"
                    ? "Per sq ft"
                    : mode === "length"
                      ? "Per " + f.lengthUnit
                      : mode === "job"
                        ? "Job"
                        : mode === "pack"
                          ? "Pack"
                          : f.unit || "Unit"}
                </Hint>
              </View>
              <View className="flex-1">
                <MoneyField
                  size="product"
                  preserveInput
                  wholePesos={whole}
                  accessibilityLabel="Your price"
                  value={f.rates[mode] ?? ""}
                  onChange={(price) => update({ rates: { ...f.rates, [mode]: price } })}
                />
              </View>
              <View className="w-20">
                <Label>{clientRate(rates).client}</Label>
                {clientRate(rates).fee ? (
                  <Text className="text-caption text-text-secondary">{clientRate(rates).fee}</Text>
                ) : null}
              </View>
            </View>
          )}
          <Hint>
            Shown per unit for 1 item
            {example.result?.item.requiredExtraMinor
              ? " (includes " + money(example.result.item.requiredExtraMinor) + " for required choices before fees)"
              : ""}
            . Larger orders can have a lower fee rate — check Try an order below for exact totals.
          </Hint>
        </View>
      )}
      <PriceExample model={example} />
    </>
  );
}

export function Groups({ f, update }: Fields) {
  const [active, select] = useState(0);
  const projection = usePriceExample(f, true);
  return (
    <>
      <Hint>
        Enter the extra cost{" "}
        {f.mode === "ask"
          ? "for a quote"
          : f.mode === "area"
            ? "per square foot"
            : f.mode === "pack"
              ? "per pack"
              : f.mode === "length"
                ? "per " + f.lengthUnit
                : f.mode === "unit"
                  ? "per " + (f.unit || "unit")
                  : f.mode === "job"
                    ? "for the whole job"
                    : "per piece"}
        . Leave it blank for no extra cost.
      </Hint>
      {f.groups.map((g, i) => {
        const set = (change: Partial<typeof g>) =>
          update({ groups: replace(f.groups, i, { ...g, ...change }) });
        return (
          <View className="gg-card gap-3" key={i}>
            <Row
              icon="swatches"
              title={g.name || "New group"}
              detail={
                (g.kind === "spec" ? "Required" : "Optional") +
                " · " +
                g.options.filter((o) => o.active).length +
                " on"
              }
              onPress={() => select(active === i ? -1 : i)}
            />
            {i === active ? (
              <>
                <Field
                  label="Group name"
                  value={g.name}
                  placeholder="Size, colour or finish"
                  onChange={(name) => set({ name })}
                />
                <View className="flex-row flex-wrap gap-2">
                  <Chip
                    label="Client must choose"
                    selected={g.kind === "spec"}
                    onPress={() => set({ kind: "spec" })}
                  />
                  <Chip
                    label="Client can add"
                    selected={g.kind === "addon"}
                    onPress={() => set({ kind: "addon" })}
                  />
                </View>
                <Label>Offer · Choice · Extra</Label>
                {g.options.map((o, j) => {
                  const client = projection.result?.item.groups
                    .flatMap((group) => group.options)
                    .find((option) => option.id === o.id);
                  const edit = (change: Partial<typeof o>) =>
                    set({ options: replace(g.options, j, { ...o, ...change }) });
                  return (
                    <View key={o.id} className="flex-row items-center gap-2">
                      <ProductSwitch
                        accessibilityLabel={"Offer " + (o.name || "choice " + (j + 1))}
                        value={o.active}
                        onValueChange={(value) => edit({ active: value })}
                      />
                      <View className="min-w-0 flex-1">
                        <Field
                          compact
                          label={"Choice " + (j + 1)}
                          placeholder="Name"
                          value={o.name}
                          onChange={(name) => edit({ name })}
                        />
                      </View>
                      <View className="w-28">
                        <MoneyField
                          size="product"
                          preserveInput
                          accessibilityLabel={"Extra " + (j + 1)}
                          value={o.extra}
                          onChange={(extra) => edit({ extra })}
                        />
                        {client && o.active && o.extra ? (
                          <Hint>
                            {client.clientExtraMinor
                              ? "Est. +" + money(client.clientExtraMinor) + " at 1 unit"
                              : "Included in client price"}
                          </Hint>
                        ) : null}
                      </View>
                    </View>
                  );
                })}
                {g.options.length < 20 ? (
                  <SecondaryButton
                    label="Add a choice"
                    onPress={() => set({ options: [...g.options, newOption()] })}
                  />
                ) : null}
                {f.groups.length > 1 ? (
                  <SecondaryButton
                    label="Remove group"
                    onPress={() => {
                      update({ groups: without(f.groups, i) });
                      select(0);
                    }}
                  />
                ) : null}
              </>
            ) : null}
          </View>
        );
      })}
      {f.groups.length < 6 ? (
        <SecondaryButton
          label="Add a group"
          onPress={() => {
            select(f.groups.length);
            update({ groups: [...f.groups, { name: "", kind: "addon", options: [newOption()] }] });
          }}
        />
      ) : null}
    </>
  );
}
