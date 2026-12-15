import { act, fireEvent, render, screen } from "@testing-library/react-native";
import ChangePasswordScreen from "@/app/change-password";
import { PasswordCheckForm } from "@/components/PasswordCheckForm";

let mockLoaded = true;

const mockUpdate = jest.fn();
const mockSession = {
  user: { twoFactorEnabled: false },
  startVerification: jest.fn(),
  prepareFirstFactorVerification: jest.fn(),
  attemptFirstFactorVerification: jest.fn(),
  attemptSecondFactorVerification: jest.fn(),
};
jest.mock("@clerk/expo", () => ({
  useUser: () => ({ isLoaded: true, user: { passwordEnabled: true, updatePassword: mockUpdate } }),
  useSession: () => ({ isLoaded: mockLoaded, session: mockLoaded ? { ...mockSession } : undefined }),
}));
jest.mock("expo-router", () => ({ router: { back: jest.fn() } }));
jest.mock("expo-router/react-navigation", () => ({ usePreventRemove: jest.fn() }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const challenge = { errors: [{ code: "session_reverification_required" }] };

async function press(label: string) {
  await act(async () => { fireEvent.press(screen.getByText(label)); });
}

async function type(label: string, value: string) {
  await act(async () => { fireEvent.changeText(screen.getByLabelText(label), value); });
}

beforeEach(async () => {
  jest.clearAllMocks();
  mockLoaded = true;
  mockUpdate.mockRejectedValueOnce(challenge).mockResolvedValue(undefined);
  mockSession.startVerification.mockResolvedValue({
    status: "needs_first_factor",
    supportedFirstFactors: [{ strategy: "email_code", emailAddressId: "email_1", safeIdentifier: "j***@example.com" }],
  });
  await render(<ChangePasswordScreen />);
  await type("Current password", "Old-pass");
  await type("New password", "New-pass");
  await type("Confirm new password", "New-pass");
  await press("Change password");
});

it("checks an offered email code, supports retry and only resubmits once", async () => {
  expect(mockSession.prepareFirstFactorVerification).toHaveBeenCalledWith({ strategy: "email_code", emailAddressId: "email_1" });
  mockSession.attemptFirstFactorVerification.mockRejectedValueOnce({ errors: [{ code: "form_code_incorrect" }] })
    .mockResolvedValueOnce({ status: "complete" });
  await type("6-digit code", "123456");
  await press("Verify and continue");
  expect(mockUpdate).toHaveBeenCalledTimes(1);
  await press("Send another code");
  expect(mockSession.prepareFirstFactorVerification).toHaveBeenCalledTimes(2);
  await type("6-digit code", "654321");
  await press("Verify and continue");
  expect(mockSession.attemptFirstFactorVerification).toHaveBeenLastCalledWith({ strategy: "email_code", code: "654321" });
  expect(mockUpdate).toHaveBeenCalledTimes(2);
  expect(mockUpdate.mock.calls[1]).toEqual(mockUpdate.mock.calls[0]);
  expect(screen.getByText("Password changed")).toBeTruthy();
});

it("leaves entries in memory and says the password did not change on cancel", async () => {
  await press("Cancel");
  expect(screen.getByText("Your password didn’t change.")).toBeTruthy();
  expect(screen.getByLabelText("New password").props.value).toBe("New-pass");
  expect(mockUpdate).toHaveBeenCalledTimes(1);
});

it("stops if Clerk requests another check after completion", async () => {
  mockSession.attemptFirstFactorVerification.mockResolvedValueOnce({ status: "complete" });
  mockUpdate.mockRejectedValueOnce(challenge);
  await type("6-digit code", "123456");
  await press("Verify and continue");
  expect(mockUpdate).toHaveBeenCalledTimes(2);
  expect(mockSession.startVerification).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/Your password didn’t change/)).toBeTruthy();
});

it("waits for a second factor before retrying the change", async () => {
  mockSession.attemptFirstFactorVerification.mockResolvedValueOnce({
    status: "needs_second_factor", supportedSecondFactors: [{ strategy: "totp" }],
  });
  mockSession.attemptSecondFactorVerification.mockResolvedValueOnce({ status: "complete" });
  await type("6-digit code", "123456");
  await press("Verify and continue");
  expect(mockUpdate).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/authenticator app/)).toBeTruthy();
  await type("6-digit code", "987654");
  await press("Verify and continue");
  expect(mockSession.attemptSecondFactorVerification).toHaveBeenCalledWith({ strategy: "totp", code: "987654" });
  expect(screen.getByText("Password changed")).toBeTruthy();
});

it("waits for Clerk and completes just once across session and callback refreshes", async () => {
  await screen.unmount();
  mockSession.startVerification.mockReset().mockResolvedValue({ status: "complete" });
  mockLoaded = false;
  const verified = jest.fn();
  const stopped = jest.fn();
  const form = () => <PasswordCheckForm currentPassword="Old-pass" onVerified={() => verified()} onStop={() => stopped()} />;
  const view = await render(form());
  expect(stopped).not.toHaveBeenCalled();
  expect(mockSession.startVerification).not.toHaveBeenCalled();
  mockLoaded = true;
  await view.rerender(form());
  await view.rerender(form());
  expect(mockSession.startVerification).toHaveBeenCalledTimes(1);
  expect(verified).toHaveBeenCalledTimes(1);
  expect(stopped).not.toHaveBeenCalled();
});
