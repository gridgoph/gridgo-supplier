import { useEffect, useRef, useState } from "react";
import { Image, Text, View } from "react-native";
import { MoneyField } from "@/components/controls/MoneyField";
import { ProductionTimeQuestion } from "@/components/listing/ProductionTimeQuestion";
import { ErrorNotice } from "@/components/ErrorNotice";
import { SamplePhoto } from "@/components/SamplePhoto";
import { SecondaryButton } from "@/components/SecondaryButton";
import { UploadList } from "@/components/UploadList";
import { images } from "@/constants/images";
import { useFileUpload } from "@/hooks/useFileUpload";
import { illustration, rushWithAsk, type Form, type Update } from "@/lib/productForm";
import type { Choices } from "@/lib/previewProducts";
import { productSample } from "@/lib/productSample";
import { formatPhpShort } from "@/lib/money";
import { usePriceExample } from "./PriceExample";
import { ProductSwitch, Chip, Field, Hint, IconAction, Label, Row } from "./Controls";

type Fields = { f: Form; update: Update };
export function Photos({
  f,
  update,
  policy,
  pending,
}: Fields & { policy: () => Promise<boolean>; pending: (value: boolean) => void }) {
  const uploads = useFileUpload("catalog_item_photo", { requireReady: true });
  const [error, setError] = useState("");
  const sampleUri = useRef<string | undefined>(undefined);
  const adding = useRef(false);
  const [choosing, setChoosing] = useState(false);
  const { items, remove } = uploads;
  const ids = f.photoFileIds;
  useEffect(() => {
    const uploaded = items.filter((i) => i.stage === "stored" && i.fileId);
    if (!uploaded.length) return;
    const sample = uploaded.find((i) => i.uri === sampleUri.current);
    update({
      ...(sample?.fileId ? { samplePhotoId: sample.fileId } : {}),
      photoFileIds: [...new Set([...ids, ...uploaded.flatMap((i) => (i.fileId ? [i.fileId] : []))])],
    });
    uploaded.forEach((i) => remove(i.key));
  }, [items, ids, remove, update]);
  useEffect(() => {
    pending(choosing || !!items.length);
    return () => pending(false);
  }, [choosing, items.length, pending]);
  const sampleCode =
    !f.custom && f.subcategoryCode && illustration(f.subcategoryCode) !== "w-tag"
      ? f.subcategoryCode
      : undefined;
  async function add(source: "camera" | "gallery" | "sample") {
    if (adding.current || items.length || ids.length >= 8) return;
    adding.current = true;
    setError("");
    setChoosing(true);
    try {
      if (!(await policy())) return;
      if (source === "sample") {
        if (!sampleCode) return;
        const sample = await productSample(sampleCode);
        sampleUri.current = sample.uri;
        await uploads.addImage(sample);
      } else if (source === "camera") await uploads.takePhoto();
      else await uploads.pickImages(8 - ids.length);
    } catch {
      setError(
        source === "sample"
          ? "Could not open the sample. Try again or choose a photo."
          : "Could not open the camera or photos. Check permissions and try again.",
      );
    } finally {
      adding.current = false;
      setChoosing(false);
    }
  }
  const art = images.previewProducts[f.subcategoryCode ? illustration(f.subcategoryCode) : "w-tag"];
  return (
    <>
      <Label>No logo, watermark or shop name</Label>
      <View className="flex-row gap-3">
        {["✓ Clear photo", "× Shop name"].map((label, i) => (
          <View key={label} className="flex-1 gap-2">
            <View className="h-24 items-center justify-center overflow-hidden rounded-field">
              <Image
                source={art}
                style={{ width: "100%", height: "100%" }}
                resizeMode="cover"
                accessible={false}
              />
              {i ? (
                <Text className="absolute rotate-[-24deg] bg-scrim px-2 text-button text-white">
                  SHOP NAME
                </Text>
              ) : null}
            </View>
            <Text className={i ? "text-button text-error" : "text-button text-success"}>{label}</Text>
          </View>
        ))}
      </View>
      {ids.map((id, i) => (
        <View key={id} className="gg-card flex-row flex-wrap items-center gap-2">
          <View className="w-16 shrink-0">
            <SamplePhoto fileId={id} altText={"Photo " + (i + 1)} gutter="tight" />
          </View>
          <View className="min-w-0 flex-1">
            <Label>{i ? "Photo " + (i + 1) : "Cover"}</Label>
            {id === f.samplePhotoId ? <Hint>GRIDGO sample</Hint> : null}
          </View>
          <View className="flex-row shrink-0 items-center gap-2">
            {i ? (
              <IconAction
                label="↑"
                accessibilityLabel={"Move photo " + (i + 1) + " up"}
                onPress={() => {
                  const next = ids.slice();
                  [next[i - 1], next[i]] = [next[i], next[i - 1]];
                  update({ photoFileIds: next });
                }}
              />
            ) : null}
            <IconAction
              label="×"
              accessibilityLabel={"Remove photo " + (i + 1)}
              onPress={() => update({ photoFileIds: ids.filter((x) => x !== id) })}
            />
          </View>
        </View>
      ))}
      {error ? <ErrorNotice announce message={error} /> : null}
      {items.length ? (
        <UploadList
          items={items}
          wording="photo"
          emptyHint=""
          onRetry={uploads.retry}
          onRemove={uploads.remove}
          onCancel={uploads.cancel}
          onReplace={uploads.replace}
        />
      ) : null}
      {ids.length < 8 && !items.length ? (
        <View className="gg-card gap-3">
          <Row icon="h-camera" title="Add a photo" detail="Use your own work." />
          {sampleCode && (!f.samplePhotoId || !ids.includes(f.samplePhotoId)) ? (
            <SecondaryButton
              label="Use sample illustration"
              hint="Upload the clear example above for review."
              disabled={choosing}
              onPress={() => add("sample")}
            />
          ) : null}
          <SecondaryButton label="Choose from phone" disabled={choosing} onPress={() => add("gallery")} />
          <SecondaryButton label="Take a photo" disabled={choosing} onPress={() => add("camera")} />
        </View>
      ) : null}
      <Hint>The first photo is the cover. Move a photo up to change the order. Up to 8 photos.</Hint>
    </>
  );
}

export function Files({ f, update, choices: c }: Fields & { choices: Choices }) {
  const codes = f.formatCodes;
  const remove = (code: string) => update({ formatCodes: codes.filter((x) => x !== code) });
  return (
    <View className="gg-card gap-3">
      <Row icon="folder" title="Files accepted" />
      {!codes.length ? <Hint>Choose a file type or link your shop accepts.</Hint> : null}
      {(["file", "url"] as const).map((kind) => (
        <View className="gap-2" key={kind}>
          <Label>{kind === "file" ? "File types" : "Links accepted"}</Label>
          <View className="flex-row flex-wrap gap-2">
            {c.formats
              .filter((t) => t.inputKind === kind)
              .map((t) => (
                <Chip
                  key={t.code}
                  selected={codes.includes(t.code)}
                  label={t.name + (kind === "file" && !t.uploadable ? " · via link" : "")}
                  onPress={() =>
                    codes.includes(t.code) ? remove(t.code) : update({ formatCodes: [...codes, t.code] })
                  }
                />
              ))}
          </View>
        </View>
      ))}
      {codes
        .filter((code) => !c.formats.some((t) => t.code === code))
        .map((code) => (
          <SecondaryButton
            label={"Remove unavailable format " + code}
            key={code}
            onPress={() => remove(code)}
          />
        ))}
    </View>
  );
}

export function Timing({
  f,
  update,
  choices: c,
  showFiles,
}: Fields & { choices: Choices; showFiles: boolean }) {
  const projection = usePriceExample(f, true);
  const day = c.lines.find((l) => l.id === f.supplierServiceId)?.dayMinutes;
  return (
    <>
      <View className="gg-card gap-3">
        <ProductionTimeQuestion choice={f.time} dayMinutes={day} onChange={(time) => update({ time })} />
        <Hint>We count only your working hours and days.</Hint>
      </View>
      {showFiles ? <Files f={f} update={update} choices={c} /> : null}
      {f.mode === "ask" ? (
        <Hint>Agree on rush work when you send your quote.{f.rush ? " " + rushWithAsk : ""}</Hint>
      ) : (
        <View className="gg-card gap-3">
          <View className="flex-row items-center justify-between">
            <Label>Offer rush</Label>
            <ProductSwitch
              accessibilityLabel="Offer rush"
              value={f.rush}
              onValueChange={(rush) => update({ rush })}
            />
          </View>
          {f.rush ? (
            <>
              <ProductionTimeQuestion
                choice={f.rushTime}
                dayMinutes={day}
                onChange={(rushTime) => update({ rushTime })}
              />
              <Label>Extra per order</Label>
              <MoneyField
                size="product"
                preserveInput
                value={f.rushFee}
                accessibilityLabel="Extra per order"
                onChange={(rushFee) => update({ rushFee })}
              />
              {projection.result?.item.rush ? (
                <Hint>
                  Clients see +{formatPhpShort(projection.result.item.rush.clientFeeMinor)} per order
                </Hint>
              ) : null}
            </>
          ) : null}
        </View>
      )}
      <Field
        label="What the client should prepare"
        multiline
        maxLength={500}
        placeholder="Optional"
        value={f.prep}
        onChange={(prep) => update({ prep })}
      />
    </>
  );
}
