import { fireEvent, render, screen } from "@testing-library/react-native";

const mockCreate = jest.fn(async () => ({ error: null }));

jest.mock("expo-router", () => ({
  router: { replace: jest.fn() },
  useLocalSearchParams: () => ({ __clerk_ticket: "ticket_123" }),
}));

jest.mock("@clerk/expo", () => ({
  useSignUp: () => ({
    signUp: { create: mockCreate, finalize: jest.fn(async () => ({ error: null })) },
    fetchStatus: "idle",
  }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import AcceptInvitationScreen from "@/app/(auth)/accept-invitation";

/** Same rule, same words as apply's first step (gridgo-supplier#215). */
describe("accept invitation password", () => {
  it("shows Clerk's actual refusal instead of a failed invitation", async () => {
    mockCreate.mockRejectedValueOnce({ errors: [{
      code: "form_password_length_too_short", longMessage: "Use a longer password for this account.",
    }] });
    await render(<AcceptInvitationScreen />);
    await fireEvent.changeText(screen.getByLabelText("Your name"), "Test Owner");
    await fireEvent.changeText(screen.getByLabelText("Choose a password"), "Eight-ok");
    await fireEvent.changeText(screen.getByLabelText("Confirm password"), "Eight-ok");
    await fireEvent.press(screen.getByRole("button", { name: "Accept invitation" }));
    expect(screen.getByText("Use a longer password for this account.")).toBeTruthy();
    expect(screen.queryByText("At least 8 characters, 1 capital, 1 symbol")).toBeNull();
    mockCreate.mockRejectedValueOnce(new Error("Invitation expired."));
    await fireEvent.press(screen.getByRole("button", { name: "Accept invitation" }));
    expect(screen.getByText("Invitation expired.")).toBeTruthy();
    expect(screen.queryByText("Use a longer password for this account.")).toBeNull();
    mockCreate.mockClear();
  });

  it("states the new password rule and does not send a shorter password", async () => {
    const view = await render(<AcceptInvitationScreen />);

    expect(screen.getByText("At least 8 characters, 1 capital, 1 symbol")).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText("Your name"), "Ben Santos");
    await fireEvent.changeText(screen.getByLabelText("Choose a password"), "Eight-ok");
    await fireEvent.changeText(screen.getByLabelText("Confirm password"), "Different!");
    await fireEvent.press(screen.getByRole("button", { name: "Accept invitation" }));
    expect(screen.getByText("The two passwords do not match.")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Choose a password"), "Short!");
    await fireEvent.changeText(screen.getByLabelText("Confirm password"), "Short!");
    await fireEvent.press(screen.getByRole("button", { name: "Accept invitation" }));

    expect(await screen.findByText("Use at least 8 characters.")).toBeTruthy();
    expect(screen.queryByText("The two passwords do not match.")).toBeNull();
    expect(mockCreate).not.toHaveBeenCalled();
    await view.unmount();
  });
});
