import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { askPick } from "@/store/sheets";
import { useReadVersion } from "@/hooks/useReadVersion";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SkeletonBlock } from "@/components/Skeleton";
import { Picker, type ProductPick } from "@/components/previewProducts/Board";
import { Hint } from "@/components/previewProducts/Controls";
import { openPaper, services, PageShell, useProductPage } from "@/components/previewProducts/Visit";
import { starter } from "@/lib/productForm";
import { previewProducts, getAcceptedFileFormats } from "@/lib/api";
import {
  productChoices,
  productError,
  eligibleLines,
  type Choices,
  type Product,
} from "@/lib/previewProducts";

function pickLines(choices: Choices, pick: ProductPick) {
  return eligibleLines(choices, pick.subcategoryCode).filter(
    (line) => !pick.categoryCode || line.categoryCode === pick.categoryCode,
  );
}

export default function PickProducts() {
  const page = useProductPage();
  const { handleDenial, choices, setChoices, fail, current, start, setItems, check } = page;
  const [selected, pick] = useState<ProductPick[]>([]);
  const nextRead = useReadVersion();
  const [loading, load] = useState(true);
  const refresh = useCallback(() => {
    const active = nextRead();
    load(true);
    start();
    Promise.all([previewProducts.options(), previewProducts.list()])
      .then(([options, products]) => {
        if (!active() || !current()) return;
        const items = products.map(check);
        setItems(items);
        const next = productChoices(options, []);
        setChoices(next);
        pick((rows) =>
          rows.filter(
            (d) =>
              (!d.subcategoryCode || !items.some((p) => p.draft.subcategoryCode === d.subcategoryCode)) &&
              pickLines(next, d).length > 0,
          ),
        );
        fail("");
        load(false);
      })
      .catch(async (e) => {
        if (!(await handleDenial(e)) && active() && current()) {
          fail(productError(e));
          load(false);
          setChoices(undefined);
        }
      });
  }, [handleDenial, setChoices, fail, current, nextRead, start, setItems, check]);

  useFocusEffect(refresh);
  async function open(matches: Product[]) {
    if (loading) return;
    if (matches.length === 1) return page.openProduct(matches[0]);
    const id = await askPick({
      title: "Open product",
      selected: null,
      options: matches.map((p) => ({ value: p.id, label: p.draft.name || "Untitled product" })),
    });
    const product = matches.find((p) => p.id === id);
    if (product && current()) page.openProduct(product);
  }
  function create() {
    if (!choices || loading) return;
    void page.run("Saving drafts", async () => {
      const formats = await getAcceptedFileFormats();
      if (!current()) return;
      if (!formats.length) return fail("File types are unavailable. Try again.");
      const editorChoices = { ...choices, formats };
      const created: Product[] = [];
      for (const selection of selected) {
        const lines = pickLines(choices, selection);
        if (!current() || !lines.length) return;
        const type = choices.types.find((t) => t.code === selection.subcategoryCode) ?? null;
        const draft = starter(type, lines.length === 1 ? lines[0] : undefined, selection.name);
        if (!type) draft.categoryCode = selection.categoryCode ?? draft.categoryCode;
        // A changed registry requires a fresh choice, never a silent substitution.
        if (draft.formatCodes.some((code) => !formats.some((f) => f.code === code))) draft.formatCodes = [];
        const saved = page.check(await page.commit("Saving drafts", () => previewProducts.create(draft)));
        if (!current()) return;
        created.push(saved);
        page.setItems((rows) => [saved, ...(rows ?? [])]);
        pick((left) => left.filter((p) => p !== selection));
      }
      await page.released();
      if (created.length && current()) {
        setChoices(editorChoices);
        page.setNewProducts(created.map((p) => p.id));
        page.queue(created.slice(1));
        page.start(created[0]);
        page.finish("prices");
      }
    });
  }
  const count = selected.length;
  return (
    <PageShell
      page={page}
      retry={refresh}
      footer={
        choices?.lines.length ? (
          <>
            {count ? (
              <Hint>
                {selected
                  .slice(0, 3)
                  .map((d) => d.name || "Something else")
                  .join(", ")}
                {count > 3 ? " and " + (count - 3) + " more" : ""}
              </Hint>
            ) : null}
            <PrimaryButton
              disabled={!count || loading}
              label={
                count ? "Set prices for " + count + (count === 1 ? " product" : " products") : "Set prices"
              }
              onPress={create}
            />
          </>
        ) : null
      }
    >
      <Hint>Pick one or more products.</Hint>
      {choices ? (
        <Picker
          choices={choices}
          picks={selected}
          change={pick}
          items={page.items ?? []}
          open={open}
          paper={openPaper}
          services={services}
        />
      ) : loading ? (
        <SkeletonBlock className="h-48" />
      ) : null}
    </PageShell>
  );
}
