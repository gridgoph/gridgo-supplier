import { useState } from "react";
import { Text, View } from "react-native";
import { MoneyField } from "@/components/controls/MoneyField";
import { SegmentedControl } from "@/components/controls/SegmentedControl";
import { ProductionTimePicker } from "@/components/listing/ProductionTimeField";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { rushPatch, rushTimeProblem, usualMinimum, type PriceEditorProps } from "@/lib/finishing";
import { unitLine } from "@/lib/listings";
import { saveListing } from "@/lib/listingsApi";
import { formatPhpShort, parseMoney } from "@/lib/money";
import { DEFAULT_SAME_DAY, timeKey, timeLabel } from "@/lib/productionDays";
import { askConfirm } from "@/store/sheets";

export function RushPrices({ item, visible, busy, save }: PriceEditorProps) {
  const [time, setTime] = useState(DEFAULT_SAME_DAY);
  const [flat, setFlat] = useState(true);
  const [charge, setCharge] = useState("");
  const [rate, setRate] = useState("");
  const price = flat ? charge : rate;
  const setPrice = flat ? setCharge : setRate;
  if (!visible) return null;
  const unit = unitLine(item);
  const usual = usualMinimum(item);
  const problem = rushTimeProblem(item, time);
  const amount = parseMoney(price);
  const minor = amount.ok ? amount.minor : null;

  async function add() {
    if (minor == null || (!flat && !minor) || problem) return;
    const tier = {
      id: `rush_${timeKey(time)}`, label: `Rush · ${timeLabel(time)}`, turnaround: time,
      priceMinor: flat ? null : minor, surchargeMinor: flat ? minor : null,
    };
    if (await save(() => saveListing(item, rushPatch(item, [...item.speedTiers, tier])))) setPrice("");
  }

  async function remove(id: string, label: string) {
    if (await askConfirm({
      question: `Remove ${label}?`, consequence: "This speed will no longer be offered on new orders after review.",
      confirmLabel: "Remove speed", cancelLabel: "Keep speed", destructive: true,
    })) {
      await save(() => saveListing(item, rushPatch(item, item.speedTiers.filter(tier => tier.id !== id))));
    }
  }

  return <>
    <Text className="text-body text-text-secondary">
      Without a rush price, you won’t receive rush orders for a date the client picks.
    </Text>
    {usual ? <Text className="text-body font-bold text-text-primary">Shortest usual time · {timeLabel(usual)}</Text> : null}
    {item.speedTiers.map(tier => (
      <View className="gg-card gap-2" key={tier.id}>
        <Text className="text-body-lg font-bold text-text-primary">{tier.label}</Text>
        <Text className="text-body text-text-secondary">
          {timeLabel(tier.turnaround)} · {tier.priceMinor != null ? `${formatPhpShort(tier.priceMinor)} ${unit}`
            : tier.surchargeMinor != null ? `+${formatPhpShort(tier.surchargeMinor)} per order` : "No rush price"}
        </Text>
        <SecondaryButton label="Remove speed" accessibilityLabel={`Remove ${tier.label}`} disabled={busy}
          onPress={() => void remove(tier.id, tier.label)} />
      </View>
    ))}
    <Text className="text-body-lg font-bold text-text-primary">Faster speed</Text>
    <ProductionTimePicker time={time} onChange={setTime} dayMinutes={item.productionDayMinutes ?? undefined}
      accessibilityLabel="Rush production time" unitLabel="Rush time unit" disabled={busy} />
    {problem ? <Text className="text-body text-text-secondary">{problem}</Text> : null}
    <SegmentedControl accessibilityLabel="Rush price type" value={flat ? "flat" : "rate"}
      onChange={value => setFlat(value === "flat")} disabled={busy}
      options={[{ value: "flat", label: "Extra charge" }, { value: "rate", label: "New rate" }]} />
    <Text className="text-body text-text-secondary">{flat ? "Add once to the order" : `Replace your usual rate ${unit}`}</Text>
    <MoneyField value={price} onChange={setPrice} editable={!busy} accessibilityLabel="Rush price" />
    {!amount.ok || (!flat && minor === 0) ? (
      <Text className="text-body text-error">{amount.ok ? "Enter a rate above zero." : amount.error}</Text>
    ) : null}
    <PrimaryButton label={busy ? "Saving…" : "Save rush price"} onPress={() => void add()}
      disabled={busy || !!problem || minor == null || (!flat && !minor)} />
  </>;
}
