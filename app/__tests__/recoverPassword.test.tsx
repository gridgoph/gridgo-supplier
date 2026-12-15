import { fireEvent, render, screen } from "@testing-library/react-native";

import RecoverPasswordScreen from "@/app/(auth)/recover-password";

const mockSuccess = async () => ({ error: null });
const mockSubmitPassword = jest.fn(async () => ({
  error: { errors: [{ code: "form_password_pwned", longMessage: "Choose a password that has not leaked." }] },
}));

jest.mock("expo-router", () => ({ router: { replace: jest.fn() } }));
jest.mock("@clerk/expo", () => ({
  useAuth: () => ({ getToken: jest.fn() }),
  useSignIn: () => ({
    fetchStatus: "idle",
    signIn: {
      create: mockSuccess,
      resetPasswordEmailCode: {
        sendCode: mockSuccess,
        verifyCode: mockSuccess,
        submitPassword: mockSubmitPassword,
      },
    },
  }),
}));

it("checks the recovered password and keeps Clerk's breach warning under the field", async () => {
  await render(<RecoverPasswordScreen />);
  await fireEvent.changeText(screen.getByLabelText("Email"), "shop@example.com");
  await fireEvent.press(screen.getByRole("button", { name: /Send/ }));
  await fireEvent.changeText(screen.getByLabelText("6-digit code"), "123456");
  await fireEvent.press(screen.getByText("Verify email"));
  const rule = "At least 8 characters, 1 capital, 1 symbol";
  expect(screen.getByText(rule)).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText("New password"), "Eight-ok");
  await fireEvent.press(screen.getByText("Save new password"));
  expect(screen.getByText("The two passwords do not match.")).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText("New password"), "NoSymbol");
  await fireEvent.press(screen.getByText("Save new password"));
  expect(screen.getByText(/Add a symbol/)).toBeTruthy();
  expect(screen.queryByText("The two passwords do not match.")).toBeNull();
  expect(mockSubmitPassword).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByLabelText("New password"), "Eight-ok");
  await fireEvent.changeText(screen.getByLabelText("Confirm new password"), "Eight-ok");
  await fireEvent.press(screen.getByText("Save new password"));
  expect(screen.getByText("Choose a password that has not leaked.")).toBeTruthy();
  expect(screen.queryByText(rule)).toBeNull();
  mockSubmitPassword.mockRejectedValueOnce(new Error("Too many attempts."));
  await fireEvent.press(screen.getByText("Save new password"));
  expect(screen.getByText("Too many attempts.")).toBeTruthy();
  expect(screen.queryByText("Choose a password that has not leaked.")).toBeNull();
});
