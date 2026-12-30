import { useState } from "react";
import { Image, ScrollView, Text, View } from "react-native";
import { Check, ChevronRight } from "lucide-react-native";
import { Pressable } from "@/components/Pressable";
import { SecondaryButton } from "@/components/SecondaryButton";
import { StatusChip } from "@/components/StatusChip";
import { images } from "@/constants/images";
import { useThemeColors } from "@/hooks/useTheme";

import { illustration } from "@/lib/productForm";
import {
  income,
  statusLabels,
  type Choices,
  type Product,
  eligibleLines,
  matchingProducts,
  productName,
  type PaperDestination,
} from "@/lib/previewProducts";
import { ProductSwitch, Chip, Cover, Field, Hint, Label, Row, Sticker } from "./Controls";

export function ProductRow({
  product: p,
  open,
  toggle,
  hideReason,
}: {
  product: Product;
  open?: () => void;
  toggle?: () => void;
  hideReason?: boolean;
}) {
  const colors = useThemeColors();
  const d = p.draft;
  const name = d.name || "Untitled product";
  const card = (
    <>
      <Cover draft={d} />
      <View className="min-w-0 flex-1 gap-1">
        <Text className="text-body-lg font-bold text-text-primary">{name}</Text>
        <Hint>{income(p.approved ?? d)}</Hint>
        <View className="flex-row flex-wrap gap-1">
          {p.approved ? (
            <StatusChip
              icon={p.paused ? "circle-pause" : "circle-check"}
              label={p.paused ? "Hidden by you" : "Approved"}
              tone={p.paused ? "neutral" : "success"}
            />
          ) : null}
          {p.status !== "approved" ? (
            <StatusChip
              icon={
                p.status === "needs_revision"
                  ? "triangle-alert"
                  : p.status === "pending"
                    ? "clock"
                    : "square-pen"
              }
              label={statusLabels[p.status]}
              tone={p.status === "needs_revision" ? "error" : "neutral"}
            />
          ) : null}
        </View>
        {p.reason && !hideReason ? <Text className="text-body text-error">{p.reason}</Text> : null}
        {p.approved && p.status !== "approved" ? (
          <Hint>
            {p.paused
              ? "Stays hidden until you resume."
              : "Clients still see the approved version if your shop is eligible."}
          </Hint>
        ) : null}
      </View>
    </>
  );
  return (
    <View className="gg-card flex-row items-center gap-2">
      {open ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={"Open " + name}
          accessibilityHint={[statusLabels[p.status], p.reason].filter(Boolean).join(". ")}
          className="flex-1 flex-row items-center gap-3"
          onPress={open}
        >
          {card}
          {!p.approved ? <ChevronRight size={18} color={colors.textMuted} /> : null}
        </Pressable>
      ) : (
        card
      )}
      {toggle && p.approved && !(p.paperDestination && p.paused) ? (
        <ProductSwitch
          accessibilityLabel={(p.paused ? "Resume " : "Pause ") + name}
          value={!p.paused}
          onValueChange={toggle}
        />
      ) : null}
    </View>
  );
}

export function Board({
  items,
  open,
  toggle,
  remove,
}: {
  items: Product[];
  open: (row: Product) => void;
  toggle: (row: Product) => void;
  remove: (row: Product) => void;
}) {
  const [selection, setSelection] = useState<{ items: Product[]; filter: string }>({ items, filter: "All" });
  if (!items.length)
    return (
      <>
        <View className="items-center gap-3 py-4">
          <Sticker name="h-services" size={94} />
          <Text accessibilityRole="header" className="text-h2 text-text-primary">
            What do you make?
          </Text>
          <Hint>Pick a picture or name your own product. You can finish it later.</Hint>
        </View>
        <View className="gg-card gap-4">
          <Row title="Set your prices" detail="See what you earn on each sale." icon="h-coins" />
          <Row title="Show your work" detail="Choose a clear cover photo." icon="photo" />
          <Row title="Send it to GRIDGO" detail="We check it before clients see it." icon="h-check" />
        </View>
      </>
    );
  const filters: Record<string, Product[]> = {
    All: items,
    Approved: items.filter((p) => p.approved && !p.paused),
    "Pending review": items.filter((p) => p.status === "pending"),
    "Needs changes": items.filter((p) => p.status === "needs_revision"),
    "Hidden by you": items.filter((p) => p.paused),
    Draft: items.filter((p) => p.status === "draft"),
  };
  // Reset a stale empty filter (e.g. Draft 0 after submitting the last draft)
  // when a fresh list arrives, while keeping explicit taps on the current list.
  const filter =
    selection.items === items
      ? selection.filter
      : filters[selection.filter]?.length
        ? selection.filter
        : "All";
  return (
    <>
      <View className="flex-row flex-wrap gap-2">
        {Object.entries(filters).map(([label, rows]) => (
          <Chip
            key={label}
            label={label + " " + rows.length}
            selected={label === filter}
            onPress={() => setSelection({ items, filter: label })}
          />
        ))}
      </View>
      {filters[filter].length ? (
        filters[filter].map((p) => (
          <View key={p.id} className="gap-2">
            <ProductRow product={p} open={() => open(p)} toggle={() => toggle(p)} />
            {p.paperDestination ? (
              <SecondaryButton
                label="Delete old product"
                accessibilityLabel={"Delete " + (p.draft.name || "old product")}
                hint="Your paper prices stay the same."
                onPress={() => remove(p)}
              />
            ) : null}
          </View>
        ))
      ) : (
        <>
          <Hint>No products in this group.</Hint>
          <SecondaryButton label="See all products" onPress={() => setSelection({ items, filter: "All" })} />
        </>
      )}
    </>
  );
}

export type ProductPick = { name: string; subcategoryCode?: string; categoryCode?: string };
export function Picker({
  choices: c,
  items,
  open,
  picks,
  change,
  paper,
  services,
}: {
  choices: Choices;
  items: Product[];
  open: (rows: Product[]) => void;
  picks: ProductPick[];
  paper: (destination: PaperDestination) => void;
  services: (category?: string) => void;
  change: (picks: ProductPick[]) => void;
}) {
  const [query, search] = useState("");
  const [category, filter] = useState("");
  const colors = useThemeColors();
  const types = matchingProducts(
    c.catalogue.filter((t) => !category || category === t.categoryCode),
    query,
  );
  const customLines = c.lines.filter((l) => !category || l.categoryCode === category);
  const showCustom = c.lines.length > 0;
  const products = showCustom ? [...types.slice(0, 8), null, ...types.slice(8)] : types;
  const links = matchingProducts(
    c.paper.filter((t) => !category || category === "paper" || category === t.categoryCode),
    query,
  );
  const paperLinks = links.length ? (
    <View className="gap-2">
      <Label>Paper and prices</Label>
      <View className="gg-card gap-3">
        {links.map((t) => (
          <Row
            key={t.code}
            title={t.name}
            detail="Sizes and prices"
            icon={
              t.paperDestination === "plans"
                ? "w-plans"
                : t.paperDestination === "documents"
                  ? "w-docs"
                  : "h-services"
            }
            onPress={() => paper(t.paperDestination!)}
          />
        ))}
      </View>
    </View>
  ) : null;
  const paperFirst = !!query.trim() || category === "paper" || !c.lines.length;
  return (
    <>
      <View className="flex-row items-center gap-2">
        <Sticker name="search" size={28} />
        <View className="flex-1">
          <Field
            label="Search products"
            placeholder="Search products"
            compact
            inputMode="search"
            value={query}
            onChange={search}
          />
        </View>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View className="flex-row gap-2">
          <Chip label="All" selected={!category} onPress={() => filter("")} />
          <Chip label="Paper" selected={category === "paper"} onPress={() => filter("paper")} />
          {c.categories.map((l) => (
            <Chip key={l.code} label={l.name} selected={category === l.code} onPress={() => filter(l.code)} />
          ))}
        </View>
      </ScrollView>
      {paperFirst ? paperLinks : null}
      {!c.lines.length ? (
        <View className="gg-card gap-3">
          <Row
            icon="h-services"
            title="No services yet"
            detail="Add a service before choosing other products."
          />
          <SecondaryButton label="Services you offer" onPress={() => services()} />
        </View>
      ) : null}
      {category !== "paper" ? (
        <>
          {showCustom && !types.length && !links.length ? (
            <Hint>No match here. Add it in your own words.</Hint>
          ) : null}
          <View className="flex-row flex-wrap gap-y-3" style={{ columnGap: "2%" }}>
            {products.map((t) => {
              const selected = picks.some((p) => p.subcategoryCode === t?.code);
              const label = t ? productName(t) : "Something else";
              const lines = t ? eligibleLines(c, t.code) : customLines;
              const matches = t ? items.filter((p) => p.draft.subcategoryCode === t.code) : [];
              const added = matches.length > 0;
              const setup = !added && !lines.length;
              const service = t?.categoryCode ?? category;
              return (
                <Pressable
                  key={t?.code ?? "custom"}
                  accessibilityRole={added || setup ? "button" : "checkbox"}
                  accessibilityHint={
                    setup
                      ? "Open Services you offer to set up this category"
                      : added
                        ? "Open an existing product"
                        : undefined
                  }
                  accessibilityLabel={label}
                  accessibilityState={added || setup ? undefined : { checked: selected }}
                  onPress={() => {
                    if (added) return open(matches);
                    if (setup) return services(service);
                    change(
                      selected
                        ? picks.filter((p) => p.subcategoryCode !== t?.code)
                        : [
                            ...picks,
                            {
                              name: t ? label : query.trim(),
                              subcategoryCode: t?.code,
                              categoryCode: service || undefined,
                            },
                          ],
                    );
                  }}
                  className={
                    selected
                      ? "w-[32%] items-center overflow-hidden rounded-field border-2 border-accent bg-surface pb-2"
                      : "w-[32%] items-center overflow-hidden rounded-field border border-outline bg-surface pb-2"
                  }
                >
                  <View className="h-20 w-full items-center justify-center overflow-hidden bg-surface-variant">
                    {t ? (
                      <Image
                        source={images.previewProducts[illustration(t.code)]}
                        style={{ width: "100%", height: "100%" }}
                        resizeMode="cover"
                        accessible={false}
                      />
                    ) : (
                      <Sticker name="more" size={52} />
                    )}
                  </View>
                  <Text className="px-1 pt-2 text-center text-button text-text-primary">{label}</Text>
                  {setup ? (
                    <Text className="px-1 text-center text-caption font-bold text-text-secondary">
                      Set up service ›
                    </Text>
                  ) : t?.examples[0] && t.examples[0] !== label ? (
                    <Text className="px-1 text-center text-caption text-text-secondary" numberOfLines={2}>
                      {t.examples[0]}
                    </Text>
                  ) : null}
                  {selected ? (
                    <View className="absolute right-1 top-1 rounded-pill bg-accent p-1">
                      <Check size={18} color={colors.accentOn} />
                    </View>
                  ) : added ? (
                    <Text className="absolute right-1 top-1 rounded-pill bg-surface px-2 text-caption text-text-primary">
                      Added
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        </>
      ) : null}
      {!paperFirst ? paperLinks : null}
    </>
  );
}
