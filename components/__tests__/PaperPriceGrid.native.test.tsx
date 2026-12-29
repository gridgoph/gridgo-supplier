import { render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { PaperPriceGrid } from "@/components/paper/PaperPriceGrid";
import { listingCell, tiers } from "@/lib/paperPrices";
import { legacyPaper } from "@/test/fixtures/paperPrices";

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

it("keeps native option prices editable and a conflicting paper locked", async () => {
  const item = legacyPaper.listings[0];
  await render(
    <PaperPriceGrid name={item.name} unit="page" boxes={[["long"], ["a3"]]} rows={tiers.documents}
      draft={{}} disabled={false} change={jest.fn()} cell={(size, tier) => listingCell(item, size, tier)} />,
  );
  const long = screen.getByLabelText("Office prints, Long, Light colour, Some colour");
  expect(StyleSheet.flatten(long.props.style).textAlign).toBe("center");
  expect(long.props.value).toBe("5");
  expect(long.props.editable).toBe(true);
  const locked = screen.getByLabelText("Office prints, A3, Light colour, Some colour");
  expect(locked.props.editable).toBe(false);
  expect(locked.props.placeholder).toBe("");
});
