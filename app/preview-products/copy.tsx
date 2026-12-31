import { useState } from "react";
import { PrimaryButton } from "@/components/PrimaryButton";
import { Field, Hint } from "@/components/previewProducts/Controls";
import { PageShell, useProductPage } from "@/components/previewProducts/Visit";
import { previewProducts } from "@/lib/api";

export default function CopyProduct() {
  const page = useProductPage();
  const [value, set] = useState("");
  function copy() {
    const { row } = page;
    if (!row || row.paperDestination) return;
    const name = value.trim();
    if (
      !name ||
      page.items?.some((r) => [r.draft, r.approved].some((d) => d?.name.toLowerCase() === name.toLowerCase()))
    )
      return page.fail("Give the copy a different name.");
    void page.run("Making a copy", async () => {
      const next = page.check(await page.commit("Making a copy", () => previewProducts.copy(row, name)));
      await page.released();
      if (!page.current()) return;
      page.queue([]);
      page.record([]);
      page.start(next);
      page.finish("prices");
    });
  }
  return (
    <PageShell page={page} footer={page.row ? <PrimaryButton label="Make a copy" onPress={copy} /> : null}>
      <Hint>Give the copy its own name. Its prices and choices will be saved in a separate draft.</Hint>
      <Field label="New product name" value={value} onChange={set} />
    </PageShell>
  );
}
