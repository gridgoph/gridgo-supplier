import { Text, View } from "react-native";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { ProductRow } from "@/components/previewProducts/Board";
import { Sticker } from "@/components/previewProducts/Controls";
import { PageShell, useProductPage } from "@/components/previewProducts/Visit";

export default function ProductResult() {
  const page = useProductPage();
  const { row, sent, batch } = page;
  const drafts = row?.status === "draft" ? [row, ...batch] : [];
  const isBatch = sent.length + drafts.length > 1;
  return (
    <PageShell page={page} footer={<PrimaryButton label="See all products" onPress={() => page.finish()} />}>
      {row ? (
        <>
          <View className="items-center gap-3">
            <Sticker name="h-check" size={84} />
            <Text className="text-h2 text-text-primary">
              {isBatch
                ? sent.length +
                  " sent, " +
                  drafts.length +
                  (drafts.length === 1 ? " saved as a draft" : " saved as drafts")
                : row.status === "approved"
                  ? "Changes saved"
                  : "Sent to GRIDGO"}
            </Text>
          </View>
          {[...sent, ...drafts].map((item) => (
            <ProductRow key={item.id} product={item} />
          ))}
          {!drafts.length ? (
            <SecondaryButton label="Add another like this" onPress={() => page.push("copy")} />
          ) : null}
        </>
      ) : null}
    </PageShell>
  );
}
