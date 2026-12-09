import { router, useFocusEffect } from "expo-router";
import { QrCode } from "lucide-react-native";
import { useCallback, useState } from "react";
import { Platform, Text, View } from "react-native";

import { BusyOverlay } from "@/components/BusyOverlay";
import { ErrorNotice } from "@/components/ErrorNotice";
import { PayoutQrPlate } from "@/components/PayoutQrPlate";
import { Pressable } from "@/components/Pressable";
import { PrimaryButton } from "@/components/PrimaryButton";
import { FieldShell } from "@/components/controls/FieldShell";
import { TextField } from "@/components/controls/TextField";
import { LineStep } from "@/components/onboarding/LineStep";
import { TickRow } from "@/components/onboarding/TickRow";
import { useThemeColors } from "@/hooks/useTheme";
import type { PayoutAccount, PayoutAccountPatch } from "@/lib/api";
import { finishShopSignup } from "@/lib/guidedSignup";
import {
  chooseQrPicture,
  loadPayoutAccount,
  PAYOUT_STALE,
  savePayoutAccount,
  sendQrPicture,
  takeQrPhoto,
} from "@/lib/payoutAccount";
import { hasOwnPrices, lineStepLabel, maskedName, maskedNumber, QR_HOLDERS } from "@/lib/shopOnboarding";
import { useGuidedSignup } from "@/store/guidedSignup";
import { uploadProgressLine } from "@/lib/files";
import { isShopOwner, useSession } from "@/store/session";

type Holder = (typeof QR_HOLDERS)[number]["value"];

/**
 * Step 7 of the line: where GRIDGO pays the shop, and the finish (report
 * 2EBCAAF0, gridgo-api `docs/SHOP_ONBOARDING_API.md`).
 *
 * The QR is required. The picture goes to GRIDGO when picked; the account,
 * whose QR it is and GRIDGO's own payout consent are saved on Finish setup,
 * then the finish itself. There is no name-match rule: the QR may be the
 * owner's, family's or the business's. GRIDGO answers whether the shop is
 * live; the next screen says what GRIDGO said.
 *
 * GRIDGO does not read a QR's name off the picture, so the name on it is
 * typed once here — it is what Operations checks when the wallet shows a
 * name back.
 */
export default function SetupPayoutStep() {
  const colors = useThemeColors();
  const user = useSession((s) => s.user);
  const owner = isShopOwner(user);
  const terms = useGuidedSignup((s) => s.terms);
  const [account, setAccount] = useState<PayoutAccount | null>(null);
  const [qr, setQr] = useState<{ fileId: string | null; localUri: string | null }>({ fileId: null, localUri: null });
  const [name, setName] = useState("");
  const [holder, setHolder] = useState<Holder>("mine");
  const [consented, setConsented] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendProgress, setSendProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [showProblems, setShowProblems] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let live = true;
      void (async () => {
        const read = await useGuidedSignup.getState().loadShop();
        if (!live) return;
        if (read?.nextStep === "complete") {
          router.replace({ pathname: "/setup-ready", params: { live: read.steps.finish?.autoApproved ? "1" : "0" } });
          return;
        }
        const outcome = await loadPayoutAccount();
        if (!live || outcome.status !== "ok" || !outcome.value) return;
        setAccount(outcome.value);
        setQr({ fileId: outcome.value.qr?.fileId ?? null, localUri: null });
        setName((current) => current || outcome.value?.accountName || "");
        const saved = outcome.value.holder;
        if (saved === "mine" || saved === "family" || saved === "business") setHolder(saved);
      })();
      return () => {
        live = false;
      };
    }, []),
  );

  const wording = terms?.payoutConsentWording ?? "";
  const problems = {
    qr: qr.fileId ? null : "Add your payout QR.",
    name: name.trim() ? null : "Enter the name on this QR.",
    consent: consented ? null : "Tick the box to let GRIDGO send your earnings to this QR.",
  };
  const firstProblem = Object.values(problems).find(Boolean) ?? null;

  async function pick(source: "camera" | "library") {
    setError(null);
    const picked = source === "camera" ? await takeQrPhoto() : await chooseQrPicture();
    if (!picked.ok) {
      if (!picked.cancelled) setError(picked.message);
      return;
    }
    setQr({ fileId: null, localUri: picked.document.uri });
    setSending(true);
    setSendProgress(null);
    const sent = await sendQrPicture(picked.document, setSendProgress);
    setSending(false);
    if (sent.status === "ok") setQr({ fileId: sent.fileId, localUri: picked.document.uri });
    else {
      setQr({ fileId: null, localUri: null });
      setError(sent.status === "failed" ? sent.message : "GRIDGO cannot store a payout QR yet. Try again later.");
    }
  }

  async function finish() {
    setError(null);
    if (firstProblem || !wording) {
      setShowProblems(true);
      if (!wording) setError("GRIDGO has not loaded its payout consent yet. Try again in a moment.");
      return;
    }
    setBusy(true);
    try {
      const patch: PayoutAccountPatch = {
        ...(account ? {} : { provider: "other" as const }),
        accountName: name.trim(),
        holder,
        consent: { accepted: true, wording },
        ...(qr.fileId !== account?.qr?.fileId ? { qrFileId: qr.fileId } : {}),
      };
      const saved = await savePayoutAccount(account?.version ?? null, patch);
      if (saved.status !== "ok") {
        setError(saved.status === "failed" ? saved.message : saved.status === "stale" ? PAYOUT_STALE : "Try again later.");
        return;
      }
      setAccount(saved.value);
      const read = await useGuidedSignup.getState().loadShop();
      // An older sign-up has no finish of its own: its QR is saved, and Home carries on.
      if (!read || !hasOwnPrices(read)) {
        router.replace("/(tabs)/home");
        return;
      }
      const finished = await finishShopSignup(read.version);
      if (finished.status === "ok") {
        router.replace({ pathname: "/setup-ready", params: { live: finished.live ? "1" : "0" } });
        return;
      }
      if (finished.status === "incomplete") {
        setError(
          read.nextStep === "hours"
            ? "GRIDGO still needs your opening hours. Set them, then finish."
            : "GRIDGO still needs something from an earlier step. Check your shop details, then finish.",
        );
        return;
      }
      setError(finished.status === "failed" ? finished.message : "Your setup changed somewhere else. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (user && !owner) {
    return (
      <LineStep
        label={lineStepLabel(7)}
        filled={7}
        title="How you get paid"
        lede="Only the shop's owner adds the payout QR. Ask them to open GRIDGO and finish this step."
        footer={<PrimaryButton label="Go to Home" hint="Adto sa Home" onPress={() => router.replace("/(tabs)/home")} />}
      />
    );
  }

  const number = maskedNumber(account?.accountNumber);
  const masked = [maskedName(name), number].filter(Boolean).join(" · ");

  return (
    <LineStep
      label={lineStepLabel(7)}
      filled={7}
      title="How you get paid"
      lede="GRIDGO sends your earnings to this QR."
      contentClassName="gap-4 pb-4 pt-5"
      overlay={<BusyOverlay visible={busy} label="Finishing your setup…" />}
      footer={
        <>
          {showProblems && firstProblem ? <ErrorNotice message={firstProblem} /> : null}
          {error ? <ErrorNotice message={error} /> : null}
          <PrimaryButton
            label="Finish setup"
            hint="Tapuson"
            disabled={busy || sending}
            onPress={() => void finish()}
            testID="finish-setup"
          />
        </>
      }
    >
      <View className="flex-row items-center gap-4 rounded-card bg-surface-variant p-3" testID="payout-qr-card">
        <View className="w-24">
          {qr.fileId || qr.localUri ? (
            <PayoutQrPlate fileId={qr.fileId} localUri={qr.localUri} sending={sending} sendingLine={uploadProgressLine(0, 1, sendProgress, "QR")} />
          ) : (
            <View className="aspect-square items-center justify-center rounded-card border border-dashed border-outline bg-surface">
              <QrCode size={36} color={colors.textMuted} strokeWidth={1.5} aria-hidden />
            </View>
          )}
        </View>
        <View className="min-w-0 flex-1 gap-1">
          <Text className="text-body-lg font-bold text-text-primary">
            {qr.fileId ? "QR added" : sending ? uploadProgressLine(0, 1, sendProgress, "QR") : "Add your payout QR"}
          </Text>
          {qr.fileId && masked ? <Text className="text-body text-text-secondary">{masked}</Text> : null}
          {!qr.fileId && !sending ? (
            <Text className="text-body text-text-secondary">Any e-wallet or bank QR works.</Text>
          ) : null}
          <View className="flex-row flex-wrap gap-x-4">
            {Platform.OS === "web" ? null : (
              <Pressable onPress={() => void pick("camera")} accessibilityRole="button" className="justify-center py-1">
                <Text className="text-body font-medium text-text-primary underline">
                  {qr.fileId ? "Retake" : "Take a photo"}
                </Text>
              </Pressable>
            )}
            <Pressable
              onPress={() => void pick("library")}
              accessibilityRole="button"
              className="justify-center py-1"
              testID="payout-qr-pick"
            >
              <Text className="text-body font-medium text-text-primary underline">
                {qr.fileId ? "Change" : "Choose a picture"}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>

      <FieldShell label="Name on this QR">
        <TextField
          value={name}
          onChange={setName}
          kind="name"
          placeholder="The name the QR shows when paid"
          accessibilityLabel="Name on this QR"
        />
      </FieldShell>

      <View className="gap-2">
        <Text className="text-body font-medium text-text-primary">Whose QR is this?</Text>
        <View className="flex-row gap-1 rounded-field bg-surface-variant p-1" accessibilityRole="radiogroup">
          {QR_HOLDERS.map((option) => {
            const on = holder === option.value;
            return (
              <Pressable
                key={option.value}
                onPress={() => setHolder(option.value)}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={option.label}
                testID={`holder-${option.value}`}
                className={on ? "min-h-12 flex-1 items-center justify-center rounded-sm bg-accent px-1 py-2" : "min-h-12 flex-1 items-center justify-center rounded-sm px-1 py-2"}
              >
                <Text className={on ? "text-center text-body font-bold text-accent-on" : "text-center text-body text-text-secondary"}>
                  {`${option.label} · ${option.local}`}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {wording ? <TickRow checked={consented} onChange={setConsented} label={wording} testID="payout-consent" /> : null}
    </LineStep>
  );
}
