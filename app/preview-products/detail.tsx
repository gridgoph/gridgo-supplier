import { useCallback } from "react";
import { useFocusEffect } from "expo-router";
import { fileFormatName } from "@/data/fileFormats";
import { useReadVersion } from "@/hooks/useReadVersion";
import { previewProducts } from "@/lib/api";
import { choiceLine, readProductionChoice } from "@/lib/productionDays";
import { revisionTarget, type RevisionSection } from "@/lib/previewProducts";
import { Text, View } from "react-native";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { ProductRow } from "@/components/previewProducts/Board";
import { Hint, Label, Row } from "@/components/previewProducts/Controls";
import { PageShell, useProductPage } from "@/components/previewProducts/Visit";
import { askPick } from "@/store/sheets";

export default function ProductDetail() {
  const page = useProductPage();
  const { row, push, dirty, dirtyRef, current, check, start, remember, handleDenial, fail, gone, rowRef } = page;
  const rowId = row?.id;
  const nextRead = useReadVersion();
  const refresh = useCallback(() => {
    if (!rowId || dirty || dirtyRef.current) return;
    const active = nextRead();
    fail("");
    previewProducts
      .get(rowId)
      .then((fresh) => {
        if (!active() || !current() || dirtyRef.current) return;
        const checked = check(fresh);
        // A save can answer after this read began. Never go back to the older version.
        if (checked.id !== rowId || checked.version < (rowRef.current?.version ?? 0)) return;
        start(checked);
        remember(checked);
      })
      .catch(async (e) => {
        if (!(await handleDenial(e, { id: rowId })) && active() && current())
          fail("Could not check for updates. The status shown here may be old. Try again.");
      });
  }, [rowId, dirty, dirtyRef, nextRead, current, check, start, remember, handleDenial, fail, rowRef]);
  useFocusEffect(refresh);
  const time = row && readProductionChoice(row.draft);
  const filesDetail = row?.draft.formatCodes
    .map((code) => fileFormatName(code, page.choices?.formats ?? []))
    .join(", ");
  if (!row)
    return (
      <PageShell page={page}>
        <SecondaryButton label="Reopen Products" onPress={() => page.finish()} />
      </PageShell>
    );
  if (gone) return <PageShell page={page}>{null}</PageShell>;
  async function fixAndSend() {
    if (!row) return;
    const target = revisionTarget(row);
    if (target) return push(target);
    const chosen = await askPick({
      title: "What needs changes?",
      body: row.reason ?? "Choose the section to update. Your other saved details stay as they are.",
      selected: null,
      options: [
        { value: "photos", label: "Photos", detail: String(row.draft.photoFileIds.length) },
        {
          value: "prices",
          label: "Prices and options",
          detail: row.draft.groups.map((g) => g.name).join(", ") || undefined,
        },
        { value: "time", label: "Ready time", detail: time ? choiceLine(time) : undefined },
        { value: "files", label: "Files accepted", detail: filesDetail || undefined },
      ],
    });
    if (chosen) push(chosen as RevisionSection);
  }
  return (
    <PageShell
      page={page}
      retry={refresh}
      footer={
        <PrimaryButton
          label={row.status === "needs_revision" ? "Fix and send again" : "Edit product"}
          onPress={() => (row.status === "needs_revision" ? void fixAndSend() : push("prices"))}
        />
      }
    >
      <ProductRow
        product={row}
        hideReason={row.status === "needs_revision"}
        toggle={() => page.toggle(row, nextRead)}
      />
      {row.status === "needs_revision" ? (
        <View className="gg-card gap-1">
          <Label>What GRIDGO asked to change</Label>
          <Text className="text-body text-error">
            {row.reason || "Check the section that needs changes, then send again."}
          </Text>
          <Hint>Choose the section to update below. Your saved prices stay as they are.</Hint>
        </View>
      ) : null}
      {row.status === "pending" ? (
        <Hint>GRIDGO is reviewing this version. Saving edits will withdraw it.</Hint>
      ) : null}
      {row.approved ? (
        <SecondaryButton label="View approved version" onPress={() => push("approved")} />
      ) : null}
      {row.status === "pending" ? (
        <SecondaryButton label="View pending version" onPress={() => push("waiting")} />
      ) : null}
      <View className="gg-card gap-4">
        <Row
          icon="h-coins"
          title="Prices and options"
          detail={row.draft.groups.map((g) => g.name).join(", ")}
          onPress={() => push("prices")}
        />
        <Row
          icon="photo"
          title="Photos"
          detail={String(row.draft.photoFileIds.length)}
          onPress={() => push("photos")}
        />
        <Row
          icon="clock"
          title="Ready time"
          detail={time ? choiceLine(time) : undefined}
          onPress={() => push("time")}
        />
        <Row
          icon="folder"
          title="Files accepted"
          detail={filesDetail}
          onPress={() => push("files")}
        />
        {row.submitAction === "review" || row.submitAction === "immediate" ? (
          <Row icon="h-check" title="Review changes" onPress={() => push("preview")} />
        ) : null}
      </View>
      {row.approved ? (
        <SecondaryButton
          label={row.paused ? "Resume product" : "Pause product"}
          onPress={() => page.toggle(row, nextRead)}
        />
      ) : null}
      <SecondaryButton label="Copy product" onPress={() => push("copy")} />
      <SecondaryButton label="Delete product" onPress={() => page.remove(row, nextRead)} />
    </PageShell>
  );
}
