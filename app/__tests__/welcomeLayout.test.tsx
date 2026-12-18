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
  let scroll = buttons[2].parent;
  while (scroll && scroll.props.contentContainerStyle == null) scroll = scroll.parent;
  expect(scroll).toBeTruthy();
  await fireEvent.press(buttons[1]);
  expect(router.push).toHaveBeenCalledWith("/(auth)/login");
});
