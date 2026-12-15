import { act, fireEvent, render, screen } from "@testing-library/react-native";

const mockSignUp = {
  status: "missing_requirements",
  unverifiedFields: ["phone_number"],
  missingFields: [] as string[],
  existingSession: null,
  create: jest.fn(async () => ({ error: null })),
  password: jest.fn(async () => ({ error: null })),
  finalize: jest.fn(async () => ({ error: null })),
  verifications: {
    sendPhoneCode: jest.fn(async () => ({ error: null })),
    verifyPhoneCode: jest.fn(async () => {
      mockSignUp.status = "complete";
      return { error: null };
    }),
    sendEmailCode: jest.fn(async () => ({ error: null })),
    verifyEmailCode: jest.fn(async () => ({ error: null })),
  },
};
jest.mock("@clerk/expo", () => ({
  useSignUp: () => ({ signUp: mockSignUp }),
  useClerk: () => ({ setActive: jest.fn() }),
}));
jest.mock("expo-router", () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn() },
}));

import { router } from "expo-router";
import JoinAccountScreen from "@/app/(auth)/join-account";
import { useTeamJoin } from "@/store/teamJoin";

const TOKEN = "tokenTOKENtoken_tokenTOKENtoken_tokenTOKEN1";

beforeEach(() => {
  jest.clearAllMocks();
  mockSignUp.status = "missing_requirements";
  useTeamJoin.getState().clear();
});

describe("a new person joining by link or QR", () => {
  it("makes a login with their name and mobile, verified by a texted 6-digit code", async () => {
    useTeamJoin.getState().holdToken(TOKEN);
    await render(<JoinAccountScreen />);
    expect(screen.queryByLabelText("Email")).toBeNull();
    await act(async () => {
      fireEvent.changeText(screen.getByLabelText("Your name"), "Lito Cruz");
      fireEvent.changeText(screen.getByLabelText("Your mobile"), "0915 123 7781");
    });
    await act(async () => {
      fireEvent.press(screen.getByText("Send my code"));
    });
    expect(mockSignUp.create).toHaveBeenCalledWith({ phoneNumber: "+639151237781", firstName: "Lito", lastName: "Cruz" });
    expect(mockSignUp.verifications.sendPhoneCode).toHaveBeenCalled();
    expect(screen.getByText("Check your texts")).toBeTruthy();

    await act(async () => {
      fireEvent.changeText(screen.getByLabelText("6-digit code"), "482113");
    });
    await act(async () => {
      fireEvent.press(screen.getByText("Verify my number"));
    });
    expect(mockSignUp.verifications.verifyPhoneCode).toHaveBeenCalledWith({ code: "482113" });
    expect(mockSignUp.finalize).toHaveBeenCalled();
    // The join screen claims next, naming the new person with what they typed.
    expect(useTeamJoin.getState().name).toBe("Lito Cruz");
    expect(useTeamJoin.getState().token).toBe(TOKEN);
    expect(router.dismissTo).toHaveBeenCalledWith("/join-team");
  });

  it("refuses a number it cannot read before asking Clerk for anything", async () => {
    useTeamJoin.getState().holdToken(TOKEN);
    await render(<JoinAccountScreen />);
    await act(async () => {
      fireEvent.changeText(screen.getByLabelText("Your name"), "Lito");
      fireEvent.changeText(screen.getByLabelText("Your mobile"), "12");
    });
    await act(async () => {
      fireEvent.press(screen.getByText("Send my code"));
    });
    expect(mockSignUp.create).not.toHaveBeenCalled();
    expect(screen.getByText(/Check the number/)).toBeTruthy();
  });

  it("checks the same rule for staff, shows Clerk's refusal inline and redirects existing accounts", async () => {
    mockSignUp.password.mockRejectedValueOnce({
      errors: [{ code: "form_password_pwned", longMessage: "Password found in a breach." }],
    }).mockRejectedValueOnce(new Error("Too many attempts."))
      .mockRejectedValueOnce({ errors: [{ code: "form_password_pwned" }, { code: "form_identifier_exists" }] });
    await render(<JoinAccountScreen />);
    const rule = "At least 8 characters, 1 capital, 1 symbol";
    expect(screen.getByText(rule)).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Your name"), "Team Member");
    await fireEvent.changeText(screen.getByLabelText("Email"), "staff@example.com");
    await fireEvent.changeText(screen.getByLabelText("Password"), "NoSymbol");
    await fireEvent.press(screen.getByText("Make my login"));
    expect(mockSignUp.password).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText("Password"), "Eight-ok");
    await fireEvent.press(screen.getByText("Make my login"));
    expect(screen.getByText("Password found in a breach.")).toBeTruthy();
    expect(screen.queryByText(rule)).toBeNull();
    await fireEvent.press(screen.getByText("Make my login"));
    expect(screen.getByText("Too many attempts.")).toBeTruthy();
    expect(screen.queryByText("Password found in a breach.")).toBeNull();
    await fireEvent.changeText(screen.getByLabelText("Password"), "Another!");
    await fireEvent.press(screen.getByText("Make my login"));
    expect(useTeamJoin.getState().joining).toBe(true);
    expect(router.replace).toHaveBeenCalledWith("/(auth)/login");
  });

  it("keeps the email login for an email invite", async () => {
    await render(<JoinAccountScreen />);
    expect(screen.getByLabelText("Email")).toBeTruthy();
    expect(screen.queryByLabelText("Your mobile")).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByText("Join with my mobile instead"));
    });
    expect(screen.getByLabelText("Your mobile")).toBeTruthy();
  });

  it("says plainly when mobile logins are closed and offers the email invite instead", async () => {
    mockSignUp.create.mockResolvedValueOnce({
      error: { errors: [{ code: "form_param_unknown", meta: { paramName: "phone_number" }, message: "phone_number is not a valid parameter for this request." }] },
    } as never);
    useTeamJoin.getState().holdToken(TOKEN);
    await render(<JoinAccountScreen />);
    await act(async () => {
      fireEvent.changeText(screen.getByLabelText("Your name"), "Lito Cruz");
      fireEvent.changeText(screen.getByLabelText("Your mobile"), "0915 123 7781");
    });
    await act(async () => {
      fireEvent.press(screen.getByText("Send my code"));
    });
    expect(screen.getByText("Mobile login not open yet")).toBeTruthy();
    expect(screen.getByText(/Ask the owner to invite your email from Team/)).toBeTruthy();
    expect(screen.getByText(/add you with a PIN/)).toBeTruthy();
    expect(screen.queryByText(/not a valid parameter/)).toBeNull();
    expect(screen.queryByText("Send my code")).toBeNull();

    await act(async () => {
      fireEvent.press(screen.getByText("Make my login with my email"));
    });
    expect(screen.getByLabelText("Email")).toBeTruthy();
    // The link cannot be claimed by a new email login; the email invite is found instead.
    expect(useTeamJoin.getState().token).toBeNull();
    expect(useTeamJoin.getState().joining).toBe(true);
    expect(mockSignUp.password).not.toHaveBeenCalled();
  });
});
