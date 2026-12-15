import { useAuth } from "@clerk/expo";
import { useCameraPermissions } from "expo-camera";
import * as Linking from "expo-linking";
import { router, useFocusEffect } from "expo-router";
import { Store } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { Linking as SystemLinking, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ErrorNotice } from "@/components/ErrorNotice";
import { Pressable } from "@/components/Pressable";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { SkeletonBlock } from "@/components/Skeleton";
import { JoinStepHeader } from "@/components/team/JoinStepHeader";
import { TeamQr } from "@/components/team/TeamQr";
import { useThemeColors, useThemeName } from "@/hooks/useTheme";
import { colors as palette } from "@/constants/theme";
import * as api from "@/lib/api";
import { inviteTimeLeft, tokenFromLink, type ShopSummary, type TeamInvite } from "@/lib/shopTeam";
import { enterJoinedShop, joinProblem, openTeamCode } from "@/lib/teamJoinFlow";
import { useSession } from "@/store/session";
import { useTeamJoin } from "@/store/teamJoin";

/** What the drawing of a QR encodes: nothing a camera could act on. */
const PICTURE_ONLY = "GRIDGO";

/**
 * Join a shop's team, step 1 of 3 (report 628471C9): scan your shop's QR.
 *
 * Each person joins with their own login, so this needs a signed-in session
 * first (GRIDGO previews and claims a code only for one): someone not signed
 * in is offered the mobile-and-code login, which asks for no email and no
 * password. Then the camera, on the tap that asks for it, and the scanner.
 *
 * A join link opened from a chat lands here too, with its code in the
 * fragment, and goes straight to the profile step. An email or phone invite
 * an older owner app sent is still found and offered above the scan.
 */
export default function JoinTeamScreen() {
  const { isLoaded, isSignedIn } = useAuth();
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const scheme = useThemeName();
  const identity = useSession((s) => s.identity);
  const logout = useSession((s) => s.logout);
  const token = useTeamJoin((s) => s.token);
  const url = Linking.useLinkingURL();
  const [permission, requestPermission] = useCameraPermissions();
  const [invites, setInvites] = useState<TeamInvite[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [joined, setJoined] = useState<ShopSummary | null>(null);
  const [legacyReady, setLegacyReady] = useState(false);
  const opened = useRef<string | null>(null);

  // A join link that opened the app carries its token in the fragment.
  useEffect(() => {
    useTeamJoin.getState().startJoining();
    const fromLink = tokenFromLink(url);
    if (fromLink) useTeamJoin.getState().holdToken(fromLink);
  }, [url]);

  // Wait for the session bridge to settle: on a cold open from a link this
  // screen mounts before the bearer is attached.
  const settled = isSignedIn === true && identity.kind !== "loading" && identity.kind !== "signed_out";

  // A code already in hand (a link, or a scan before signing in): on to step 3.
  useEffect(() => {
    if (!settled || !token || opened.current === token) return;
    opened.current = token;
    setBusy(true);
    void openTeamCode(token).then((found) => {
      setBusy(false);
      if (found.kind === "refused") setProblem(found.problem);
      setLegacyReady(found.kind === "legacy");
    });
  }, [settled, token]);

  const loadInvites = useCallback(async () => {
    if (!settled) return;
    try {
      setInvites(await api.discoverShopInvites());
    } catch {
      setInvites([]);
    }
  }, [settled]);

  useFocusEffect(
    useCallback(() => {
      void loadInvites();
    }, [loadInvites]),
  );

  async function claimInvite(claimWith?: { inviteId: string } | { token: string }) {
    setBusy(true);
    setProblem(null);
    try {
      const shop = claimWith ? await api.claimShopInvite(claimWith, useTeamJoin.getState().name ?? undefined) : joined;
      if (shop?.status === "active") {
        setJoined(shop);
        useTeamJoin.getState().dropToken();
      }
      await enterJoinedShop(shop);
    } catch (error) {
      setProblem(joinProblem(error));
    } finally {
      setBusy(false);
    }
  }

  async function allowCamera() {
    setProblem(null);
    if (permission?.granted) {
      router.push("/scan-team");
      return;
    }
    if (permission && !permission.canAskAgain) {
      void SystemLinking.openSettings();
      return;
    }
    const answer = await requestPermission();
    if (answer.granted) router.push("/scan-team");
  }

  if (!isLoaded) {
    return (
      <View className="gg-screen gg-page gap-4" style={{ paddingTop: insets.top + 12 }}>
        <SkeletonBlock className="h-8 w-2/3" />
        <SkeletonBlock className="h-12 w-full" />
      </View>
    );
  }

  if (!isSignedIn) {
    return (
      <View className="gg-screen gg-page gap-6" style={{ paddingTop: insets.top + 12 }}>
        <JoinStepHeader step={1} />
        <View className="gap-2">
          <Text className="text-h1 text-text-primary" accessibilityRole="header">
            Join a shop&apos;s team
          </Text>
          <Text className="text-body-lg text-text-secondary">
            Your own login first, with your mobile and a texted code. Then scan the owner&apos;s QR.
          </Text>
        </View>
        <View className="gap-3">
          <PrimaryButton label="Continue with my mobile" onPress={() => router.push("/(auth)/join-account")} />
          <SecondaryButton label="Sign in with my mobile" onPress={() => router.push("/(auth)/phone-sign-in")} />
          <SecondaryButton label="Sign in with email" onPress={() => router.push("/(auth)/login")} />
        </View>
      </View>
    );
  }

  if (joined) {
    return (
      <View className="gg-screen gg-page justify-center gap-5">
        <Text className="text-h2 text-text-primary">You joined {joined.name}</Text>
        {problem ? <ErrorNotice message="We couldn’t open the shop. Try again." /> : null}
        <PrimaryButton label={busy ? "Opening…" : "Open shop"} disabled={busy} onPress={() => void claimInvite()} />
      </View>
    );
  }

  const live = (invites ?? []).filter((invite) => inviteTimeLeft(invite.expiresAt) != null);
  const blocked = permission != null && !permission.granted && !permission.canAskAgain;

  return (
    <View
      className="gg-screen gg-page gap-5"
      style={{ paddingTop: insets.top + 12, paddingBottom: insets.bottom + 16 }}
    >
      <JoinStepHeader step={1} />

      <View className="gap-2">
        <Text className="text-h1 text-text-primary" accessibilityRole="header">
          Scan your shop&apos;s QR
        </Text>
        <Text className="text-body-lg text-text-secondary">
          Ask the owner to open <Text className="font-bold text-text-primary">Team › Add to your team</Text> on their
          phone.
        </Text>
      </View>

      {problem ? <ErrorNotice message={problem} /> : null}

      {/* An older invite link: it joins only when the person says so. */}
      {legacyReady && token ? (
        <View className="gg-card flex-row items-center gap-3">
          <Store size={20} color={colors.textPrimary} aria-hidden />
          <Text className="min-w-0 flex-1 text-body-lg font-medium text-text-primary">Invite ready</Text>
          <Pressable
            onPress={() => void claimInvite({ token })}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Join with this invite"
            className="gg-touch rounded-pill border border-outline px-4 py-2"
          >
            <Text className="text-button text-text-primary">Join</Text>
          </Pressable>
        </View>
      ) : null}

      {live.map((invite) => (
        <View key={invite.id} className="gg-card flex-row items-center gap-3">
          <Store size={20} color={colors.textPrimary} aria-hidden />
          <Text className="min-w-0 flex-1 text-body-lg font-medium text-text-primary" numberOfLines={1}>
            {invite.shop?.name || "A print shop"}
          </Text>
          <Pressable
            onPress={() => void claimInvite({ inviteId: invite.id })}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={`Join ${invite.shop?.name || "this shop"}`}
            className="gg-touch rounded-pill border border-outline px-4 py-2"
          >
            <Text className="text-button text-text-primary">Join</Text>
          </Pressable>
        </View>
      ))}

      {/* The picture of what to look for. It encodes nothing usable. */}
      <View className="min-h-0 flex-1 items-center justify-center gap-4 rounded-card bg-surface px-6">
        <View
          className="rounded-card p-3"
          style={scheme === "dark" ? { backgroundColor: palette.light.surface } : undefined}
          aria-hidden
        >
          <TeamQr value={PICTURE_ONLY} size={112} />
        </View>
        <Text className="text-center text-body-lg text-text-secondary">
          No email, no password. The QR connects you to the shop.
        </Text>
      </View>

      <View className="gap-0.5">
        <Text className="text-body text-text-secondary">GRIDGO uses the camera only to scan this code.</Text>
        <Text className="text-body italic text-text-secondary">Ang camera gamiton ra para i-scan ang code.</Text>
      </View>

      <PrimaryButton
        label={blocked ? "Open Settings" : busy ? "Opening…" : "Allow camera"}
        hint={blocked ? "Turn on the camera for GRIDGO" : "Tugoti ang camera"}
        disabled={busy}
        onPress={() => void allowCamera()}
      />

      {identity.kind !== "supplier" ? (
        <Pressable onPress={() => void logout()} accessibilityRole="button" className="gg-touch items-center justify-center">
          <Text className="text-button text-text-muted">Sign out</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
