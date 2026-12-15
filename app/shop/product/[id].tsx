import { FinishingLink } from "@/components/listing/FinishingLink";
import { ChevronRight } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams, type Href } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BusyOverlay } from "@/components/BusyOverlay";
import { EmptyState } from "@/components/EmptyState";
import { ErrorNotice } from "@/components/ErrorNotice";
import { FormScrollView } from "@/components/FormScrollView";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SkeletonBlock } from "@/components/Skeleton";
import { StatusChip } from "@/components/StatusChip";
import { SwitchRow } from "@/components/controls/SwitchRow";
import { PrinterCapField } from "@/components/listing/PrinterCapField";
import { ClientSeesBar } from "@/components/templates/ClientSeesBar";
import { MoreOptions } from "@/components/templates/MoreOptions";
import { PriceTable } from "@/components/templates/PriceTable";
import { ReadyTimeChips } from "@/components/templates/ReadyTimeChips";
import { spacing } from "@/constants/theme";
import { useThemeColors } from "@/hooks/useTheme";
import {
  EXPRESS_LAYOUT_FIX,
  EXPRESS_LAYOUT_REQUIRED,
  expressNeedsPrintLayouts,
  expressSettingsHref,
  expressNeedsPlanPrices,
  offersAnyExpress,
} from "@/lib/express";
import { EXPRESS_PLAN_PRICES_FIX, EXPRESS_PLAN_PRICES_REQUIRED } from "@/lib/expressPlanPricing";
import { SHOW_LABEL, showHint } from "@/lib/listingVisibility";
import {
  firstPhotoUrl,
  isPrinterCapSet,
  minimumOrderLine,
  needsPrinterCap,
  priceLine,
  readyInLine,
  unitLine,
  type Listing,
} from "@/lib/listings";
import { formatPhp } from "@/lib/money";
import {
  addProductsSavedRows,
  draftRows,
  fromPriceLine,
  moreOptionsBlocker,
  moreOptionsBody,
  moreOptionsFrom,
  priceBlocker,
  priceErrors,
  pricesBody,
  readyByLine,
  readyChipLabel,
  templateStanding,
  type DraftRow,
  type MoreOptionsDraft,
  type PriceRow,
  type ProductTemplate,
  type ReadyTimeChip,
} from "@/lib/productTemplates";
import {
  confirmTemplatePrices,
  loadReadyPreview,
  loadTemplateCatalogue,
  loadTemplateProduct,
  saveTemplateProduct,
  setLive,
} from "@/lib/productTemplatesApi";

type Form = { rows: DraftRow[]; readyTime: string | null; more: MoreOptionsDraft; printerFeet: number | null };

const READY_CODE_FALLBACK: Record<string, string> = {
  same_day: "Same day",
  next_day: "Next working day",
  "2_3_days": "2–3 working days",
  "4_7_days": "4–7 working days",
};

function addProductsReadyLabel(listing: Listing, chips: ReadyTimeChip[]): string | null {
  const code = listing.template?.readyTime;
  if (code) {
    const chip = chips.find((c) => c.code === code);
    if (chip) return chip.label;
    if (READY_CODE_FALLBACK[code]) return READY_CODE_FALLBACK[code];
  }
  const minutes = listing.template?.readyMinutes;
  if (minutes != null && minutes > 0) {
    if (minutes % 60 === 0) {
      const hours = minutes / 60;
      return hours === 1 ? "1 hour" : `${hours} hours`;
    }
    return `${minutes} minutes`;
  }
  return listing.turnaround ? readyInLine(listing.turnaround, listing.minimumTurnaround) : null;
}

/**
 * One GRIDGO template product: its full price table, ready time, More
 * options and the Live / Hidden switch, on one page (gridgo-supplier#268).
 *
 * Three things a shop comes here to do, each with the one yellow action it
 * needs and no other:
 *
 * - **Confirm prices the GRIDGO team prepared.** Nothing goes live before
 *   this. Untouched, the action is "Confirm prices"; changed, it is "Save and
 *   confirm" — saving a corrected table also confirms it.
 * - **Change prices.** "Save changes" appears only when something changed, and
 *   the page says that a new price is for new orders only.
 * - **Hide it or make it live.** A switch, instant, even while a price check
 *   is pending.
 */
export default function TemplateProductScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const [listing, setListing] = useState<Listing | null>(null);
  const [savedPrices, setSavedPrices] = useState<PriceRow[]>([]);
  const [template, setTemplate] = useState<ProductTemplate | null>(null);
  const [chips, setChips] = useState<ReadyTimeChip[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [initial, setInitial] = useState<string>("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [example, setExample] = useState<{ key: string | null; line: string | null }>({ key: null, line: null });
  const isAddProducts = useRef(false);

  const apply = useCallback((product: Awaited<ReturnType<typeof loadTemplateProduct>>, catalogue: Awaited<ReturnType<typeof loadTemplateCatalogue>>) => {
    setLoadError(null);
    if (product.status !== "ok") {
      setLoadError(product.status === "failed" ? product.message : "GRIDGO cannot open this product on this app yet.");
      return;
    }
    const item = product.value.listing;
    setListing(item);
    setSavedPrices(product.value.prices);
    setChips(catalogue.status === "ok" ? catalogue.value.readyTimes : []);

    // An Add products listing owns its own saved price table and edits through
    // the Add products flow — never bind it to a v1 template's unrelated options.
    if (item.template?.addProductsServiceId) {
      setTemplate(null);
      setForm(null);
      setInitial("");
      setTried(false);
      return;
    }

    const templates = catalogue.status === "ok" ? catalogue.value.templates : [];
    // An unpriced product moved over without a template picks the one GRIDGO
    // offers for its kind of work; saving its prices records that choice.
    const sameKind = templates.filter((t) => t.subcategoryCode === item.subcategoryCode);
    const found =
      templates.find((t) => t.id === item.template?.templateId) ??
      (!item.template?.templateId && sameKind.length === 1 ? sameKind[0] : null);
    setTemplate(found);
    if (!found) {
      setLoadError(
        "This product has no GRIDGO price table yet. Change it in the full product builder, or message the GRIDGO team.",
      );
      return;
    }
    const next: Form = {
      rows: draftRows(found, product.value.prices),
      readyTime: item.template?.readyTime ?? null,
      printerFeet: item.printerMaxWidthFeet,
      more: moreOptionsFrom({
        minimumOrderQuantity: item.minimumOrderQuantity,
        priceTiers: item.priceTiers,
        speedTiers: item.speedTiers,
        clientTips: item.template?.clientTips ?? [],
        templateTips: found.clientTips,
      }),
    };
    setForm(next);
    setInitial(JSON.stringify(next));
    setTried(false);
  }, []);

  const load = useCallback(async () => {
    if (!id) return;
    const [product, catalogue] = await Promise.all([loadTemplateProduct(id), loadTemplateCatalogue()]);
    apply(product, catalogue);
  }, [apply, id]);

  // Load once on open: a normal template product keeps the shop's unsaved
  // price edits while it visits the photo, Express or builder pages.
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    void Promise.all([loadTemplateProduct(id), loadTemplateCatalogue()]).then(([product, catalogue]) => {
      if (!cancelled) apply(product, catalogue);
    });
    return () => {
      cancelled = true;
    };
  }, [apply, id]);

  // An Add products product has no form here; its prices change in the Add
  // products flow, so coming back from that flow reads the saved table again.
  useEffect(() => {
    isAddProducts.current = Boolean(listing?.template?.addProductsServiceId);
  }, [listing]);
  const focusedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!focusedOnce.current) {
        focusedOnce.current = true;
        return;
      }
      if (!id || !isAddProducts.current) return;
      let cancelled = false;
      void Promise.all([loadTemplateProduct(id), loadTemplateCatalogue()]).then(([product, catalogue]) => {
        if (!cancelled) apply(product, catalogue);
      });
      return () => {
        cancelled = true;
      };
    }, [apply, id]),
  );

  // GRIDGO's dated example for the chosen chip.
  const readyTime = form?.readyTime ?? listing?.template?.readyTime ?? null;
  useEffect(() => {
    if (!id || !readyTime) return;
    let cancelled = false;
    void loadReadyPreview(id, readyTime).then((result) => {
      if (cancelled) return;
      setExample({ key: readyTime, line: result.status === "ok" ? readyByLine(result.value) : null });
    });
    return () => {
      cancelled = true;
    };
  }, [id, readyTime]);

  const errors = useMemo(() => (form ? priceErrors(form.rows) : {}), [form]);
  const dirty = form != null && JSON.stringify(form) !== initial;
  const standing = listing ? templateStanding(listing) : null;
  const toConfirm = listing?.template?.shopConfirmed === false;
  const needsPrice = listing?.template?.needsPrice === true;

  function problem(): string | null {
    if (!form || !template || !listing) return null;
    return (
      priceBlocker(form.rows) ??
      (needsPrinterCap(template.subcategoryCode) && !isPrinterCapSet(form.printerFeet)
        ? "Set how wide your printer prints, in feet."
        : null) ??
      (!form.readyTime ? "Choose when it is ready." : null) ??
      moreOptionsBlocker(form.more)
    );
  }

  async function save() {
    if (!form || !template || !listing) return;
    if (problem()) {
      setTried(true);
      return;
    }
    setBusy(toConfirm ? "Saving and confirming…" : "Saving your prices…");
    setError(null);
    setNotice(null);
    const result = await saveTemplateProduct(listing, {
      templateId: template.id,
      readyTime: form.readyTime,
      prices: pricesBody(form.rows),
      ...(needsPrinterCap(template.subcategoryCode) ? { printerMaxWidthFeet: form.printerFeet } : {}),
      ...moreOptionsBody(form.more),
    });
    setBusy(null);
    if (result.status !== "ok") {
      setError(result.status === "failed" ? result.message : "GRIDGO cannot save template products on this app yet.");
      return;
    }
    await load();
    setNotice(
      toConfirm || needsPrice
        ? "Saved. The GRIDGO team checks the prices today, and we tell you when it is live."
        : "Saved. New prices are for new orders only; orders already placed keep their price.",
    );
  }

  async function confirm() {
    if (!listing) return;
    setBusy("Confirming prices…");
    setError(null);
    setNotice(null);
    const result = await confirmTemplatePrices(listing);
    setBusy(null);
    if (result.status !== "ok") {
      setError(result.status === "failed" ? result.message : "GRIDGO cannot confirm prices on this app yet.");
      return;
    }
    await load();
    setNotice("Confirmed. The GRIDGO team checks the prices today, and we tell you when it is live.");
  }

  async function toggleLive(next: boolean) {
    if (!listing) return;
    setBusy(next ? "Making it live…" : "Hiding it…");
    setError(null);
    setNotice(null);
    const result = await setLive(listing, next);
    setBusy(null);
    if (result.status !== "ok") {
      setError(result.status === "failed" ? result.message : "GRIDGO cannot change this on this app yet.");
      await load();
      return;
    }
    setListing(result.value);
    setNotice(next ? "Live. Clients can order it." : "Hidden. Clients cannot see it. Your prices are kept.");
  }

  const addProductsServiceId = listing?.template?.addProductsServiceId ?? null;

  if (listing && addProductsServiceId) {
    const savedRows = addProductsSavedRows(listing, savedPrices);
    const unit = unitLine(listing);
    const minimum = minimumOrderLine(listing);
    const readyLabel = addProductsReadyLabel(listing, chips);
    const readyBarLine = readyLabel
      ? readyLabel.startsWith("Ready")
        ? readyLabel
        : `Ready: ${readyLabel.toLowerCase()}`
      : null;
    const canEdit = !listing.suspendReason && !listing.suspendedAt && !listing.template?.mergedInto;

    return (
      <View className="gg-screen">
        <FormScrollView contentClassName="gg-page pb-10 pt-4" bottomOffset={spacing.xxl}>
          <Text className="text-h2 text-text-primary">{listing.name || "Product"}</Text>
          {standing ? (
            <View className="mt-2 gap-1">
              <View className="flex-row">
                <StatusChip tone={standing.tone} icon={standing.icon} label={standing.label} />
              </View>
              {standing.detail ? <Text className="text-caption text-text-secondary">{standing.detail}</Text> : null}
            </View>
          ) : null}

          {notice ? (
            <View className="gg-panel mt-4" accessibilityLiveRegion="polite" testID="product-notice">
              <Text className="text-body text-text-primary">{notice}</Text>
            </View>
          ) : null}
          {error ? (
            <View className="mt-4">
              <ErrorNotice message={error} />
            </View>
          ) : null}

          {standing?.switchable ? (
            <View className="mt-5">
              <SwitchRow
                value={listing.onTheBoard}
                onChange={(next) => void toggleLive(next)}
                label={SHOW_LABEL}
                hint={showHint(listing.onTheBoard, { live: standing.label === "Live", label: standing.label })}
                disabled={busy != null}
              />
            </View>
          ) : null}

          <Text className="mt-6 text-h3 text-text-primary">Prices</Text>
          <Text className="mt-1 text-caption text-text-muted">
            Priced {unit}. A new price is for new orders only.
          </Text>
          <View className="gg-card-flush mt-3" testID="add-products-price-table">
            {savedRows.length ? (
              savedRows.map((row, index) => (
                <View
                  key={row.key}
                  className={[
                    "px-4 py-3",
                    index > 0 ? "border-t border-outline-subtle" : "",
                  ].join(" ")}
                  testID={`saved-price-row-${row.key}`}
                >
                  <View className="flex-row items-center justify-between gap-3">
                    <Text className="min-w-0 flex-1 text-body font-medium text-text-primary">{row.label}</Text>
                    <View className="items-end">
                      <Text className="text-body font-bold text-text-primary">{formatPhp(row.priceMinor)}</Text>
                      <Text className="text-caption text-text-muted">{unit}</Text>
                    </View>
                  </View>
                  {row.flagged ? (
                    <Text className="mt-1.5 text-caption text-text-secondary">
                      Unusual for this product. The GRIDGO team checks it before it goes live.
                    </Text>
                  ) : null}
                </View>
              ))
            ) : (
              <View className="px-4 py-3">
                <Text className="text-body text-text-secondary">No saved prices yet.</Text>
              </View>
            )}
          </View>

          {minimum ? (
            <>
              <Text className="mt-6 text-h3 text-text-primary">Minimum order</Text>
              <View className="gg-card mt-3" testID="add-products-minimum-order">
                <Text className="text-body font-medium text-text-primary">{minimum}</Text>
              </View>
            </>
          ) : null}

          {readyLabel || (example.key === readyTime && example.line) ? (
            <>
              <Text className="mt-6 text-h3 text-text-primary">Ready time</Text>
              <View className="gg-card mt-3 gap-1" testID="add-products-ready-time">
                {readyLabel ? <Text className="text-body font-medium text-text-primary">{readyLabel}</Text> : null}
                {example.key === readyTime && example.line ? (
                  <Text className="text-caption text-text-secondary">{example.line}</Text>
                ) : null}
              </View>
            </>
          ) : null}

          <View className="mt-6 gap-2">
            {canEdit ? <FinishingLink listing={listing} disabled={busy != null} /> : null}
            {offersAnyExpress(listing) ? (
              <LinkRow
                title={
                  expressNeedsPrintLayouts(listing)
                    ? EXPRESS_LAYOUT_FIX
                    : expressNeedsPlanPrices(listing)
                      ? EXPRESS_PLAN_PRICES_FIX
                      : "Express orders"
                }
                detail={
                  expressNeedsPrintLayouts(listing)
                    ? EXPRESS_LAYOUT_REQUIRED
                    : expressNeedsPlanPrices(listing)
                      ? EXPRESS_PLAN_PRICES_REQUIRED
                      : listing.express
                        ? "On"
                        : "Off"
                }
                onPress={() => router.push(expressSettingsHref(listing.id))}
                color={colors.textMuted}
              />
            ) : null}
            <LinkRow
              title="Your own photos"
              detail={
                listing.photos.some((p) => p.realPhoto)
                  ? "Shown with a “Real photo” badge"
                  : "Optional. Add photos of your own work if you like."
              }
              onPress={() => router.push({ pathname: "/shop/[id]/photos", params: { id: listing.id } })}
              color={colors.textMuted}
            />
          </View>
        </FormScrollView>

        <ClientSeesBar
          name={listing.name || "Product"}
          photoUrl={firstPhotoUrl(listing)}
          photoAlt={listing.name || "Product"}
          priceLine={savedRows.length ? priceLine(listing) : null}
          readyLine={readyBarLine}
          realPhoto={listing.photos[0]?.realPhoto === true}
        />

        {canEdit ? (
          <View className="border-t border-outline bg-surface px-4 pt-3" style={{ paddingBottom: insets.bottom + spacing.md }}>
            <PrimaryButton
              label="Edit prices and ready time"
              hint="Usba ang presyo"
              onPress={() =>
                router.push({
                  pathname: "/shop/add-products",
                  params: { from: "product", service: addProductsServiceId },
                } as unknown as Href)
              }
            />
          </View>
        ) : null}

        <BusyOverlay visible={busy != null} label={busy ?? ""} />
      </View>
    );
  }

  if (!listing || !form || !template) {
    return (
      <View className="gg-screen">
        <View className="gg-page gap-3 pt-4">
          {loadError ? (
            <EmptyState
              title="This product did not open here"
              body={loadError}
              actionLabel="Try again"
              onAction={() => void load()}
              secondaryLabel={id ? "Open the full product builder" : undefined}
              onSecondary={id ? () => router.replace({ pathname: "/shop/[id]", params: { id, full: "1" } }) : undefined}
            />
          ) : (
            <>
              <SkeletonBlock className="h-20 w-full rounded-card" />
              <SkeletonBlock className="h-40 w-full rounded-card" />
              <SkeletonBlock className="h-40 w-full rounded-card" />
            </>
          )}
        </View>
      </View>
    );
  }

  const action = toConfirm
    ? dirty
      ? { label: "Save and confirm", hint: "I-save ug kumpirmahon", run: save }
      : { label: "Confirm prices", hint: "Kumpirmahon ang presyo", run: confirm }
    : dirty
      ? { label: needsPrice ? "Save prices" : "Save changes", hint: "I-save", run: save }
      : null;
  const footProblem = tried ? problem() : null;

  return (
    <View className="gg-screen">
      <FormScrollView contentClassName="gg-page pb-10 pt-4" bottomOffset={spacing.xxl}>
        <Text className="text-h2 text-text-primary">{listing.name || template.name}</Text>
        {standing ? (
          <View className="mt-2 gap-1">
            <View className="flex-row">
              <StatusChip tone={standing.tone} icon={standing.icon} label={standing.label} />
            </View>
            {standing.detail ? <Text className="text-caption text-text-secondary">{standing.detail}</Text> : null}
          </View>
        ) : null}

        {notice ? (
          <View className="gg-panel mt-4" accessibilityLiveRegion="polite" testID="product-notice">
            <Text className="text-body text-text-primary">{notice}</Text>
          </View>
        ) : null}
        {error ? (
          <View className="mt-4">
            <ErrorNotice message={error} />
          </View>
        ) : null}

        {standing?.switchable ? (
          <View className="mt-5">
            <SwitchRow
              value={listing.onTheBoard}
              onChange={(next) => void toggleLive(next)}
              label={SHOW_LABEL}
              hint={showHint(listing.onTheBoard, { live: standing.label === "Live", label: standing.label })}
              disabled={busy != null}
            />
          </View>
        ) : null}

        <Text className="mt-6 text-h3 text-text-primary">Prices</Text>
        <Text className="mt-1 text-caption text-text-muted">
          {toConfirm
            ? "Check each price the GRIDGO team filled in. Change any that are wrong."
            : "Full price for each option you make. A new price is for new orders only."}
        </Text>
        <View className="mt-3">
          <PriceTable
            template={template}
            rows={form.rows}
            onChange={(rows) => setForm({ ...form, rows })}
            errors={errors}
            showErrors={tried}
            flagged={listing.template?.flaggedOptionKeys}
          />
        </View>
        {needsPrinterCap(template.subcategoryCode) ? (
          <View className="mt-5">
            <PrinterCapField value={form.printerFeet} onChange={(printerFeet) => setForm({ ...form, printerFeet })} />
          </View>
        ) : null}

        <Text className="mt-6 text-h3 text-text-primary">Ready time</Text>
        <View className="mt-3">
          <ReadyTimeChips
            chips={chips}
            value={form.readyTime}
            onChange={(next) => setForm({ ...form, readyTime: next })}
            example={example.key === form.readyTime ? example.line : null}
            loadingExample={form.readyTime != null && example.key !== form.readyTime}
          />
        </View>

        <View className="mt-6">
          {offersAnyExpress(listing) ? (
            <LinkRow
              title={
                expressNeedsPrintLayouts(listing)
                  ? EXPRESS_LAYOUT_FIX
                  : expressNeedsPlanPrices(listing)
                    ? EXPRESS_PLAN_PRICES_FIX
                    : "Express orders"
              }
              detail={
                expressNeedsPrintLayouts(listing)
                  ? EXPRESS_LAYOUT_REQUIRED
                  : expressNeedsPlanPrices(listing)
                    ? EXPRESS_PLAN_PRICES_REQUIRED
                    : listing.express
                      ? "On"
                      : "Off"
              }
              onPress={() => router.push(expressSettingsHref(listing.id))}
              color={colors.textMuted}
            />
          ) : null}
          <MoreOptions
            value={form.more}
            onChange={(more) => setForm({ ...form, more })}
            defaultTips={template.clientTips}
            afterSave={
              <View className="gap-2">
                <LinkRow
                  title="Your own photos"
                  detail={
                    listing.photos.some((p) => p.realPhoto)
                      ? "Shown with a “Real photo” badge"
                      : "Replace GRIDGO's photo with your own work"
                  }
                  onPress={() => router.push({ pathname: "/shop/[id]/photos", params: { id: listing.id } })}
                  color={colors.textMuted}
                />
                <LinkRow
                  title="Extras"
                  detail="Lamination, rounded corners and other add-ons. The GRIDGO team reviews them."
                  onPress={() => router.push({ pathname: "/shop/[id]", params: { id: listing.id, full: "1" } })}
                  color={colors.textMuted}
                />
              </View>
            }
          />
        </View>
      </FormScrollView>

      <ClientSeesBar
        name={listing.name || template.name}
        photoUrl={firstPhotoUrl(listing) ?? template.photoUrl}
        photoAlt={template.photoAlt}
        priceLine={fromPriceLine(form.rows, template.unit)}
        readyLine={readyChipLabel(chips, form.readyTime)}
        realPhoto={listing.photos[0]?.realPhoto === true}
      />

      {action ? (
        <View className="border-t border-outline bg-surface px-4 pt-3" style={{ paddingBottom: insets.bottom + spacing.md }}>
          {footProblem ? (
            <Text className="mb-2 text-caption text-text-secondary" accessibilityLiveRegion="polite" testID="flow-foot-note">
              {footProblem}
            </Text>
          ) : null}
          <PrimaryButton label={action.label} hint={action.hint} onPress={() => void action.run()} />
        </View>
      ) : null}

      <BusyOverlay visible={busy != null} label={busy ?? ""} />
    </View>
  );
}

function LinkRow({ title, detail, onPress, color }: { title: string; detail: string; onPress: () => void; color: string }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      className="gg-touch flex-row items-center gap-3 rounded-card border border-outline bg-surface px-3 py-2.5"
    >
      <View className="min-w-0 flex-1">
        <Text className="text-body font-medium text-text-primary">{title}</Text>
        <Text className="text-caption text-text-muted">{detail}</Text>
      </View>
      <ChevronRight size={18} color={color} aria-hidden />
    </Pressable>
  );
}
