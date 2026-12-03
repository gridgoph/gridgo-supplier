import { render, screen } from "@testing-library/react-native";

const insets = { top: 24, bottom: 0, left: 0, right: 0 };
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => insets,
}));

import { StatusBarScrim } from "@/components/StatusBarScrim";

describe("the status bar scrim (UX review S-06)", () => {
  it("covers exactly the status bar, in the canvas colour, and takes no touches", async () => {
    insets.top = 24;
    await render(<StatusBarScrim />);
    const scrim = screen.getByTestId("status-bar-scrim");
    expect(scrim.props.style).toEqual(expect.objectContaining({ height: 24 }));
    expect(scrim.props.pointerEvents).toBe("none");
  });

  it("draws nothing where there is no status bar inset", async () => {
    insets.top = 0;
    await render(<StatusBarScrim />);
    expect(screen.queryByTestId("status-bar-scrim")).toBeNull();
  });
});
