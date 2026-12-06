import { useState } from "react";
import { Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";

import { TextField } from "@/components/controls/TextField";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { SheetSurface } from "@/components/SheetSurface";
import { ROW_NAME_MAX, validateRowName } from "@/lib/addProductsPricing";
import { useAddProducts } from "@/store/addProducts";

/**
 * Rename a `renamable: true` row (e.g. Plans "you call it: Blueprint").
 * Clearing the field restores the default server row label.
 */
export default function AddProductsRenameRowSheet() {
  const params = useLocalSearchParams<{ serviceId?: string; rowKey?: string }>();
  const serviceId = typeof params.serviceId === "string" ? params.serviceId : "";
  const rowKey = typeof params.rowKey === "string" ? params.rowKey : "";

  const service = useAddProducts(
    (s) => s.catalogue?.services.find((item) => item.id === serviceId) ?? null,
  );
  const row = service?.table?.rows.find((r) => r.key === rowKey && r.renamable) ?? null;
  const existing = useAddProducts((s) => (serviceId ? s.drafts[serviceId]?.rowNames[rowKey] : undefined));
  const setRowName = useAddProducts((s) => s.setRowName);

  const [raw, setRaw] = useState(existing ?? "");
  const checked = validateRowName(raw);

  if (!service || !row) {
    return (
      <SheetSurface
        title="Row name"
        body="Go back and pick a row first."
        onClose={() => router.back()}
        footer={<SecondaryButton label="Close" onPress={() => router.back()} />}
      />
    );
  }

  const activeService = service;
  const activeRow = row;

  function apply() {
    if (!checked.ok) return;
    setRowName(activeService, activeRow.key, checked.value);
    router.back();
  }

  return (
    <SheetSurface
      title={`What do you call ${activeRow.label}?`}
      body={`Students see your name and the type, for example Blueprint (${activeRow.label}).`}
      onClose={() => router.back()}
      footer={
        <>
          {checked.ok ? (
            <PrimaryButton
              label={checked.value ? "Save name" : "Use default name"}
              onPress={apply}
              testID="rename-row-save"
            />
          ) : null}
          <SecondaryButton label="Cancel" onPress={() => router.back()} />
        </>
      }
    >
      <KeyboardAvoidingView behavior="padding">
        <View className="gap-1.5">
          <Text className="text-body text-text-secondary">Your name (optional)</Text>
          <TextField
            value={raw}
            onChange={setRaw}
            kind="text"
            placeholder="e.g. Blueprint"
            accessibilityLabel="Your name (optional)"
            returnKeyType="done"
            onSubmit={apply}
          />
          {!checked.ok ? (
            <Text className="text-caption text-error" accessibilityRole="alert">
              {checked.error}
            </Text>
          ) : (
            <Text className="text-caption text-text-muted">
              {`Up to ${ROW_NAME_MAX} characters. Leave blank to clear.`}
            </Text>
          )}
        </View>
      </KeyboardAvoidingView>
    </SheetSurface>
  );
}
