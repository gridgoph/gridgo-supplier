import { useRef, useState } from "react";
import { Text } from "react-native";
import { router } from "expo-router";

import { FlowScreen } from "@/components/FlowScreen";
import { PrimaryButton } from "@/components/PrimaryButton";
import { ReportScreenshots } from "@/components/ReportScreenshots";
import { SecondaryButton } from "@/components/SecondaryButton";
import { FieldShell } from "@/components/controls/FieldShell";
import { TextField } from "@/components/controls/TextField";
import { useShopMoney } from "@/hooks/useShopMoney";
import * as api from "@/lib/api";
import { humanizeApiError, offlineMessage } from "@/lib/apiErrors";
import { chatUploadLine, pickChatImages, takeChatPhoto, uploadChatImage, validateChatImageAsset } from "@/lib/chatImages";
import { formatPhp } from "@/lib/money";
import type { ProblemReportScreenshot } from "@/lib/problemReport";
import { receiptReferenceIssue, RECEIPT_REFERENCE_MAX } from "@/lib/weeklySettlement";

/**
 * Add the receipt for a weekly settlement (gridgo-api
 * `docs/SHOP_WEEKLY_SETTLEMENT_API.md#settlement`): the screenshot from the
 * shop's banking app and the transfer's reference number. GRIDGO checks it in
 * its review hours; sending it does not reopen a paused shop — the check does,
 * and Money says so when it lands.
 */
export default function PayReceiptScreen() {
  const { read } = useShopMoney("week");
  const pay = read?.payGridgo ?? null;
  const [photo, setPhoto] = useState<ProblemReportScreenshot | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [reference, setReference] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const [sending, setSending] = useState(false);
  const [uploadLine, setUploadLine] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const uploaded = useRef(new Map<string, string>());

  const issue = receiptReferenceIssue(reference);

  async function addPhoto(pick: () => Promise<(ProblemReportScreenshot & { size: number | null })[]>) {
    try {
      const [first] = await pick();
      if (!first) return;
      const invalid = validateChatImageAsset(first);
      if (invalid) {
        setPhotoError(invalid);
        return;
      }
      setPhotoError(null);
      setPhoto({ uri: first.uri, name: first.name, mimeType: first.mimeType });
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : "That photo could not be added. Try again.");
    }
  }

  async function send() {
    if (!pay || sending) return;
    if (!photo || issue) {
      setShowErrors(true);
      if (!photo) setPhotoError("Add the receipt from your banking app.");
      return;
    }
    setSending(true);
    setSendError(null);
    try {
      let fileId = uploaded.current.get(photo.uri);
      if (!fileId) {
        setUploadLine(chatUploadLine(0, 1, null));
        fileId = await uploadChatImage(photo, "shop_payment_receipt", (fraction) => setUploadLine(chatUploadLine(0, 1, fraction)));
        uploaded.current.set(photo.uri, fileId);
      }
      await api.submitShopPaymentReceipt(pay.requestId, {
        amountMinor: pay.amountMinor,
        reference: reference.trim(),
        receiptFileId: fileId,
      });
      router.dismissTo("/(tabs)/money");
    } catch (err) {
      setSendError(humanizeApiError(err, offlineMessage("send this receipt")));
      setSending(false);
      setUploadLine(null);
    }
  }

  return (
    <FlowScreen
      loading={!read}
      error={null}
      onRetry={() => {}}
      title="Add the receipt"
      lede={
        pay
          ? `After paying ${formatPhp(pay.amountMinor)} by QR Ph, add the receipt from your banking app. GRIDGO checks it, then you're back on the map.`
          : "There is nothing to pay right now."
      }
      actionError={sendError}
      footer={
        pay ? (
          <>
            <PrimaryButton
              label={sending ? uploadLine ?? "Sending…" : "Send receipt"}
              disabled={sending}
              onPress={() => void send()}
              testID="pay-receipt-send"
            />
            <SecondaryButton label="Not now" disabled={sending} onPress={() => router.back()} />
          </>
        ) : (
          <SecondaryButton label="Close" onPress={() => router.back()} />
        )
      }
    >
      {pay ? (
        <>
          <FieldShell label="Receipt" hint="A screenshot of the payment in your banking app." error={photoError}>
            <ReportScreenshots
              screenshots={photo ? [photo] : []}
              max={1}
              disabled={sending}
              onAdd={() => void addPhoto(pickChatImages)}
              onTakePhoto={() => void addPhoto(takeChatPhoto)}
              onRemove={() => setPhoto(null)}
            />
          </FieldShell>
          <FieldShell
            label="Reference number"
            hint="The reference on the receipt, so GRIDGO can match your payment."
            error={showErrors ? issue : null}
          >
            <TextField
              value={reference}
              onChange={(next) => setReference(next.slice(0, RECEIPT_REFERENCE_MAX))}
              placeholder="e.g. 1234 5678 9012"
              accessibilityLabel="Reference number"
              kind="text"
            />
          </FieldShell>
          <Text className="text-caption text-text-muted">
            Only you and the GRIDGO team see this receipt.
          </Text>
        </>
      ) : null}
    </FlowScreen>
  );
}
