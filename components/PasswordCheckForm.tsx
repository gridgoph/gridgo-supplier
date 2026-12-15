import { useSession } from "@clerk/expo";
import { usePreventRemove } from "expo-router/react-navigation";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";

import { DigitBoxes } from "@/components/DigitBoxes";
import { ErrorNotice } from "@/components/ErrorNotice";
import { FormScrollView } from "@/components/FormScrollView";
import { JobTicketCode } from "@/components/JobTicketCode";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { TextField } from "@/components/controls/TextField";
import { clerkErrorCode } from "@/lib/clerk";
import { attemptCheck, prepareCheck, sendCheckCode, type PasswordCheck } from "@/lib/passwordCheck";

const STOPPED = "Your password didn’t change.";
const FAILED = `${STOPPED} Sign in again and try once more.`;

type Props = {
  currentPassword: string;
  onVerified: () => void;
  onStop: (message: string) => void;
};

export function PasswordCheckForm({ currentPassword, onVerified, onStop }: Props) {
  const { session } = useSession();
  const [check, setCheck] = useState<PasswordCheck | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const stopped = useRef(false);
  const start = useRef<Promise<PasswordCheck> | null>(null);

  function stop(message: string) {
    stopped.current = true;
    onStop(message);
  }

  usePreventRemove(true, () => stop(STOPPED));

  useEffect(() => {
    if (!session) {
      onStop(FAILED);
      return;
    }
    stopped.current = false;
    // One challenge even if Clerk refreshes the user while preparing a code.
    start.current ??= session.startVerification({
      level: session.user.twoFactorEnabled ? "multi_factor" : "first_factor",
    }).then((step) => prepareCheck(session, step));
    void start.current.then(
      (next) => {
        if (stopped.current || pending.current) return;
        if (next.kind === "complete") onVerified();
        else if (next.kind === "unsupported") onStop(FAILED);
        else setCheck((current) => current ?? next);
      },
      () => { if (!stopped.current) onStop(FAILED); },
    );
    return () => { stopped.current = true; };
  }, [session, onStop, onVerified]);

  async function submit(resend = false) {
    if (!session || !check || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      if (resend) {
        await sendCheckCode(session, check);
        setCode("");
        return;
      }
      const next = await attemptCheck(session, check, check.kind === "password" ? currentPassword : code.trim());
      if (stopped.current) return;
      if (next.kind === "complete") {
        onVerified();
        return;
      }
      if (next.kind === "unsupported") {
        onStop(FAILED);
        return;
      }
      setCheck(next);
      setCode("");
    } catch (e) {
      if (stopped.current) return;
      if (check.kind === "password") onStop(`${STOPPED} Check your current password and try again.`);
      else if (resend) setError("Couldn’t send a code. Try again.");
      else if (clerkErrorCode(e) === "verification_expired") setError("That code expired. Use a new one.");
      else setError("Couldn’t verify that code. Check it and try again.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <View className="gg-screen">
      <FormScrollView contentClassName="gg-page gap-4 pb-16 pt-4">
        {check?.kind === "email_code" || check?.kind === "phone_code" ? (
          <JobTicketCode
            title={check.kind === "email_code" ? "Check your email" : "Check your phone"}
            email={check.destination}
            value={code}
            onChange={setCode}
            onVerify={() => void submit()}
            onResend={() => void submit(true)}
            verifyLabel="Verify and continue"
            error={error}
            busy={busy}
          />
        ) : check ? (
          <View className="gap-4">
            <Text className="text-h2 text-text-primary">Confirm it’s you</Text>
            {check.kind === "password" ? (
              <Text className="text-body text-text-secondary">Use the current password you just entered.</Text>
            ) : check.kind === "totp" ? (
              <>
                <Text className="text-body text-text-secondary">Enter the code from your authenticator app.</Text>
                <DigitBoxes value={code} onChange={setCode} editable={!busy} />
              </>
            ) : (
              <TextField value={code} onChange={setCode} placeholder="Backup code" accessibilityLabel="Backup code" editable={!busy} />
            )}
            {error ? <ErrorNotice message={error} /> : null}
            <PrimaryButton
              label={busy ? "Checking…" : "Verify and continue"}
              disabled={busy || (check.kind === "totp" ? code.length !== 6 : check.kind !== "password" && !code.trim())}
              onPress={() => void submit()}
            />
          </View>
        ) : <Text className="text-body text-text-primary">Starting your check…</Text>}
        <SecondaryButton label="Cancel" disabled={busy} onPress={() => stop(STOPPED)} />
      </FormScrollView>
    </View>
  );
}
