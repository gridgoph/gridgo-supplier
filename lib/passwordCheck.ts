import type { useSession } from "@clerk/expo";

type Session = NonNullable<ReturnType<typeof useSession>["session"]>;
type Step = Awaited<ReturnType<Session["startVerification"]>>;

export type PasswordCheck =
  | { kind: "complete" }
  | { kind: "unsupported" }
  | { kind: "password" }
  | { kind: "email_code"; destination: string; id: string }
  | { kind: "phone_code"; destination: string; id: string; second: boolean }
  | { kind: "totp" | "backup_code" };

/** Only offer a factor returned by this session, using Clerk's masked destination. */
export async function prepareCheck(session: Session, step: Step): Promise<PasswordCheck> {
  if (step.status === "complete") return { kind: "complete" };
  if (step.status === "needs_first_factor") {
    const factors = step.supportedFirstFactors ?? [];
    const email = factors.find((f) => f.strategy === "email_code");
    if (email) {
      const check = { kind: "email_code", destination: email.safeIdentifier, id: email.emailAddressId } as const;
      await sendCheckCode(session, check);
      return check;
    }
    if (factors.some((f) => f.strategy === "password")) return { kind: "password" };
  }
  const second = step.status === "needs_second_factor";
  const factors = second ? step.supportedSecondFactors : step.supportedFirstFactors;
  if (second && factors?.some((f) => f.strategy === "totp")) return { kind: "totp" };
  const phone = factors?.find((f) => f.strategy === "phone_code");
  if (phone) {
    const check = { kind: "phone_code", destination: phone.safeIdentifier, id: phone.phoneNumberId, second } as const;
    await sendCheckCode(session, check);
    return check;
  }
  if (second && factors?.some((f) => f.strategy === "backup_code")) return { kind: "backup_code" };
  return { kind: "unsupported" };
}

export async function sendCheckCode(session: Session, check: PasswordCheck) {
  if (check.kind === "email_code") {
    await session.prepareFirstFactorVerification({ strategy: check.kind, emailAddressId: check.id });
  } else if (check.kind === "phone_code") {
    const factor = { strategy: check.kind, phoneNumberId: check.id };
    if (check.second) await session.prepareSecondFactorVerification(factor);
    else await session.prepareFirstFactorVerification(factor);
  }
}

export async function attemptCheck(session: Session, check: PasswordCheck, input: string): Promise<PasswordCheck> {
  const strategy = check.kind;
  if (strategy === "complete" || strategy === "unsupported") return check;
  const step = strategy === "password"
    ? await session.attemptFirstFactorVerification({ strategy, password: input })
    : strategy === "email_code" || (strategy === "phone_code" && !check.second)
      ? await session.attemptFirstFactorVerification({ strategy, code: input })
      : await session.attemptSecondFactorVerification({ strategy, code: input });
  return prepareCheck(session, step);
}
