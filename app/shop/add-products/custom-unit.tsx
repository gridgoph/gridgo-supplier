import { useState } from "react";
import { Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";

import { TextField } from "@/components/controls/TextField";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { SheetSurface } from "@/components/SheetSurface";
import {
  CUSTOM_UNIT_MAX,
  defaultServiceDraft,
  validateCustomUnit,
} from "@/lib/addProductsPricing";
import { useAddProducts } from "@/store/addProducts";

/**
 * Custom unit sheet opened from "+ Other" on the Price step.
 * Accepts a unit name (1–20 chars, e.g. "Ream", "Roll") and an optional
 * pieces-per-unit count (2–10,000, or blank for single-unit pricing).
 */
export default function AddProductsCustomUnitSheet() {
  const params = useLocalSearchParams<{ serviceId?: string }>();
  const serviceId = typeof params.serviceId === "string" ? params.serviceId : "";

  const service = useAddProducts(
    (s) => s.catalogue?.services.find((item) => item.id === serviceId) ?? null,
  );
  const storedDraft = useAddProducts((s) => (serviceId ? s.drafts[serviceId] : undefined));
  const setCustomUnit = useAddProducts((s) => s.setCustomUnit);

  const initial = (() => {
    if (!service) return { name: "", packQty: "" };
    const draft = storedDraft ?? defaultServiceDraft(service);
    if (draft.unit.code === "custom") {
      return {
        name: draft.unit.customName ?? "",
        packQty: draft.unit.packQty ? String(draft.unit.packQty) : "",
      };
    }
    return { name: "", packQty: "" };
  })();

  const [name, setName] = useState(initial.name);
  const [packQty, setPackQty] = useState(initial.packQty);
  const [touched, setTouched] = useState(false);

  const checked = validateCustomUnit(name, packQty);

  if (!service) {
    return (
      <SheetSurface
        title="Custom unit"
        body="Go back and pick a service first."
        onClose={() => router.back()}
        footer={<SecondaryButton label="Close" onPress={() => router.back()} />}
      />
    );
  }

  const activeService = service;

  function apply() {
    setTouched(true);
    if (!checked.ok) return;
    setCustomUnit(activeService, checked.name, checked.packQty);
    router.back();
  }

  const showNameError = !checked.ok && checked.field === "name" && (touched || name.length > CUSTOM_UNIT_MAX);
  const showQtyError = !checked.ok && checked.field === "packQty";

  return (
    <SheetSurface
      title="Custom unit"
      body="Name the unit shown in every price box, such as roll, ream or bundle."
      onClose={() => router.back()}
      footer={
        <>
          {checked.ok ? (
            <PrimaryButton
              label={checked.packQty ? `Use ${checked.name} of ${checked.packQty}` : `Use ${checked.name}`}
              onPress={apply}
              testID="custom-unit-save"
            />
          ) : null}
          <SecondaryButton label="Cancel" onPress={() => router.back()} />
        </>
      }
    >
      <KeyboardAvoidingView behavior="padding">
        <View className="gap-4">
          <View className="gap-1.5">
            <Text className="text-body text-text-secondary">Unit name</Text>
            <TextField
              value={name}
              onChange={(next) => {
                setTouched(true);
                setName(next);
              }}
              kind="text"
              placeholder="e.g. ream, roll, bundle"
              accessibilityLabel="Unit name"
              returnKeyType="next"
            />
            {showNameError ? (
              <Text className="text-caption text-error" accessibilityRole="alert">
                {checked.error}
              </Text>
            ) : null}
          </View>

          <View className="gap-1.5">
            <Text className="text-body text-text-secondary">Pieces per unit (optional)</Text>
            <TextField
              value={packQty}
              onChange={setPackQty}
              kind="count"
              placeholder="Leave blank for a single unit"
              accessibilityLabel="Pieces per unit (optional)"
              returnKeyType="done"
              onSubmit={apply}
            />
            {showQtyError ? (
              <Text className="text-caption text-error" accessibilityRole="alert">
                {checked.error}
              </Text>
            ) : null}
          </View>

          {checked.ok ? (
            <Text className="text-caption text-text-muted">
              {checked.packQty
                ? `Every box will show /${checked.name.toLowerCase()} (pack of ${checked.packQty}).`
                : `Every box will show /${checked.name.toLowerCase()}.`}
            </Text>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </SheetSurface>
  );
}
