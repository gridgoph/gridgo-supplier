import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { router, useIsFocused, useLocalSearchParams } from "expo-router";
import { Monitor } from "lucide-react-native";

import { FileReplacementPanel } from "@/components/express/FileReplacementPanel";
import { ArtworkPanel } from "@/components/ArtworkPanel";
import { ClientChatRow } from "@/components/ClientChatRow";
import { ExpressPrintList } from "@/components/ExpressPrintList";
import { FlowScreen } from "@/components/FlowScreen";
import { PrimaryButton } from "@/components/PrimaryButton";
import { ReadyWaitsOnPayment } from "@/components/express/ReadyWaitsOnPayment";
import { SecondaryButton } from "@/components/SecondaryButton";
import { useExpressCard } from "@/hooks/useExpressCard";
import { useJob } from "@/hooks/useJob";
import { useThemeColors } from "@/hooks/useTheme";
import { clientChatHref, clientChatOf, showsClientChat } from "@/lib/clientChat";
import { expressView, fileReplacement } from "@/lib/expressOrder";
import { orderReference } from "@/lib/orderReference";
import { expressDueLine, expressStage } from "@/lib/todo";
import { transitionOrder, type Order } from "@/lib/api";
import { apiErrorCode, humanizeApiError, offlineMessage } from "@/lib/apiErrors";
import { actionsForJob } from "@/lib/jobState";
import { useReplacementResult } from "@/hooks/useReplacementResult";
import { ReplacementResultScreen } from "@/components/express/ReplacementResultScreen";

/** Unmount the preview on blur. Returning from chat starts a new authorized read. */
export default function PrintScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return useIsFocused() ? <FocusedPrint key={id} id={id} /> : null;
}

function FocusedPrint({ id }: { id: string }) {
  const { job, loading, error, reload, quietReload, revoked } = useJob(id);
  const result = useReplacementResult(id, job, revoked);
  const [starting, setStarting] = useState(false);
  const [race, setRace] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const sending = useRef(false);
  const replacement = job && fileReplacement(job);
  const held = Boolean(replacement?.stopsWork);
  const canStart = job?.state === "payment_authorized" && actionsForJob(job).some((a) => a.kind === "start_production");
  const printing = job?.state === "production" || job?.state === "supplier_self_qc";
  if (race && held) setRace(false);
  if (result) return <ReplacementResultScreen {...result} />;

  async function start() {
    if (!canStart || sending.current) return;
    sending.current = true;
    setStarting(true);
    setStartError(null);
    try {
      await transitionOrder(id, "production", { note: "Printing" });
    } catch (e) {
      if (apiErrorCode(e) === "express_file_replacement_pending") setRace(true);
      else setStartError(humanizeApiError(e, offlineMessage("start printing")));
    } finally {
      await reload();
      sending.current = false;
      setStarting(false);
    }
  }

  const showRace = race && !held && !printing;
  let controls = null;
  if (job && !held) {
    // A quiet read: the footer's answer to the last tap stays on screen.
    if (printing) controls = <Footer job={job} reload={quietReload} />;
    else if (showRace) controls = <SecondaryButton label="Check again" onPress={async () => { await reload(); setRace(false); }} />;
    else if (canStart) controls = (
      <PrimaryButton testID="print-start" label={starting ? "Starting…" : "Start printing"}
        disabled={starting} onPress={() => void start()} />
    );
    else controls = <SecondaryButton label="Back to jobs" onPress={() => router.navigate("/(tabs)/jobs")} />;
  }
  const instruction = showRace ? "Do not print yet. GRIDGO is processing a file replacement."
    : canStart ? "Start printing to open the current production file." : "This job is not ready to print.";
  return (
    // A job already on screen stays through a read that did not get through, so
    // the footer, its last answer and the payment check survive a dropped
    // connection. A job GRIDGO took away is cleared by useJob (403/404).
    <FlowScreen loading={loading && !job} error={job ? null : error} onRetry={() => void reload()} title="Print it"
      subject={job?.title} lede={job ? ledeOf(job) : undefined} actionError={startError} footer={controls}>
      {job ? <FileReplacementPanel job={job} reload={reload} /> : null}
      {job && !held && (printing ? <PrintBody job={job} />
        : <Text className="text-body text-text-secondary">{instruction}</Text>)}
    </FlowScreen>
  );
}

function ledeOf(job: Order): string | undefined {
  const ref = orderReference(job.id);
  return [ref ? `#${ref}` : null, expressDueLine(job)].filter(Boolean).join(" · ") || undefined;
}

function PrintBody({ job }: { job: Order }) {
  const colors = useThemeColors();
  const view = expressView(job);
  const chat = clientChatOf(job);

  return (
    <View className="gap-4">
      <View className="gg-panel-high flex-row gap-3" testID="print-on-pc">
        <Monitor size={22} color={colors.textPrimary} strokeWidth={2} aria-hidden />
        <View className="min-w-0 flex-1 gap-1">
          <Text className="text-body-lg font-medium text-text-primary">Easier on your PC</Text>
          <Text className="text-body text-text-secondary">
            Sign in to the GRIDGO shop dashboard on your PC with this account. This job is already
            there, files and all.
          </Text>
        </View>
      </View>

      {view ? <ExpressPrintList view={view} /> : null}

      <View className="gap-2">
        <Text className="text-body font-medium text-text-secondary">Print from this phone</Text>
        <ArtworkPanel order={job} />
      </View>

      {showsClientChat(chat) ? (
        <ClientChatRow orderId={job.id} chat={chat} onPress={() => router.push(clientChatHref(job.id))} />
      ) : null}
    </View>
  );
}

/** How often the job is read again while It's ready waits on GRIDGO's payment check. */
const PAYMENT_CHECK_POLL_MS = 10_000;

function Footer({ job, reload }: { job: Order; reload: () => Promise<unknown> }) {
  const card = useExpressCard(job, reload);
  const wait = card.paymentWait;
  // Only a wait the job's own record shows can clear on a read: the live
  // stream usually says when Operations confirms, and this covers a dropped one.
  const waiting = wait?.kind === "auto";
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void reload(), PAYMENT_CHECK_POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, reload]);
  if (expressStage(job) !== "working") {
    return <SecondaryButton label="Back to To do" onPress={() => router.navigate("/(tabs)/home")} />;
  }
  return (
    <View className="gap-2">
      {wait ? (
        <ReadyWaitsOnPayment
          wait={wait}
          busy={card.busy === "ready"}
          onCheckAgain={async () => {
            if (await card.ready()) router.navigate("/(tabs)/home");
          }}
        />
      ) : null}
      {card.error ? (
        <Text className="text-body text-error" accessibilityRole="alert">
          {card.error}
        </Text>
      ) : null}
      <PrimaryButton
        label={card.busy === "ready" ? "Saving…" : "It's ready"}
        hint="Andam na"
        disabled={card.busy != null}
        onPress={async () => {
          if (await card.ready()) router.navigate("/(tabs)/home");
        }}
        testID="print-ready"
      />
    </View>
  );
}
