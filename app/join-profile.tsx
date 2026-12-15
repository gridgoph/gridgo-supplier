import { useUser } from "@clerk/expo";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { Redirect, router } from "expo-router";
import { Camera, Check } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ErrorNotice } from "@/components/ErrorNotice";
import { FormScrollView } from "@/components/FormScrollView";
import { Pressable } from "@/components/Pressable";
import { PrimaryButton } from "@/components/PrimaryButton";
import { FieldShell } from "@/components/controls/FieldShell";
import { TextField } from "@/components/controls/TextField";
import { JoinStepHeader } from "@/components/team/JoinStepHeader";
import { TEAM_PHOTO_MAX_BYTES } from "@/components/team/TeamPhotoPicker";
import { useThemeColors } from "@/hooks/useTheme";
import * as api from "@/lib/api";
import { newUploadItem, uploadFile, type UploadItem } from "@/lib/files";
import { withSystemPicker } from "@/lib/sharedDevice";
import { enterJoinedShop, isStaleCode, joinProblem } from "@/lib/teamJoinFlow";
import type { ShopSummary } from "@/lib/shopTeam";
import { pinNameProblem } from "@/lib/teamRoster";
import { canPickOnWeb, pickFileOnWeb } from "@/lib/webFilePick";
import { useTeamJoin } from "@/store/teamJoin";

/**
 * Join a shop's team, step 3 of 3 (report 628471C9): the person's profile,
 * then "Join the team".
 *
 * The scanned role QR has already been read back, so the green line says
 * which shop and which role before anything is used. "Join the team" claims
 * the code with the name typed here; GRIDGO makes them an active Staff member
 * or Manager at once. The optional photo can only be bound by a member of the
 * shop, so it is picked here and sent right after the claim — a photo that
 * fails to send never undoes the join.
 *
 * A code lives a minute. One that changed while the person typed says so, and
 * the camera opens again; the name typed is kept.
 */
export default function JoinProfileScreen() {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const { user } = useUser();
  const token = useTeamJoin((s) => s.token);
  // Held from the moment the step opened: joining clears the store on the way out.
  const [preview] = useState(() => useTeamJoin.getState().preview);
  const [name, setName] = useState(() => useTeamJoin.getState().name ?? user?.firstName ?? "");
  const [photo, setPhoto] = useState<UploadItem | null>(null);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [joined, setJoined] = useState<ShopSummary | null>(null);
  const [stale, setStale] = useState(false);

  if (!preview) return <Redirect href="/join-team" />;

  const roleName = preview.role === "manager" ? "Manager" : "Staff";
  const nameProblem = pinNameProblem(name);

  async function pickPhoto() {
    if (canPickOnWeb()) {
      const picked = await pickFileOnWeb("image/*");
      if (!picked) return;
      setPhoto(
        newUploadItem({
          key: "team-photo",
          uri: picked.uri,
          fileName: picked.name || "team-photo.jpg",
          mimeType: picked.mimeType,
          sizeBytes: picked.size,
          file: picked.file,
        }),
      );
      return;
    }
    const result = await withSystemPicker(() =>
      ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8 }),
    );
    const asset = result.canceled ? null : result.assets[0];
    if (!asset) return;
    if (asset.fileSize && asset.fileSize > TEAM_PHOTO_MAX_BYTES) {
      setProblem("That photo is too big. Pick one under 5 MB.");
      return;
    }
    setPhoto(
      newUploadItem({
        key: "team-photo",
        uri: asset.uri,
        fileName: asset.fileName || "team-photo.jpg",
        mimeType: asset.mimeType ?? null,
        sizeBytes: asset.fileSize ?? null,
      }),
    );
  }

  async function sendPhoto() {
    if (!photo) return;
    try {
      const sent = await uploadFile(photo, "shop_team_photo", () => undefined);
      if (sent.ok) await api.updateTeamSelf({ photoFileId: sent.fileId });
    } catch {
      // They can add it later from their card on Team.
    }
  }

  async function join() {
    setTried(true);
    if (busy || nameProblem || (!token && !joined)) return;
    setBusy(true);
    setProblem(null);
    let shop = joined;
    try {
      if (!shop && token) {
        useTeamJoin.getState().holdName(name);
        shop = await api.claimShopInvite({ token }, name.trim());
        setJoined(shop);
        useTeamJoin.getState().dropToken();
      }
      // A used QR cannot be claimed twice. Retry only opening the shop.
      await enterJoinedShop(shop, sendPhoto);
    } catch (error) {
      setStale(!shop && isStaleCode(error));
      setProblem(shop ? `You joined ${shop.name}. We couldn’t open it. Try again.` : joinProblem(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <FormScrollView contentClassName="gg-page flex-1" fillHeight>
      <View className="flex-1 gap-5" style={{ paddingTop: insets.top + 12, paddingBottom: insets.bottom + 16 }}>
        <JoinStepHeader step={3} onBack={() => router.replace("/join-team")} />

        <View className="gap-2">
          <Text className="text-h1 text-text-primary" accessibilityRole="header">
            {preview.role === "manager" ? "Your manager profile" : "Your staff profile"}
          </Text>
          <Text className="text-body-lg text-text-secondary">The owner and team see this on every job you handle.</Text>
        </View>

        <View
          className="flex-row items-center gap-3 rounded-card px-4 py-3"
          style={{ backgroundColor: `${colors.success}26` }}
          testID="joining-line"
        >
          <Check size={18} color={colors.success} strokeWidth={2.5} aria-hidden />
          <Text className="min-w-0 flex-1 text-body-lg" style={{ color: colors.success }}>
            {joined ? "Joined " : "Joining "}
            <Text className="font-bold">
              {preview.shopName ?? "the shop"} · as {roleName}
            </Text>
          </Text>
        </View>

        <Pressable
          onPress={() => void pickPhoto()}
          disabled={busy || !!joined}
          accessibilityRole="button"
          accessibilityLabel={photo ? "Change the photo" : "Add a photo, optional"}
          className="flex-row items-center gap-4"
          style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
        >
          {photo ? (
            <Image
              source={{ uri: photo.uri }}
              contentFit="cover"
              style={{ width: 72, height: 72, borderRadius: 36 }}
              accessibilityIgnoresInvertColors
            />
          ) : (
            <View
              className="items-center justify-center rounded-pill border-2 border-dashed border-outline"
              style={{ width: 72, height: 72 }}
            >
              <Camera size={26} color={colors.textSecondary} aria-hidden />
            </View>
          )}
          <View className="min-w-0 flex-1">
            <Text className="text-body-lg font-bold text-text-primary">{photo ? "Change the photo" : "Add a photo"}</Text>
            <Text className="text-body text-text-muted">Optional · Pwede ra wala</Text>
          </View>
        </Pressable>

        <FieldShell label="Your name" error={tried ? nameProblem : null}>
          <TextField editable={!joined && !busy} value={name} onChange={setName} kind="name" placeholder="Your name" accessibilityLabel="Your name" />
        </FieldShell>

        <View className="flex-1" />

        {problem ? <ErrorNotice message={problem} /> : null}
        {stale ? (
          <PrimaryButton label="Scan the new code" onPress={() => router.replace("/scan-team")} />
        ) : (
          <PrimaryButton
            label={busy ? "Joining…" : joined ? "Open shop" : "Join the team"}
            hint={joined ? undefined : "Moapil sa team"}
            disabled={busy}
            onPress={() => void join()}
          />
        )}
      </View>
    </FormScrollView>
  );
}
