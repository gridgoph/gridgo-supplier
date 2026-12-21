import { fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import { useWindowDimensions } from "react-native";

import WelcomeScreen from "@/app/(auth)/welcome";
import { useSession } from "@/store/session";

jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
  __esModule: true,
  default: jest.fn(),
}));

it.each([1, 1.35, 2])("keeps both lines of each welcome action available at %sx", async (fontScale) => {
  jest.mocked(useWindowDimensions).mockReturnValue({ width: 360, height: 800, scale: 2, fontScale });
  useSession.setState({ identity: { kind: "signed_out" }, sessionWait: null });
  await render(<WelcomeScreen />);

  const buttons = screen.getAllByRole("button");
  expect(buttons).toHaveLength(3);
  expect(buttons[0]).toHaveTextContent("Sign upMag-sign up");
  expect(buttons[1]).toHaveTextContent("Already have an accountNaa na koy account");
  expect(buttons[2]).toHaveTextContent("Join a shop's teamMoapil sa team sa tindahan");
  for (const button of buttons.slice(0, 2)) {
    expect(button.props.className).toContain("gg-btn-bilingual");
  }
  // dev-supplier-signin-20261218: each line spans its column rather than a box as wide as Android
  // measured it, which lost the last word ("Sign", "Join a shop's").
  for (const line of ["Sign up", "Already have an account", "Join a shop's team", "Moapil sa team sa tindahan"]) {
    expect(String(screen.getByText(line).props.className)).toContain("self-stretch");
  }
  // ...and Join a shop's team's column takes the button's width beside its icon (review of #447).
  expect(String(screen.getByTestId("welcome-join-team-words").props.className)).toContain("flex-1");
  let scroll = buttons[2].parent;
  while (scroll && scroll.props.contentContainerStyle == null) scroll = scroll.parent;
  expect(scroll).toBeTruthy();
  await fireEvent.press(buttons[1]);
  expect(router.push).toHaveBeenCalledWith("/(auth)/login");
});
