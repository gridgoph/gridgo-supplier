import { Image } from "expo-image";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { SecondaryButton } from "@/components/SecondaryButton";
import { useOpenArtwork } from "@/hooks/useOpenArtwork";
import { scopedArtworkUrl, type Order } from "@/lib/api";
import { expressArtworkReads, unpaidReplacementOutcome, type ExpressArtworkRead } from "@/lib/expressOrder";

export function ExpressArtwork({ read, label = "Print file", previewOnly = false }: { read: ExpressArtworkRead; label?: string; previewOnly?: boolean }) {
  const { fileId, previewPath, downloadPath } = read;
  const [attempt, setAttempt] = useState(0);
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const { open, opening, openError } = useOpenArtwork(fileId, read);

  useEffect(() => {
    let current = true;
    scopedArtworkUrl({ fileId, previewPath, downloadPath }, "preview")
      .then((url) => { if (current) setUri(url); })
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [fileId, previewPath, downloadPath, attempt]);

  function retryPreview() {
    setFailed(false);
    setUri(null);
    setAttempt((n) => n + 1);
  }

  return (
    <View className="gap-2">
      <View className="h-44 items-center justify-center overflow-hidden rounded-field bg-surface-variant">
        {failed ? <SecondaryButton label="Retry preview" onPress={retryPreview} />
          : uri ? <Image source={{ uri }} accessibilityLabel={`${label}, page 1`} contentFit="contain"
              style={{ width: "100%", height: "100%" }} cachePolicy="none" onError={() => setFailed(true)} />
          : <Text className="text-body text-text-muted">Loading preview…</Text>}
      </View>
      {!previewOnly && <SecondaryButton label={opening ? "Opening…" : `Open ${label.toLowerCase()}`} disabled={opening} onPress={() => void open()} />}
      {openError ? <Text accessibilityRole="alert" className="text-body text-error">{openError}</Text> : null}
    </View>
  );
}

export const RESEND_TITLE = "File changed · answer again";
const RESEND_LINE = "The client changed the file before paying. Accept to print this file.";
/** Ask price on a resent offer: the prices are for the replacement file. */
export const ASK_PRICE_RESEND_TITLE = "File changed · set your prices";
export const ASK_PRICE_RESEND_LINE = "The client changed the file before paying. Set your prices for this file.";

/** An unpaid re-send is a fresh offer. Its projection contains only the current files. */
export function ResentOfferArtwork({ order, line = RESEND_LINE }: { order: Order; line?: string }) {
  if (!unpaidReplacementOutcome(order)) return null;
  return (
    <>
      <Text className="text-body font-medium text-text-primary" testID="resent-offer-line">{line}</Text>
      {expressArtworkReads(order).map((read) => <ExpressArtwork key={read.downloadPath} read={read} previewOnly />)}
    </>
  );
}
