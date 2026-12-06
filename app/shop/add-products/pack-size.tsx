import { useState } from "react";
import { Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";

import { TextField } from "@/components/controls/TextField";
import { Pressable } from "@/components/Pressable";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { SheetSurface } from "@/components/SheetSurface";
import {
  PACK_SIZE_PRESETS,
  defaultServiceDraft,
  validatePackQty,
} from "@/lib/addProductsPricing";
import { useAddProducts } from "@/store/addProducts";

/**
 * Editable pack / box size sheet opened from the pencil chip on the Price step.
 * Presented as a native formSheet (`app/shop/_layout.tsx`) so hardware back,
 * drag-to-dismiss and the keyboard work while preserving the grid behind it.
 */
export default function AddProductsPackSizeSheet() {
  const params = useLocalSearchParams<{ serviceId?: string; unitCode?: string }>();
  const serviceId = typeof params.serviceId === "string" ? params.serviceId : "";
  const unitCode = params.unitCode === "box" ? "box" : "pack";
  const noun = unitCode === "box" ? "Box" : "Pack";

  const service = useAddProducts(
    (s) => s.catalogue?.services.find((item) => item.id === serviceId) ?? null,
  );
  const storedDraft = useAddProducts((s) => (serviceId ? s.drafts[serviceId] : undefined));
  const setPackSize = useAddProducts((s) => s.setPackSize);

  const initialQty = (() => {
    if (!service) return 100;
    const draft = storedDraft ?? defaultServiceDraft(service);
    if (draft.packSizes[unitCode]) return draft.packSizes[unitCode]!;
    if (draft.unit.code === unitCode && draft.unit.packQty) return draft.unit.packQty;
    const choice = service.units?.choices.find((c) => c.code === unitCode);
    return choice?.packQty ?? 100;
  })();

  const [raw, setRaw] = useState(String(initialQty));
  const checked = validatePackQty(raw);

  if (!service) {
    return (
      <SheetSurface
        title={`${noun} size`}
        body="Go back and pick a service first."
        onClose={() => router.back()}
        footer={<SecondaryButton label="Close" onPress={() => router.back()} />}
      />
    );
  }

  const activeService = service;

  function apply() {
    if (!checked.ok) return;
    setPackSize(activeService, unitCode, checked.value);
    router.back();
  }

  return (
    <SheetSurface
      title={`${noun} size`}
      body={`How many pieces are in one ${unitCode}? Every price in the table is for one ${unitCode}.`}
      onClose={() => router.back()}
      footer={
        <>
          {checked.ok ? (
            <PrimaryButton
              label={`Use ${noun} of ${checked.value}`}
              onPress={apply}
              testID="pack-size-save"
            />
          ) : null}
          <SecondaryButton label="Cancel" onPress={() => router.back()} />
        </>
      }
    >
      <KeyboardAvoidingView behavior="padding">
        <View className="gap-4">
          <View className="flex-row flex-wrap gap-2">
            {PACK_SIZE_PRESETS.map((preset) => {
              const selected = checked.ok && checked.value === preset;
              return (
                <Pressable
                  key={preset}
                  onPress={() => setRaw(String(preset))}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  className={
                    selected
                      ? "gg-touch items-center justify-center rounded-pill bg-accent px-4"
                      : "gg-touch items-center justify-center rounded-pill border border-outline bg-surface px-4"
                  }
                  testID={`pack-preset-${preset}`}
                >
                  <Text
                    className={
                      selected ? "text-body font-bold text-accent-on" : "text-body text-text-primary"
                    }
                  >
                    {preset}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View className="gap-1.5">
            <Text className="text-body text-text-secondary">{`Pieces per ${unitCode}`}</Text>
            <TextField
              value={raw}
              onChange={setRaw}
              kind="count"
              placeholder="100"
              accessibilityLabel={`Pieces per ${unitCode}`}
              returnKeyType="done"
              onSubmit={apply}
            />
            {!checked.ok ? (
              <Text className="text-caption text-error" accessibilityRole="alert">
                {checked.error}
              </Text>
            ) : null}
          </View>
        </View>
      </KeyboardAvoidingView>
    </SheetSurface>
  );
}
