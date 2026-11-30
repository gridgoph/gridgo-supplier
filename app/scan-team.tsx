import { useAuth } from "@clerk/expo";
import { CameraView, useCameraPermissions } from "expo-camera";
import { router } from "expo-router";
import { ArrowLeft } from "lucide-react-native";
import { useRef, useState } from "react";
import { Linking, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Pressable } from "@/components/Pressable";
import { PrimaryButton } from "@/components/PrimaryButton";
import { colors } from "@/constants/theme";
import { tokenFromLink } from "@/lib/shopTeam";
import { openTeamCode } from "@/lib/teamJoinFlow";
import { useTeamJoin } from "@/store/teamJoin";

/** The scanner is always dark: it is a camera, in either theme. */
const DARK = colors.dark;

/**
 * Join a shop's team, step 2 of 3 (report 628471C9): point the camera at the
 * QR on the owner's phone.
 *
 * The first readable team code closes the camera: a role QR is previewed and
 * the profile step opens; anything else is ignored with one line, so a menu QR
 * on the counter does not end the scan. A refused code says so here, and the
 * camera keeps looking for the owner's next one.
 */
export default function ScanTeamScreen() {
  const insets = useSafeAreaInsets();
  const { isSignedIn } = useAuth();
  const [permission, requestPermission] = useCameraPermissions();
  const [line, setLine] = useState<string | null>(null);
  const working = useRef(false);
  const refused = useRef<string | null>(null);

  async function onScanned(data: string) {
    if (working.current) return;
    const token = tokenFromLink(data);
    if (!token) {
      setLine("That is not a GRIDGO team QR.");
      return;
    }
    if (token === refused.current) return;
    working.current = true;
    if (!isSignedIn) {
      // Held for after sign-in; step 1 asks for the login first.
      useTeamJoin.getState().holdToken(token);
      router.replace("/join-team");
      return;
    }
    setLine("Checking the code…");
    const found = await openTeamCode(token);
    if (found.kind === "refused") {
      refused.current = token;
      setLine(found.problem);
      working.current = false;
    } else if (found.kind === "legacy") {
      // An older invite: step 1 asks the person to confirm it with Join.
      router.back();
    }
  }

  const back = (
    <Pressable
      onPress={() => router.back()}
      accessibilityRole="button"
      accessibilityLabel="Back"
      className="gg-touch h-11 w-11 items-center justify-center"
    >
      <ArrowLeft size={24} color={DARK.textPrimary} aria-hidden />
    </Pressable>
  );

  if (!permission?.granted) {
    const blocked = permission != null && !permission.canAskAgain;
    return (
      <View className="flex-1 px-4" style={{ backgroundColor: DARK.canvas, paddingTop: insets.top + 8 }}>
        {back}
        <View className="flex-1 justify-center gap-4">
          <Text className="text-h2" style={{ color: DARK.textPrimary }}>
            Point at the QR on the owner&apos;s phone
          </Text>
          <Text className="text-body-lg" style={{ color: DARK.textSecondary }}>
            {blocked ? "Camera is off for GRIDGO. Turn it on in Settings." : "GRIDGO needs the camera for this."}
          </Text>
          <PrimaryButton
            label={blocked ? "Open Settings" : "Allow camera"}
            hint={blocked ? undefined : "Tugoti ang camera"}
            onPress={() => void (blocked ? Linking.openSettings() : requestPermission())}
          />
        </View>
      </View>
    );
  }

  return (
    <View className="flex-1" style={{ backgroundColor: DARK.canvas }}>
      <CameraView
        style={{ flex: 1 }}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
        onBarcodeScanned={({ data }) => void onScanned(data)}
      />
      {/* A dark wash, so the words read over any scene the camera sees. */}
      <View pointerEvents="none" className="absolute inset-0" style={{ backgroundColor: DARK.scrim }} />
      <View pointerEvents="none" className="absolute inset-0 items-center justify-center gap-10 px-6">
        {/* The target: where to hold the code. Corners only, so the code shows through. */}
        <View style={{ width: 240, height: 240 }}>
          {CORNERS.map((corner) => (
            <View
              key={corner.key}
              style={{ position: "absolute", width: 48, height: 48, borderColor: DARK.actionYellow, ...corner.style }}
            />
          ))}
        </View>
        <View className="items-center gap-1">
          <Text className="text-center text-h3" style={{ color: DARK.textPrimary }}>
            Point at the QR on the owner&apos;s phone
          </Text>
          <Text className="text-center text-body-lg italic" style={{ color: DARK.textSecondary }}>
            Itutok sa QR sa telepono sa tag-iya
          </Text>
        </View>
      </View>
      <View className="absolute left-0 right-0 px-2" style={{ top: insets.top + 8 }}>
        {back}
      </View>
      <View className="absolute left-0 right-0 items-center px-6" style={{ bottom: insets.bottom + 24 }}>
        <Text
          className="text-center text-body-lg"
          style={{ color: line ? DARK.textPrimary : DARK.textSecondary }}
          accessibilityLiveRegion="polite"
        >
          {line ?? "Code not working? Ask the owner to show a new one."}
        </Text>
      </View>
    </View>
  );
}

const CORNERS = [
  { key: "tl", style: { top: 0, left: 0, borderTopWidth: 5, borderLeftWidth: 5, borderTopLeftRadius: 16 } },
  { key: "tr", style: { top: 0, right: 0, borderTopWidth: 5, borderRightWidth: 5, borderTopRightRadius: 16 } },
  { key: "bl", style: { bottom: 0, left: 0, borderBottomWidth: 5, borderLeftWidth: 5, borderBottomLeftRadius: 16 } },
  { key: "br", style: { bottom: 0, right: 0, borderBottomWidth: 5, borderRightWidth: 5, borderBottomRightRadius: 16 } },
] as const;
