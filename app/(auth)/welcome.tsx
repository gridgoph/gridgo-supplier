import { Image } from "expo-image";
import { Redirect, router } from "expo-router";
import { QrCode } from "lucide-react-native";
import { ScrollView, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { GridgoLogo } from "@/components/GridgoLogo";
import { Pressable } from "@/components/Pressable";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { SessionWait } from "@/components/SessionWait";
import { useSession } from "@/store/session";
import { useSignupDraft } from "@/store/signupDraft";
import { useThemeColors } from "@/hooks/useTheme";
import { useTeamJoin } from "@/store/teamJoin";

/** Source pixels of `welcome.webp` — width / height. */
const ART_RATIO = 1100 / 1055;

/**
 * The door.
 *
 * The floor is the product — press, desk, proofs, the owner reading a sheet.
 * It sits as a hero, not a stamp, and not a full-bleed poster. Copy under it
 * names what the shop can do, not how GRIDGO reviews an application.
 */
export default function WelcomeScreen() {
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const colors = useThemeColors();
  const sessionWait = useSession((state) => state.sessionWait);
  const identity = useSession((state) => state.identity);
  // Mid-way through guided sign-up on this phone (step 0 answered): a
  // restored Clerk session goes back to it rather than to the door.
  const applying = useSignupDraft((state) => state.draft.eligibility?.adult === true);
  const artWidth = Math.round(Math.min(width * 0.78, height * 0.34 * ART_RATIO));
  const artHeight = Math.round(artWidth / ART_RATIO);

  if (identity.kind === "mismatch" || identity.kind === "error") {
    return <Redirect href="/access" />;
  }
  // Removed from a shop's team, and the app restarted on the way out: Sign in
  // is where that is said.
  if (identity.kind === "signed_out" && identity.reason === "team_removed") {
    return <Redirect href="/(auth)/login" />;
  }
  if (identity.kind === "unassigned" && applying) return <Redirect href="/(auth)/signup/start" />;
  if (sessionWait) return <SessionWait tone={sessionWait} role="supplier" />;

  return (
    <ScrollView
      className="gg-screen"
      contentContainerStyle={{
        flexGrow: 1,
        paddingTop: Math.max(insets.top, 12) + 8,
        paddingBottom: Math.max(insets.bottom, 12) + 12,
      }}
    >
      <View className="gg-page grow">
        <GridgoLogo size={48} role="supplier" />

        {/* Only the illustration yields space to larger text. */}
        <View className="my-4 flex-1 items-center justify-center">
          <Image
            source={require("@/assets/illustrations/welcome.webp")}
            contentFit="contain"
            style={{ width: artWidth, maxHeight: artHeight, flex: 1 }}
            accessibilityLabel="A print shop floor: press running, proofs stacked, the owner checking a sheet"
          />
        </View>

        <View className="mb-5 gap-2">
          <Text className={width / fontScale < 240 ? "text-h2 text-text-primary" : "text-display text-text-primary"}>
            Open the shop with GRIDGO
          </Text>
          <Text className="text-body-lg text-text-secondary">Take the job. Run production. Get paid.</Text>
        </View>

        <View className="gap-3">
          <PrimaryButton label="Sign up" hint="Mag-sign up" onPress={() => router.push("/(auth)/signup/start")} />
          <SecondaryButton
            label="Already have an account"
            hint="Naa na koy account"
            onPress={() => router.push("/(auth)/login")}
          />
          {/*
            Joining someone else's shop (report 628471C9): outlined in yellow, the
            way the design marks it, and never filled — Sign up keeps the yellow.
          */}
          <Pressable
            onPress={() => {
              useTeamJoin.getState().startJoining();
              router.push("/join-team");
            }}
            accessibilityRole="button"
            accessibilityLabel="Join a shop's team"
            className="min-h-14 flex-row items-center justify-center gap-3 rounded-field border-2 border-action-yellow px-4 py-2"
            style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
            testID="welcome-join-team"
          >
            <QrCode size={22} color={colors.textPrimary} aria-hidden />
            {/* The words take the button's width beside the icon, and both lines span it,
                centred: a line in a box only as wide as Android measured it lost its last word
                ("Join a shop's", dev-supplier-signin-20261218). The spacer on the right matches
                the icon, so the words stay centred on the button. */}
            <View testID="welcome-join-team-words" className="min-w-0 flex-1 items-center">
              <Text className="self-stretch text-center text-body-lg font-bold text-text-primary">{"Join a shop's team"}</Text>
              <Text className="self-stretch text-center text-caption text-text-secondary">Moapil sa team sa tindahan</Text>
            </View>
            <View style={{ width: 22 }} aria-hidden />
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}
