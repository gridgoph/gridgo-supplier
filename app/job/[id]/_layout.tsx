import { Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Stack } from "expo-router";

import { radius } from "@/constants/theme";
import { nestedStackScreenOptions } from "@/lib/navigationOptions";
import { useThemeName } from "@/hooks/useTheme";
import { isShopOwner, useSession } from "@/store/session";

/**
 * The job workspace and the flow screens it opens.
 *
 * Every state-changing step is its own screen with one clear action, so nothing
 * that commits the shop to work can happen from a row tap.
 *
 * Accept, decline, proof of fulfilment and packaging readiness are pushed as full
 * screens: each is a commitment with fields to fill and consequences to read,
 * and a sheet would crop them and invite a half-filled form to be swiped away.
 * A production update is the opposite — one short, reversible step over a job
 * the shop is already looking at — so it is presented as a sheet that drags
 * away, with the job still behind it.
 */
/**
 * Android lays a form sheet's content out at its tallest stop, so at a lower
 * stop the action sat below the visible part with nothing to scroll it up
 * (gridgo-supplier#350): one full-height stop, with `FlowScreen` pinning the
 * action. iOS sizes the sheet natively and the pinned layout is unproven
 * there, so it keeps its two stops — enough for the choice and the note, and
 * all the way up once the keyboard is in the way.
 */
function productionSheetDetents(): number[] {
  return Platform.OS === "android" ? [1] : [0.6, 1];
}

export default function JobLayout() {
  const scheme = useThemeName();
  const { top } = useSafeAreaInsets();
  const owner = useSession((s) => isShopOwner(s.user));

  return (
    <Stack screenOptions={nestedStackScreenOptions(scheme, top)}>
      <Stack.Screen name="index" options={{ title: "Job" }} />
      <Stack.Screen name="accept" options={{ title: "Accept job" }} />
      <Stack.Screen name="decline" options={{ title: "Decline job" }} />
      <Stack.Screen name="give-back" options={{ title: "Give job back" }} />
      {/*
        Cancelling, renegotiating and the payout evidence are the Owner's:
        GRIDGO refuses them to Staff, so the screens are not mounted for them.
      */}
      <Stack.Protected guard={owner}>
        <Stack.Screen name="cancel" options={{ title: "Cancel job" }} />
        <Stack.Screen name="reschedule" options={{ title: "New deadline" }} />
        <Stack.Screen name="change" options={{ title: "Request a change" }} />
        <Stack.Screen name="colour" options={{ title: "Colour correction" }} />
        <Stack.Screen name="fulfilment" options={{ title: "Proof of fulfilment" }} />
      </Stack.Protected>
      <Stack.Screen name="progress-photo" options={{ title: "Production photo" }} />
      <Stack.Screen name="finished" options={{ title: "Finished products" }} />
      <Stack.Screen
        name="advance"
        options={{
          title: "Production update",
          // The sheet draws its own title and a way out (FlowScreen), as
          // Android already shows it; a header on top said it twice.
          headerShown: false,
          presentation: "formSheet",
          sheetAllowedDetents: productionSheetDetents(),
          sheetGrabberVisible: true,
          sheetCornerRadius: radius.card,
          sheetElevation: 24,
        }}
      />
      <Stack.Screen
        name="progress"
        options={{
          title: "Printing progress",
          // The sheet draws its own title and a way out (FlowScreen), as
          // Android already shows it; a header on top said it twice.
          headerShown: false,
          presentation: "formSheet",
          sheetAllowedDetents: productionSheetDetents(),
          sheetGrabberVisible: true,
          sheetCornerRadius: radius.card,
          sheetElevation: 24,
        }}
      />
      <Stack.Screen name="self-qc" options={{ title: "Packaging" }} />
      <Stack.Screen name="handoff" options={{ title: "Packaging ready" }} />
      <Stack.Screen name="counter-code" options={{ title: "Hand over" }} />
      <Stack.Screen name="print" options={{ title: "Print" }} />
      <Stack.Screen name="messages" options={{ title: "Rider messages" }} />
      <Stack.Screen name="client-messages" options={{ title: "Client messages" }} />
    </Stack>
  );
}
