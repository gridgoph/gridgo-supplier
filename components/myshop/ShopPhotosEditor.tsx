import { CircleCheck } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SetupIcon } from "@/components/myshop/SetupArt";
import { ErrorNotice } from "@/components/ErrorNotice";
import { Pressable } from "@/components/Pressable";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { SkeletonBlock } from "@/components/Skeleton";
import { StatusChip } from "@/components/StatusChip";
import { photoLabel, useShopPhotos } from "@/hooks/useShopPhotos";
import { useThemeColors } from "@/hooks/useTheme";
import { needsFront, photoUrl, slotPhotos, type Slot } from "@/lib/shopPhotos";
import { useSession } from "@/store/session";

function Picture({ uri, initials, label, pin }: { uri: string | null; initials: string; label: string; pin?: boolean }) {
  const [failed, setFailed] = useState<string | null>(null);
  return uri && failed !== uri ? (
    <Image source={{ uri }} cachePolicy="memory" recyclingKey={uri} style={{ width: "100%", height: "100%" }}
      contentFit={pin ? "cover" : "contain"} accessibilityLabel={label} onError={() => setFailed(uri)} />
  ) : <Text className={pin ? "text-body-lg font-bold text-action-yellow-on" : "text-body-lg font-bold text-text-primary"}>{initials}</Text>;
}

export function ShopPhotosEditor({ shopId }: { shopId: string }) {
  const colors = useThemeColors();
  const { bottom } = useSafeAreaInsets();
  const name = useSession((s) => s.user?.supplierName?.trim() || "Your shop");
  const initials = name.split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase();
  const { album, draft, error, progress, stale, save, pick, change, reload, load } = useShopPhotos(shopId);
  const busy = Boolean(progress);
  const dirty = Object.keys(draft).length > 0;
  const frontNeeded = album && needsFront(album, draft);
  const approved = album && slotPhotos(album, "front").approved;

  function tile(slot: Slot) {
    if (!album) return null;
    const front = slot === "front";
    const label = photoLabel[slot];
    const { editor, approved } = slotPhotos(album, slot);
    const edit = draft[slot];
    const present = edit === undefined ? !!editor : !!edit;
    const shown = edit === undefined ? photoUrl(editor) : edit?.uri ?? null;
    return (
      <View className={front ? "gap-2" : "min-w-0 flex-1 gap-2"}>
        <Pressable
          accessibilityRole="button" disabled={busy || stale}
          accessibilityLabel={(present ? "Replace " : "Add ") + label.toLowerCase() + " photo"}
          onPress={() => void pick(slot)}
          className="items-center justify-center overflow-hidden rounded-card border border-outline bg-surface"
          style={({ pressed }) => ({
            minHeight: present || front ? (front ? 188 : 102) : 52,
            borderStyle: front && !present ? "dashed" : "solid", borderWidth: front && !present ? 2 : 1,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          {present ? (
            <View className="w-full items-center justify-center bg-surface-variant" style={{ height: front ? 188 : 102 }}>
              <Picture uri={shown} label={label} initials={initials} />
            </View>
          ) : (
            <View className={front ? "items-center gap-2 p-4" : "flex-row items-center gap-2 p-2"}>
              <SetupIcon name="photo" size={front ? 54 : 24} />
              <Text className="shrink text-center text-body-lg font-bold text-text-primary">
                {front ? "Take a photo of your shopfront" : label}
              </Text>
              {front ? <Text className="text-center text-caption text-text-secondary">Stand across the street. Show the sign and the door.</Text> : null}
            </View>
          )}
        </Pressable>
        {present && !front ? <Text className="text-body font-bold text-text-primary">{label}</Text> : null}
        {edit !== undefined ? (
          <StatusChip tone="neutral" icon="square-pen" label={edit ? "Not saved" : "Will remove"} wrap />
        ) : editor?.status === "rejected" ? (
          <>
            <StatusChip tone="error" icon="circle-x" label="Rejected" wrap />
            <Text className="text-body text-text-primary">{editor.reason || "Choose another photo."}</Text>
          </>
        ) : editor?.status === "pending" ? (
          <StatusChip tone="warning" inkLabel icon="clock" label="Pending review" wrap />
        ) : approved ? <StatusChip tone="success" icon="circle-check" label="Approved" /> : null}
        {approved && (edit || (edit === undefined && editor !== approved)) ? (
          <Text className="text-caption text-text-secondary">Clients still see the approved photo.</Text>
        ) : null}
        {front && edit ? (
          <View className="gap-1">
            {["Make sure the sign is easy to read", "Check that the door is in the picture"].map((line) => (
              <View key={line} className="flex-row items-center gap-2">
                <CircleCheck size={16} color={colors.textSecondary} aria-hidden />
                <Text className="shrink text-body text-text-secondary">{line}</Text>
              </View>
            ))}
          </View>
        ) : null}
        {present ? <SecondaryButton label={front ? "Take it again" : "Replace"} accessibilityLabel={"Choose another " + label.toLowerCase() + " photo"}
          disabled={busy || stale} onPress={() => void pick(slot)} /> : null}
        {editor || edit ? (
          <Pressable className="gg-touch items-center justify-center" accessibilityRole="button" disabled={busy || (stale && edit === undefined)}
            accessibilityLabel={(edit === undefined ? "Remove " : "Undo changes to ") + label.toLowerCase() + " photo"}
            onPress={() => change(slot, edit === undefined ? null : undefined)}>
            <Text className="text-body font-medium text-text-secondary underline">{edit === undefined ? "Remove" : "Undo"}</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  return (
    <View className="gg-screen">
      <ScrollView className="flex-1" contentContainerClassName="mx-auto w-full max-w-xl gap-4 px-5 py-4">
        <Text className="text-body-lg text-text-secondary">Clients see these on the map</Text>
        {!album ? error ? <ErrorNotice message={error} onRetry={load} /> : <SkeletonBlock className="h-48 rounded-card" /> : (
          <>
            {tile("front")}
            <Text className="text-body-lg font-bold text-text-primary" accessibilityRole="header">Add more (optional)</Text>
            <View className="flex-row items-start gap-3">{tile("inside")}{tile("work")}</View>
            <Text className="text-body-lg font-bold text-text-primary" accessibilityRole="header">How clients see you</Text>
            <View className="items-center rounded-card bg-surface-variant p-5">
              <View className="max-w-full flex-row items-center gap-2 rounded-pill border-2 border-accent bg-surface py-1 pl-1 pr-4">
                <View className="h-10 w-10 items-center justify-center overflow-hidden rounded-pill bg-action-yellow">
                  <Picture uri={photoUrl(approved ?? undefined)} label="Approved shopfront" initials={initials} pin />
                </View>
                <Text className="shrink text-body-lg font-bold text-text-primary">{name}</Text>
              </View>
            </View>
            <Text className="text-body text-text-secondary">GRIDGO checks each photo first. No faces or phone numbers, please.</Text>
          </>
        )}
      </ScrollView>
      {album ? (
        <View className="border-t border-outline bg-surface" style={{ paddingBottom: bottom }}>
          <View className="mx-auto w-full max-w-xl gap-2 px-5 py-3">
            {stale ? <ErrorNotice message={error || "Your photos changed. Reload to see the latest photos."} announce
              retryLabel={dirty ? "Discard edits and reload" : "Reload photos"} onRetry={reload} /> : error ? <ErrorNotice message={error} announce onRetry={dirty ? undefined : load} /> : null}
            {!dirty && !album.photos.length ? <Text className="text-center text-body text-text-secondary">Take the shopfront photo first</Text> : null}
            {frontNeeded ? <Text className="text-body text-text-secondary">Add a shopfront photo first, or remove all photos.</Text> : null}
            <PrimaryButton label={progress || "Save"} disabled={!dirty || !!frontNeeded || busy || stale} onPress={() => void save()} />
          </View>
        </View>
      ) : null}
    </View>
  );
}
