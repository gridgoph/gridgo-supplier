import { useAuth } from "@clerk/expo";
import { router } from "expo-router";
import { ChevronDown } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";

import { BusyOverlay } from "@/components/BusyOverlay";
import { ErrorNotice } from "@/components/ErrorNotice";
import { Pressable } from "@/components/Pressable";
import { PrimaryButton } from "@/components/PrimaryButton";
import { LineStep } from "@/components/onboarding/LineStep";
import { TickRow } from "@/components/onboarding/TickRow";
import { useGuidedStepDraft } from "@/hooks/useApplyEntry";
import { useThemeColors } from "@/hooks/useTheme";
import * as api from "@/lib/api";
import { awaitClerkSessionToken, clerkTokenProvider } from "@/lib/clerk";
import {
  APPLY_CONSENT_REFUSED,
  applyAgreementLabel,
  applyDocuments,
  EMPTY_APPLY_CONSENT,
  enrollmentConsentBody,
  legalDocumentHref,
} from "@/lib/legal";
import { legalContext } from "@/lib/legalContext";
import { WEEKDAYS } from "@/lib/shopHours";
import {
  fieldClockLabel,
  hoursDraftFrom,
  hoursProblem,
  lineStepLabel,
  scheduleValue,
  toggleDay,
  type HoursDraft,
} from "@/lib/shopOnboarding";
import { enrollmentIdempotencyKey } from "@/lib/signup";
import { useGuidedSignup } from "@/store/guidedSignup";
import { useLegalLibrary } from "@/store/legalLibrary";
import { useSession } from "@/store/session";
import { askPick } from "@/store/sheets";
import { useSignupDraft } from "@/store/signupDraft";

/** Half-hour steps a shop can open or close on, 5 AM to midnight. */
const TIMES = Array.from({ length: 39 }, (_, index) => 5 * 60 + index * 30).filter((minute) => minute <= 24 * 60);

/**
 * Step 6 of the line: the shop's hours, and the moment the shop opens
 * (report 2EBCAAF0, gridgo-api `docs/SHOP_ONBOARDING_API.md`).
 *
 * The hours are saved on the draft, then the shop is enrolled with the
 * draft's version: the payout QR on the next step is a file the shop owns,
 * so the shop has to exist first. GRIDGO's terms are agreed to here, once,
 * because enrolling records the agreement.
 */
export default function SignupHoursStep() {
  useGuidedStepDraft();
  const colors = useThemeColors();
  const { getToken } = useAuth();
  const signup = useGuidedSignup((s) => s.signup);
  const save = useGuidedSignup((s) => s.save);
  const draftStore = useSignupDraft((s) => s.draft);
  const patch = useSignupDraft((s) => s.patch);
  const clearDraft = useSignupDraft((s) => s.clear);
  const { enrollSupplier, error: sessionError, clearError } = useSession();
  const [hours, setHours] = useState<HoursDraft>(() => hoursDraftFrom(signup?.steps.hours?.schedule));
  const [agreed, setAgreed] = useState(false);
  const [showProblems, setShowProblems] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const libraryStatus = useLegalLibrary((s) => s.status);
  const documents = applyDocuments(useLegalLibrary((s) => s.documents));
  const legacyLegal = libraryStatus === "unsupported";

  useEffect(() => {
    void useLegalLibrary.getState().load({ force: true });
  }, []);

  const problem = hoursProblem(hours);
  const consentProblem = legacyLegal
    ? null
    : !documents
      ? "GRIDGO's agreement has not loaded yet. Try again in a moment."
      : agreed
        ? null
        : "Tick the agreement to open your shop.";

  async function pickTime(which: "opensMinute" | "closesMinute") {
    const picked = await askPick({
      title: which === "opensMinute" ? "Opens" : "Closes",
      options: TIMES.map((minute) => ({ value: String(minute), label: fieldClockLabel(minute) })),
      selected: String(hours[which]),
    });
    if (picked != null) setHours((current) => ({ ...current, [which]: Number(picked) }));
  }

  async function next() {
    clearError();
    setError(null);
    if (problem || consentProblem) {
      setShowProblems(true);
      if (!legacyLegal && !documents) void useLegalLibrary.getState().load({ force: true });
      return;
    }
    setBusy(true);
    try {
      const saved = await save("hours", { schedule: scheduleValue(hours) });
      if (saved.status === "enrolled") {
        router.replace("/setup");
        return;
      }
      if (saved.status !== "ok") {
        setError(saved.status === "failed" ? saved.message : "Try again in a moment.");
        return;
      }
      api.setTokenProvider(clerkTokenProvider(getToken));
      if (!(await awaitClerkSessionToken(getToken))) {
        setError("GRIDGO could not confirm your sign-in. Wait a moment and try again.");
        return;
      }
      const key = enrollmentIdempotencyKey(draftStore.enrollKey);
      if (key !== draftStore.enrollKey) patch({ enrollKey: key });
      const body: api.GuidedSupplierEnrollment = { signupVersion: saved.signup.version, jobsHandledBy: "just_me" };
      if (!legacyLegal && documents) {
        body.legalConsentVersion = api.LEGAL_CONSENT_VERSION;
        body.legalConsent = enrollmentConsentBody(
          documents.map((doc) => doc.id),
          { agreed: true, marketing: EMPTY_APPLY_CONSENT.marketing },
          await legalContext(),
        );
      }
      const created = await enrollSupplier(body, key);
      if (!created) {
        if (useSession.getState().error === APPLY_CONSENT_REFUSED) {
          setAgreed(false);
          patch({ enrollKey: "" });
          void useLegalLibrary.getState().load({ force: true });
        }
        return;
      }
      clearDraft();
      router.replace("/setup");
    } finally {
      setBusy(false);
    }
  }

  const shownError = error ?? sessionError;

  return (
    <LineStep
      label={lineStepLabel(6)}
      filled={6}
      title="Your hours"
      lede="Students only see you as open during these hours."
      contentClassName="gap-4 pb-4 pt-5"
      overlay={<BusyOverlay visible={busy} label="Opening your shop. Do not close the app." />}
      footer={
        <>
          {showProblems && (problem || consentProblem) ? <ErrorNotice message={(problem ?? consentProblem) as string} /> : null}
          {shownError ? <ErrorNotice message={shownError} /> : null}
          <PrimaryButton label="Continue" hint="Padayon" disabled={busy} onPress={() => void next()} testID="hours-continue" />
        </>
      }
    >
      <View className="gap-2">
        <Text className="text-body font-medium text-text-primary">Open on</Text>
        <View className="flex-row gap-1.5">
          {WEEKDAYS.map((day) => {
            const on = hours.days.includes(day.weekday);
            return (
              <Pressable
                key={day.weekday}
                onPress={() => setHours((current) => toggleDay(current, day.weekday))}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={day.long}
                testID={`day-${day.short}`}
                className={
                  on
                    ? "h-12 flex-1 items-center justify-center rounded-field bg-accent"
                    : "h-12 flex-1 items-center justify-center rounded-field border border-outline bg-surface"
                }
              >
                <Text className={on ? "text-body font-bold text-accent-on" : "text-body text-text-secondary"}>{day.short}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View className="flex-row gap-3">
        {(["opensMinute", "closesMinute"] as const).map((which) => (
          <View key={which} className="flex-1 gap-2">
            <Text className="text-body font-medium text-text-primary">{which === "opensMinute" ? "Opens" : "Closes"}</Text>
            <Pressable
              onPress={() => void pickTime(which)}
              accessibilityRole="button"
              accessibilityLabel={which === "opensMinute" ? "Opens" : "Closes"}
              accessibilityValue={{ text: fieldClockLabel(hours[which]) }}
              testID={`time-${which}`}
              className="gg-field flex-row items-center justify-between px-4"
            >
              <Text className="text-body-lg text-text-primary">{fieldClockLabel(hours[which])}</Text>
              <ChevronDown size={18} color={colors.textMuted} aria-hidden />
            </Pressable>
          </View>
        ))}
      </View>

      <View className="rounded-card bg-surface-variant px-4 py-3">
        <Text className="text-body text-text-secondary">
          Busy or closing early? Tap <Text className="font-bold text-text-primary">Pause</Text> on Home any time. You can
          change hours later.
        </Text>
      </View>

      {legacyLegal ? null : (
        <View className="gap-1" testID="hours-terms">
          <TickRow checked={agreed} onChange={setAgreed} label={applyAgreementLabel(documents)} testID="terms-tick" />
          {documents ? (
            <View className="flex-row flex-wrap gap-x-3 pl-10">
              {documents.map((doc) => (
                <Pressable
                  key={doc.id}
                  onPress={() => router.push(legalDocumentHref(doc))}
                  accessibilityRole="link"
                  className="justify-center py-1"
                >
                  <Text className="text-caption text-text-secondary underline">{doc.title}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
      )}
    </LineStep>
  );
}
