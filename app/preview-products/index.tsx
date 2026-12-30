import { useCallback } from "react";
import { router, useFocusEffect } from "expo-router";
import { useReadVersion } from "@/hooks/useReadVersion";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { SkeletonBlock } from "@/components/Skeleton";
import { Board } from "@/components/previewProducts/Board";
import { PageShell, useProductPage } from "@/components/previewProducts/Visit";
import { previewProducts } from "@/lib/api";
import { productError } from "@/lib/previewProducts";

export default function Products() {
  const page = useProductPage();
  const {
    handleDenial,
    items,
    setItems,
    check,
    current,
    fail,
    conflict,
    start,
    queue,
    setNewProducts,
    record,
    setChoices,
  } = page;
  const nextRead = useReadVersion();
  const refresh = useCallback(() => {
    const active = nextRead();
    start();
    queue([]);
    setNewProducts([]);
    record([]);
    setChoices(undefined);
    fail("");
    conflict(false);
    previewProducts
      .list()
      .then((rows) => {
        if (active() && current()) setItems(rows.map(check));
      })
      .catch((e) => {
        if (!handleDenial(e) && active() && current()) {
          setItems(undefined);
          fail(productError(e));
        }
      });
  }, [
    handleDenial,
    nextRead,
    start,
    queue,
    setNewProducts,
    record,
    setChoices,
    current,
    check,
    setItems,
    fail,
    conflict,
  ]);
  useFocusEffect(refresh);
  return (
    <PageShell
      page={page}
      retry={refresh}
      footer={
        items ? (
          <PrimaryButton
            label="Add a product"
            onPress={() => {
              page.note("");
              page.push("pick");
            }}
          />
        ) : null
      }
    >
      {items ? (
        <Board
          items={items}
          open={page.openProduct}
          remove={(p) => page.remove(p, nextRead)}
          toggle={(p) => {
            nextRead();
            page.toggle(p);
          }}
        />
      ) : !page.error ? (
        <>
          <SkeletonBlock className="h-24" />
          <SkeletonBlock className="h-24" />
        </>
      ) : null}
      <SecondaryButton label="Open existing catalogue" onPress={() => router.push("/catalogues")} />
    </PageShell>
  );
}
