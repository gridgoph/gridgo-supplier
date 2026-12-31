import { Stack } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ProductVisit } from "@/components/previewProducts/Visit";
import { useThemeName } from "@/hooks/useTheme";
import { nestedStackScreenOptions } from "@/lib/navigationOptions";
import { productPreviewOwner, useSession } from "@/store/session";

export default function ProductsLayout() {
  const owner = useSession(productPreviewOwner);
  const scheme = useThemeName();
  const { top } = useSafeAreaInsets();
  if (!owner) return null;
  return (
    <ProductVisit key={owner} owner={owner}>
      <Stack screenOptions={nestedStackScreenOptions(scheme, top)}>
        <Stack.Screen name="index" options={{ title: "Products" }} />
        <Stack.Screen name="pick" options={{ title: "What do you make?" }} />
        <Stack.Screen name="detail" options={{ title: "Product" }} />
        <Stack.Screen name="copy" options={{ title: "Copy product" }} />
        <Stack.Screen name="prices" options={{ title: "Options and prices" }} />
        <Stack.Screen name="choices" options={{ title: "Choices and extras" }} />
        <Stack.Screen name="photos" options={{ title: "Product photos" }} />
        <Stack.Screen name="files" options={{ title: "Files accepted" }} />
        <Stack.Screen name="time" options={{ title: "Ready time and files" }} />
        <Stack.Screen name="preview" options={{ title: "Client preview" }} />
        <Stack.Screen name="approved" options={{ title: "Approved version" }} />
        <Stack.Screen name="waiting" options={{ title: "Waiting for GRIDGO" }} />
        <Stack.Screen name="result" options={{ title: "Your products" }} />
      </Stack>
    </ProductVisit>
  );
}
