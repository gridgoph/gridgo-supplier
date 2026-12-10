import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AddProductsProgress } from "@/components/addProducts/AddProductsProgress";
import { FilesScopeChoice, FilesServiceTabs, FormatChipCard } from "@/components/addProducts/FilesControls";
import { ErrorNotice } from "@/components/ErrorNotice";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SkeletonBlock } from "@/components/Skeleton";
import { spacing } from "@/constants/theme";
import { useAddProductsStep } from "@/hooks/useAddProductsStep";
import { ADD_PRODUCTS_COPY, resolvePriceSequence } from "@/lib/addProducts";
import { serviceShortName } from "@/lib/addProductsPricing";
import { FILE_CHIPS, LINK_CHIPS, filesClientsSee, formatCodesForService, type FilesMode } from "@/lib/addProductsSave";
import { offlineMessage } from "@/lib/apiErrors";
import { useAddProducts, useAllPicked, useShownFiles, useVisitField } from "@/store/addProducts";

const COPY = ADD_PRODUCTS_COPY.files;

const MODES = [
  { value: "same_for_all", label: COPY.sameForAll },
  { value: "just_this", label: COPY.justThis },
] as const;

/**
 * Add products: "Files you accept" (gridgo-supplier#347, PR A3; reference
 * image 5). Nothing is sent from here: the choice is kept for the visit and
 * goes out with "Save and go live" in the one save. "Same for all my services"
 * becomes the shop-wide set on every service line; "Just this service" stays
 * on the listings saved in this visit. It opens on the shop's current files
 * ("Same for all my services" only when every selected service accepts
 * identical file types, otherwise "Just this service"; CEO answers of 7 Dec
 * 2026 Q1 and 8 Dec 2026 3A) and, left untouched, changes none of them.
 */
export default function AddProductsFilesScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ category?: string; services?: string }>();
  const { ready, liveGen, catalogue, loadStatus, loadError, retry } = useAddProductsStep();
  const allPicked = useAllPicked();
  const editSaved = useVisitField((s) => s.editSaved, false);
  const refusal = useVisitField((s) => (s.refusal?.step === "files" ? s.refusal : null), null);
  const setFilesMode = useAddProducts((s) => s.setFilesMode);
  const toggleFileFormat = useAddProducts((s) => s.toggleFileFormat);
  // The shop's current files come from its service lines: nothing here can change until they are read,
  // so the first change and the save are measured against the same baseline (review of #364, 2).
  const linesKnown = useVisitField((s) => s.lines !== null, false);
  const linesFailed = useVisitField((s) => s.linesFailed, false);
  const checking = useVisitField((s) => s.checking, false);

  // "Just this service" covers every service saved in this visit: with more than one, they are named (review B7).
  const sequence = ready
    ? resolvePriceSequence(
        catalogue,
        {
          category: typeof params.category === "string" ? params.category : undefined,
          services: typeof params.services === "string" ? params.services : undefined,
        },
        allPicked,
        editSaved,
      )
    : [];
  // The shop's current files until it changes one (CEO answers of 7 Dec 2026 Q1 and 8 Dec 2026 3A).
  const files = useShownFiles(sequence);
  const multiJustThis = files.mode === "just_this" && sequence.length > 1;
  const scopeNames = multiJustThis ? sequence.map(serviceShortName).join(", ") : null;
  const [pickedTab, setPickedTab] = useState<{ serviceId: string; refusalKey: string | null } | null>(null);
  const refusalKey = refusal ? `${refusal.serviceId ?? ""}:${refusal.formatCode ?? ""}:${refusal.message}` : null;
  const preferredServiceId =
    pickedTab && pickedTab.refusalKey === refusalKey
      ? pickedTab.serviceId
      : (refusal?.serviceId ?? pickedTab?.serviceId ?? null);
  const activeService = multiJustThis
    ? (sequence.find((service) => service.id === preferredServiceId) ?? sequence[0] ?? null)
    : (sequence[0] ?? null);
  const activeServiceId = activeService?.id ?? null;

  const activeCodes = formatCodesForService(files, activeServiceId);
  const activeRefusedCode =
    refusal && (!refusal.serviceId || refusal.serviceId === activeServiceId) ? refusal.formatCode : null;
  const canSave = multiJustThis
    ? sequence.every((service) => formatCodesForService(files, service.id).length > 0)
    : activeCodes.length > 0;
  const clientsSeeLabel =
    multiJustThis && activeService ? `${COPY.clientsSee} · ${serviceShortName(activeService)}` : COPY.clientsSee;

  function goToReview() {
    const scope: Record<string, string> = {};
    if (typeof params.services === "string") scope.services = params.services;
    else if (typeof params.category === "string") scope.category = params.category;
    router.push({ pathname: "/shop/add-products/review", params: scope } as unknown as Href);
  }

  return (
    <View className="gg-screen">
      <ScrollView contentContainerStyle={{ paddingBottom: spacing.lg }}>
        <View className="gg-page gap-4 pt-4">
          <View className="gap-2">
            <AddProductsProgress step={3} label={COPY.progress} />
            <View className="gap-1">
              <Text className="text-h1 text-text-primary">{COPY.title}</Text>
              <Text className="text-body text-text-secondary">{COPY.lede}</Text>
            </View>
          </View>

          {!ready && loadStatus !== "failed" ? (
            <View className="gap-3" testID="add-products-loading">
              <SkeletonBlock className="h-56 w-full rounded-card" />
            </View>
          ) : null}
          {!ready && loadStatus === "failed" && loadError ? <ErrorNotice message={loadError} onRetry={retry} /> : null}

          {ready ? (
            <>
              {refusal ? <ErrorNotice message={refusal.message} announce /> : null}
              {!linesKnown && linesFailed ? (
                <ErrorNotice
                  message={offlineMessage("load your services")}
                  onRetry={checking ? undefined : () => void useAddProducts.getState().recheckLines(liveGen)}
                  retryLabel={ADD_PRODUCTS_COPY.review.checkLinesAgain}
                />
              ) : null}
              <View className="gap-2">
                <FilesScopeChoice<FilesMode>
                  options={MODES}
                  value={files.mode}
                  onChange={(mode) =>
                    setFilesMode(
                      mode,
                      files,
                      sequence.map((service) => service.id),
                      activeServiceId ?? undefined,
                    )
                  }
                  accessibilityLabel={COPY.title}
                  disabled={!linesKnown}
                />
                {scopeNames ? (
                  <Text className="text-body text-text-secondary" testID="files-scope-names">
                    {scopeNames}
                  </Text>
                ) : null}
                {multiJustThis && activeServiceId ? (
                  <FilesServiceTabs
                    services={sequence.map((service) => ({
                      id: service.id,
                      label: serviceShortName(service),
                    }))}
                    value={activeServiceId}
                    onChange={(serviceId) => setPickedTab({ serviceId, refusalKey })}
                    disabled={!linesKnown}
                  />
                ) : null}
              </View>
              <FormatChipCard
                icon="upload"
                title={COPY.uploadTitle}
                hint={COPY.uploadHint}
                chips={FILE_CHIPS}
                ticked={activeCodes}
                refusedCode={activeRefusedCode}
                onToggle={(code) => toggleFileFormat(code, files, activeServiceId ?? undefined)}
                disabled={!linesKnown}
                testID="files-upload-card"
              />
              <FormatChipCard
                icon="link"
                title={COPY.linksTitle}
                hint={COPY.linksHint}
                chips={LINK_CHIPS}
                ticked={activeCodes}
                refusedCode={activeRefusedCode}
                onToggle={(code) => toggleFileFormat(code, files, activeServiceId ?? undefined)}
                disabled={!linesKnown}
                testID="files-links-card"
              />
              <Text className="text-body text-text-muted">{COPY.helper}</Text>
            </>
          ) : null}
        </View>
      </ScrollView>

      {ready ? (
        <View
          className="gap-2.5 border-t border-outline-subtle bg-surface px-4 pt-3"
          style={{ paddingBottom: insets.bottom + spacing.md }}
        >
          <View className="flex-row items-baseline justify-between gap-3">
            <Text className="shrink-0 text-body text-text-muted">{clientsSeeLabel}</Text>
            <Text className="min-w-0 flex-1 text-right text-body text-text-primary" testID="files-clients-see">
              {filesClientsSee(activeCodes)}
            </Text>
          </View>
          {/* GRIDGO takes at least one file type or link; with none ticked there is nothing to save. */}
          {canSave ? (
            <PrimaryButton label={COPY.save} hint={COPY.saveLocal} testID="files-save" onPress={goToReview} />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
