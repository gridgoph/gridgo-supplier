import { render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { PaperPriceGrid } from "@/components/paper/PaperPriceGrid";
import { tiers } from "@/lib/paperPrices";

// Run the same TextInput mapping used on device. A mock or a browser misses
// the native textAlign class conversion in react-native-css.
jest.mock("react-native", () => jest.requireActual("@/test/nativeTextInput").nativeTextInput());
const { registerCSS } = jest.requireActual<{ registerCSS: (css: string) => void }>("react-native-css/jest");

it("renders every document tier with centred native prices", async () => {
  registerCSS(".text-center { text-align: center; } .min-h-11 { min-height: 44px; }");
  await render(
    <PaperPriceGrid name="Documents" unit="page" boxes={[["a4"]]} rows={tiers.documents}
      draft={{}} disabled={false} change={jest.fn()} cell={(_, tier) => ({ key: tier.ink, amount: 300 })} />,
  );
  for (const { label, hint } of tiers.documents) {
    const input = screen.getByLabelText(["Documents", "A4", label, hint].join(", "));
    expect(StyleSheet.flatten(input.props.style)).toMatchObject({ minHeight: 44, textAlign: "center" });
    expect(input.props.value).toBe("3");
  }
});
