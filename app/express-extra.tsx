import { useState } from "react";
import { Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";

import { MoneyField } from "@/components/controls/MoneyField";
import { OptionList } from "@/components/controls/OptionList";
import { Stepper } from "@/components/controls/Stepper";
import { TextField } from "@/components/controls/TextField";
import { PrimaryButton } from "@/components/PrimaryButton";
import { Pressable } from "@/components/Pressable";
import { SecondaryButton } from "@/components/SecondaryButton";
import { SheetSurface } from "@/components/SheetSurface";
import { useChatAgreement } from "@/hooks/useChatAgreement";
import { useJob } from "@/hooks/useJob";
import * as api from "@/lib/api";
import { expressExtrasError } from "@/lib/apiErrors";
import { isFixedPriceExpress } from "@/lib/expressOrder";
import {
  EXTRA_LABEL_MAX,
  EXTRA_PRESETS,
  EXTRA_QUANTITY_MAX,
  EXTRAS_MAX,
  canEditExtras,
  extraKey,
  nextExtras,
  shopExtrasOf,
} from "@/lib/expressExtras";
import { formatPhpShort, parseMoney } from "@/lib/money";
import { useExtraAgreements } from "@/store/expressExtras";

/**
 * "+ Add extra" on a new Express job (report 2F969819 screen 2.0.3): a bottom
 * panel over the new-job card, so the clock stays in view. What it is, how
 * many, the price each, and which of the client's messages agreed to it.
 * GRIDGO adds it to the client's total, marked "added by shop", before the
 * client pays.
 */
export default function AddExtraSheet() {
  const params = useLocalSearchParams<{ orderId?: string }>();
  const orderId = typeof params.orderId === "string" ? params.orderId : "";
  const { job } = useJob(orderId || undefined);
  const editable = canEditExtras(job);
  const { candidates, loaded } = useChatAgreement(orderId, editable);
  const remember = useExtraAgreements((s) => s.remember);
  const known = useExtraAgreements((s) => s.byOrder[orderId]) ?? NO_AGREEMENTS;

  const [label, setLabel] = useState<string>(EXTRA_PRESETS[0]);
  const [quantity, setQuantity] = useState(1);
  const [price, setPrice] = useState("");
  const [agreed, setAgreed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chosen = agreed ?? candidates[0]?.id ?? null;
  const parsed = parseMoney(price);
  const unitMinor = parsed.ok ? parsed.minor : null;
  const extras = shopExtrasOf(job);
  const full = (extras?.items.length ?? 0) >= EXTRAS_MAX;
  const name = label.trim();
  const ready = editable && !full && Boolean(name) && unitMinor != null && unitMinor > 0 && chosen != null;

  async function add() {
    if (!ready || busy || !job || unitMinor == null || !chosen) return;
    setBusy(true);
    setError(null);
    const item = { label: name, quantity, unitPriceMinor: unitMinor };
    try {
      await api.setExpressExtras(job.id, extras?.version ?? 0, nextExtras(extras?.items ?? [], { add: item }, chosen, known));
      remember(job.id, extraKey(item), chosen);
      router.back();
    } catch (e) {
      setError(expressExtrasError(e));
    } finally {
      setBusy(false);
    }
  }

  if (isFixedPriceExpress(job)) {
    return (
      <SheetSurface title="Listed price" footer={<SecondaryButton label="Close" onPress={() => router.back()} />}>
        <Text className="text-body text-text-secondary">This job uses your listed price. You can&apos;t add extras.</Text>
      </SheetSurface>
    );
  }

  return (
    <SheetSurface
      title="Add an extra"
      body="Only what you agreed with the client in chat."
      footer={
        ready ? (
          <PrimaryButton
            label={busy ? "Adding…" : `Add extra · ${formatPhpShort(unitMinor * quantity)}`}
            disabled={busy}
            onPress={() => void add()}
            testID="express-extra-add"
          />
        ) : (
          <SecondaryButton label="Close" onPress={() => router.back()} />
        )
      }
    >
      <KeyboardAvoidingView behavior="padding">
        <View className="gap-4">
          <View className="flex-row flex-wrap gap-2">
            {EXTRA_PRESETS.map((preset) => {
              const selected = preset === label;
              return (
                <Pressable
                  key={preset}
                  onPress={() => setLabel(preset)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  className={
                    selected
                      ? "gg-touch justify-center rounded-pill bg-accent px-4"
                      : "gg-touch justify-center rounded-pill border border-outline px-4"
                  }
                >
                  <Text className={selected ? "text-body font-medium text-accent-on" : "text-body text-text-primary"}>
                    {preset}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <TextField
            value={label}
            onChange={(text) => setLabel(text.slice(0, EXTRA_LABEL_MAX))}
            placeholder="What is it?"
            accessibilityLabel="What the extra is"
          />
          <View className="flex-row items-center justify-between gap-3">
            <Text className="text-body text-text-secondary">How many</Text>
            <Stepper value={quantity} onChange={setQuantity} min={1} max={EXTRA_QUANTITY_MAX} accessibilityLabel="How many" />
          </View>
          <View className="gap-1">
            <Text className="text-body text-text-secondary">Price each</Text>
            <MoneyField value={price} onChange={setPrice} accessibilityLabel="Price each" placeholder="1.00" />
            {!parsed.ok ? <Text className="text-caption text-error">{parsed.error}</Text> : null}
          </View>
          <View className="gap-2">
            <Text className="text-body text-text-secondary">The client agreed in this message</Text>
            {loaded && !candidates.length ? (
              <Text className="text-body text-text-muted" testID="express-extra-no-message">
                The client has not written yet. Extras need their message in chat first.
              </Text>
            ) : (
              <OptionList
                options={candidates.slice(0, 3).map((message) => ({ value: message.id, label: `“${message.body}”` }))}
                value={chosen}
                onChange={setAgreed}
                accessibilityLabel="The client's message that agreed to it"
              />
            )}
          </View>
          {!editable && job ? (
            <Text className="text-body text-text-secondary">This job is no longer waiting for your answer.</Text>
          ) : null}
          {full ? <Text className="text-body text-text-secondary">A job can carry up to {EXTRAS_MAX} extras.</Text> : null}
          {error ? (
            <Text className="text-body text-error" accessibilityRole="alert">
              {error}
            </Text>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </SheetSurface>
  );
}

/** Nothing remembered yet; one shared empty map, so the store selector stays stable. */
const NO_AGREEMENTS: Record<string, string> = {};
