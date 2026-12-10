import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AddProductsProgress } from "@/components/addProducts/AddProductsProgress";
import {
  MinimumOrderCard,
  PriceNoteCard,
  PriceUnitBar,
  ReadyInChips,
} from "@/components/addProducts/PriceControls";
import { PriceGrid } from "@/components/addProducts/PriceGrid";
import { EmptyState } from "@/components/EmptyState";
import { ErrorNotice } from "@/components/ErrorNotice";
import { FormScrollView } from "@/components/FormScrollView";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SkeletonBlock } from "@/components/Skeleton";
import { spacing } from "@/constants/theme";
import {
  ADD_PRODUCTS_COPY as COPY,
  resolvePriceSequence,
  type AddProductsTableRow,
} from "@/lib/addProducts";
import {
  clientsSeeParts,
  priceNextButtonLabel,
  priceTableSubtitle,
  serviceShortName,
} from "@/lib/addProductsPricing";
import { unshownPricesLine } from "@/lib/addProductsSave";
import { liveGeneration } from "@/lib/live";
import {
  useAddProducts,
  useAddProductsVisit,
  useAllPicked,
  useServiceDraft,
  useServicePrefill,
  useVisitField,
} from "@/store/addProducts";

const OLD_FLOW = "/shop/add" as Href;
const CATEGORY_START = "/shop/add-products" as Href;

/**
 * Add products, step 3: Prices (gridgo-supplier#347, PR A2).
 *
 * One generic screen driven by the service's server `table`, `units`,
 * `minimumOrder` and `readyChips`. Multiple ticked services page via native
 * stack pushes (`index=0`, `index=1`, …) so header back and hardware back step
 * cleanly between `2 of 2` -> `1 of 2` -> Services while keeping every typed
 * entry in `store/addProducts.ts`.
 *
 * A cold direct deep link (no active visit catalogue) or acting-context change
 * resolves through the visit loader first, handing off to today's flow on
 * switch-off / failed settings / 404 / 405 or to Category when open.
 */
export default function AddProductsPricesScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ category?: string; services?: string; index?: string }>();
  const categoryParam = typeof params.category === "string" ? params.category : undefined;
  const servicesParam = typeof params.services === "string" ? params.services : undefined;
  const rawIndex = typeof params.index === "string" ? Number.parseInt(params.index, 10) : 0;
  const pageIndex = Number.isSafeInteger(rawIndex) && rawIndex >= 0 ? rawIndex : 0;

  const [verifiedVisitGen] = useState<number | null>(() => {
    const current = useAddProducts.getState();
    const gen = liveGeneration();
    return current.activeScreens > 0 && current.catalogue && current.generation === gen ? gen : null;
  });
  const { liveGen, catalogue, loadStatus, loadError } = useAddProductsVisit();
  const allPicked = useAllPicked();
  const editSaved = useVisitField((s) => s.editSaved, false);
  const [attempt, setAttempt] = useState(0);
  const readyForPrices = verifiedVisitGen !== null && verifiedVisitGen === liveGen && catalogue !== null;

  useEffect(() => {
    if (verifiedVisitGen !== null && verifiedVisitGen === liveGen) return;
    let active = true;
    void useAddProducts
      .getState()
      .loadForVisit(liveGen)
      .then((outcome) => {
        if (!active || liveGeneration() !== liveGen) return;
        if (outcome === "not_open_yet") router.replace(OLD_FLOW);
        else if (outcome === "ready") router.replace(CATEGORY_START);
      });
    return () => {
      active = false;
    };
  }, [attempt, liveGen, verifiedVisitGen]);

  const sequence = readyForPrices
    ? resolvePriceSequence(catalogue, { category: categoryParam, services: servicesParam }, allPicked, editSaved)
    : [];
  const service = sequence[pageIndex] ?? null;
  const nextService = sequence[pageIndex + 1] ?? null;
  const existingItemId = service?.addedItemIds[0] ?? null;
  const prefill = useServicePrefill(service?.id ?? null);
  const prefillReady = !existingItemId || (prefill?.itemId === existingItemId && prefill.status === "ready");
  const prefillFailed = Boolean(existingItemId && prefill?.itemId === existingItemId && prefill.status === "failed");
  const draft = useServiceDraft(service);

  useEffect(() => {
    if (!readyForPrices || !service || !existingItemId) return;
    void useAddProducts.getState().prefillExistingService(liveGen, service);
  }, [existingItemId, liveGen, readyForPrices, service]);

  const setCellPrice = useAddProducts((s) => s.setCellPrice);
  const selectPresetUnit = useAddProducts((s) => s.selectPresetUnit);
  const stepMinimumOrder = useAddProducts((s) => s.stepMinimumOrder);
  const setReadyTime = useAddProducts((s) => s.setReadyTime);
  const setActiveExtraKey = useAddProducts((s) => s.setActiveExtraKey);
  // A save GRIDGO refused on this service's table (Review sent the shop back here).
  const serviceId = service?.id ?? null;
  const refusal = useVisitField(
    (s) =>
      s.refusal && s.refusal.serviceId === serviceId && (s.refusal.step === "prices" || s.refusal.step === "ready_time")
        ? s.refusal
        : null,
    null,
  );
  const refusedExtra = refusal?.optionKey?.split(".")[2] ?? null;
  // The control GRIDGO named, marked until the shop edits it (review B4).
  const refusedField = refusal?.field ?? "";
  const refusedRowKey = refusedField.startsWith("rowNames")
    ? (refusedField.split(".")[1] ?? refusal?.optionKey?.split(".")[0] ?? null)
    : null;
  const mark = (on: boolean) => (on ? "rounded-card border-2 border-error p-1" : undefined);

  useEffect(() => {
    if (service && refusedExtra) setActiveExtraKey(service, refusedExtra);
  }, [refusedExtra, service, setActiveExtraKey]);

  if (!readyForPrices) {
    return (
      <View className="gg-screen">
        <View className="gg-page gap-4 pt-4">
          <AddProductsProgress step={3} label={COPY.prices.progressPrefix} />
          {loadStatus !== "failed" ? (
            <View className="gap-3" testID="add-products-loading">
              <SkeletonBlock className="h-36 w-full rounded-card" />
            </View>
          ) : null}
          {loadStatus === "failed" && loadError ? (
            <ErrorNotice message={loadError} onRetry={() => setAttempt((n) => n + 1)} />
          ) : null}
        </View>
      </View>
    );
  }

  if (!service || !service.table || !service.units || !draft) {
    return (
      <View className="gg-screen">
        <View className="gg-page gap-4 pt-4">
          <AddProductsProgress step={3} label={COPY.prices.progressPrefix} />
          <EmptyState
            title="Price table is not ready"
            body="Go back and pick a service to set your prices."
            secondaryLabel="Back to services"
            onSecondary={() => router.back()}
          />
        </View>
      </View>
    );
  }

  const activeService = service;
  const table = activeService.table!;
  const units = activeService.units!;
  const subtitle = priceTableSubtitle(activeService);
  const overline = `${COPY.prices.progressPrefix} · ${serviceShortName(activeService)}`;
  const rightLabel = sequence.length > 1 ? `${pageIndex + 1} of ${sequence.length}` : undefined;

  if (!prefillReady) {
    return (
      <View className="gg-screen">
        <View className="gg-page gap-4 pt-4">
          <AddProductsProgress step={3} label={overline} rightLabel={rightLabel} />
          <View className="gap-1.5">
            <Text className="text-h1 text-text-primary">{table.title}</Text>
            <Text className="text-body text-text-secondary">{subtitle}</Text>
          </View>
          {prefillFailed && prefill?.error ? (
            <ErrorNotice
              message={prefill.error}
              onRetry={
                prefill.retry
                  ? () => {
                      void useAddProducts.getState().prefillExistingService(liveGen, activeService, { force: true });
                    }
                  : undefined
              }
            />
          ) : (
            <View className="gap-3" testID="add-products-prefill-loading">
              <SkeletonBlock className="h-48 w-full rounded-card" />
            </View>
          )}
        </View>
      </View>
    );
  }

  const showUnitBar = units.fixed === null && (units.choices.length > 0 || units.allowOther);
  const showReadyChips = Boolean(activeService.readyChips && activeService.readyChips.choices.length > 1);
  const clientsSee = clientsSeeParts(activeService, draft, catalogue?.readyTimes ?? []);
  const nextLabel = priceNextButtonLabel(activeService, nextService);
  const unshownLine = unshownPricesLine(activeService, draft);

  function openPackSheet(unitCode: "pack" | "box") {
    router.push({
      pathname: "/shop/add-products/pack-size",
      params: { serviceId: activeService.id, unitCode },
    } as unknown as Href);
  }

  function openCustomUnitSheet() {
    router.push({
      pathname: "/shop/add-products/custom-unit",
      params: { serviceId: activeService.id },
    } as unknown as Href);
  }

  function openRenameRowSheet(row: AddProductsTableRow) {
    router.push({
      pathname: "/shop/add-products/rename-row",
      params: { serviceId: activeService.id, rowKey: row.key },
    } as unknown as Href);
  }

  function handleNext() {
    const scopeParams: Record<string, string> = {};
    if (servicesParam) scopeParams.services = servicesParam;
    else if (categoryParam) scopeParams.category = categoryParam;

    if (nextService) {
      router.push({
        pathname: "/shop/add-products/prices",
        params: { ...scopeParams, index: String(pageIndex + 1) },
      } as unknown as Href);
      return;
    }

    router.push({
      pathname: "/shop/add-products/files",
      params: scopeParams,
    } as unknown as Href);
  }

  return (
    <View className="gg-screen">
      <FormScrollView contentClassName="gg-page gap-4 pt-4 pb-6" bottomOffset={spacing.xl}>
        <AddProductsProgress step={3} label={overline} rightLabel={rightLabel} />

        <View className="gap-1.5">
          <Text className="text-h1 text-text-primary">{table.title}</Text>
          <Text className="text-body text-text-secondary">{subtitle}</Text>
        </View>

        {refusal ? <ErrorNotice message={refusal.message} announce /> : null}
        {/* Saved prices this table can no longer show: kept on GRIDGO, never dropped (CEO answer of 8 December 2026, 2A). */}
        {unshownLine ? (
          <View testID="price-unshown">
            <ErrorNotice message={unshownLine} />
          </View>
        ) : null}
        {refusal?.details?.map((line) => (
          <Text key={line} className="text-body text-text-secondary" testID="price-refusal-detail">
            {line}
          </Text>
        ))}

        {showUnitBar ? (
          <View className={mark(refusedField.startsWith("unit"))} testID="price-unit-mark">
            <PriceUnitBar
              units={units}
              draft={draft}
              onSelectPreset={(choice) => selectPresetUnit(activeService, choice.code)}
              onEditPack={openPackSheet}
              onOpenCustom={openCustomUnitSheet}
            />
          </View>
        ) : null}

        <PriceGrid
          table={table}
          unit={draft.unit}
          cellInputs={draft.cellInputs}
          rowNames={draft.rowNames}
          activeExtraKey={draft.activeExtraKey}
          onChangeCell={(key, raw) => setCellPrice(activeService, key, raw)}
          onSelectExtra={(extraKey) => setActiveExtraKey(activeService, extraKey)}
          onRenameRow={openRenameRowSheet}
          refusedKey={refusedRowKey ? null : (refusal?.optionKey ?? null)}
          refusedRowKey={refusedRowKey}
        />

        {activeService.minimumOrder ? (
          <View className={mark(refusedField.startsWith("minimumOrder"))} testID="price-minimum-mark">
            <MinimumOrderCard
              minimumOrder={activeService.minimumOrder}
              draft={draft}
              onStep={(delta) => stepMinimumOrder(activeService, delta)}
            />
          </View>
        ) : null}

        {showReadyChips && activeService.readyChips ? (
          <View className={mark(refusal?.step === "ready_time" || refusedField === "readyTime")} testID="price-ready-mark">
            <ReadyInChips
              readyChips={activeService.readyChips}
              readyTimes={catalogue?.readyTimes ?? []}
              selected={draft.readyTime}
              onSelect={(code) => setReadyTime(activeService, code)}
            />
          </View>
        ) : null}
      </FormScrollView>

      <View
        className="gap-2.5 border-t border-outline-subtle bg-surface px-4 pt-3"
        style={{ paddingBottom: insets.bottom + spacing.md }}
      >
        {table.priceNote ? <PriceNoteCard priceNote={table.priceNote} /> : null}

        <View className="flex-row items-baseline justify-between gap-3">
          <Text className="shrink-0 text-body text-text-muted">{COPY.prices.clientsSee}</Text>
          <Text
            className="min-w-0 flex-1 text-right text-body text-text-primary"
            testID="add-products-clients-see"
          >
            <Text className="font-bold text-text-primary">{clientsSee.serviceName}</Text>
            {clientsSee.details ? ` · ${clientsSee.details}` : ""}
          </Text>
        </View>

        <PrimaryButton
          label={nextLabel}
          hint={COPY.prices.nextLocal}
          testID="add-products-price-next"
          onPress={handleNext}
        />
      </View>
    </View>
  );
}
