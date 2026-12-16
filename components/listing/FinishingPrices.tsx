import { useState } from "react";
import { Text, View } from "react-native";
import { MoneyField } from "@/components/controls/MoneyField";
import { TextField } from "@/components/controls/TextField";
import { Pressable } from "@/components/Pressable";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import type { PriceEditorProps } from "@/lib/finishing";
import { addOns, LISTING_CAPS, unitLine } from "@/lib/listings";
import { addGroup, addOption, saveOption } from "@/lib/listingsApi";
import { formatPhpShort, moneyInputValue, parseMoney } from "@/lib/money";

export function FinishingPrices({ item, visible, busy, save }: PriceEditorProps) {
  const [name, setName] = useState("");
  const [choice, setChoice] = useState("");
  const [price, setPrice] = useState("");
  const [groupId, setGroupId] = useState<string | null>(null);
  const [optionId, setOptionId] = useState<string | null>(null);
  if (!visible) return null;
  const groups = addOns(item).filter(g => g.id !== item.template?.groupId);
  const group = groups.find(g => g.id === groupId);
  const amount = parseMoney(price);
  const editing = groupId != null || !!(name || choice || price);
  const full = item.groups.length >= LISTING_CAPS.specGroups;
  const stale = groupId && (!group || (optionId && !group.options.some(o => o.id === optionId)));
  const valid = !stale && (group || (!full && name.trim())) && choice.trim() && amount.ok && amount.minor != null;

  function reset() {
    setName("");
    setChoice("");
    setPrice("");
    setGroupId(null);
    setOptionId(null);
  }

  async function submit() {
    if (!valid || !amount.ok || amount.minor == null) return;
    const input = { label: choice.trim(), priceModifierMinor: amount.minor };
    const ok = await save(() => group
      ? optionId ? saveOption(group, optionId, input) : addOption(group, input)
      : addGroup(item, { name: name.trim(), kind: "addon", required: false, firstOption: input }));
    if (ok) reset();
  }

  return <>
    <Text className="text-body text-text-secondary">
      Clients can choose a finish or skip it. Set the extra price {unitLine(item)}. Enter 0 for a finish you include.
    </Text>
    {groups.length && !editing ? (
      <Text className="text-caption text-text-secondary">Tap a choice to edit its price.</Text>
    ) : null}
    {groups.map(g => (
      <View key={g.id} className="gg-card gap-2">
        <Text className="text-body-lg font-bold text-text-primary">{g.name}</Text>
        {g.options.map(option => (
          <Pressable key={option.id} accessibilityRole="button" accessibilityLabel={`Edit ${option.label} price`}
            disabled={busy || editing || !!option.priceMultiplierBps || option.priceModifierMinor < 0}
            onPress={() => {
              setGroupId(g.id);
              setOptionId(option.id);
              setChoice(option.label);
              setPrice(moneyInputValue(option.priceModifierMinor));
            }}
            className="min-h-11 flex-row flex-wrap items-center justify-between gap-2 border-t border-outline-subtle">
            <Text className="shrink text-body text-text-primary">{option.label}</Text>
            <Text className="text-body font-bold text-text-primary">
              {option.priceMultiplierBps ? "Multiplier" : formatPhpShort(option.priceModifierMinor)}
            </Text>
          </Pressable>
        ))}
        {!editing && g.options.length < LISTING_CAPS.optionsPerGroup ? (
          <SecondaryButton label={`Add choice to ${g.name}`} disabled={busy} onPress={() => setGroupId(g.id)} />
        ) : null}
      </View>
    ))}
    {groupId || !full ? <View className="gap-2">
      <Text className="text-body-lg font-bold text-text-primary">{group ? group.name : "New finish"}</Text>
      {!groupId ? <TextField value={name} editable={!busy} accessibilityLabel="Finish name" placeholder="Finish name, e.g. Fold"
        onChange={v => setName(v.slice(0, LISTING_CAPS.nameChars))} /> : null}
      <TextField value={choice} editable={!busy} accessibilityLabel="Choice" placeholder="Choice, e.g. Half fold"
        onChange={v => setChoice(v.slice(0, LISTING_CAPS.optionLabelChars))} />
      <Text className="text-body text-text-secondary">Extra price {unitLine(item)}</Text>
      <MoneyField value={price} editable={!busy} onChange={setPrice} accessibilityLabel="Finishing price" />
      {!amount.ok ? <Text className="text-body text-error">{amount.error}</Text> : null}
      {stale ? <Text className="text-body text-error">That choice is no longer on this product.</Text> : null}
      <PrimaryButton label={busy ? "Saving…" : "Save finish"} disabled={busy || !valid} onPress={() => void submit()} />
      {editing ? <SecondaryButton label="Cancel edit" disabled={busy} onPress={reset} /> : null}
    </View> : <Text className="text-body text-text-secondary">All six groups are in use.</Text>}
  </>;
}
