import { useRef, useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";

import { FlowScreen } from "@/components/FlowScreen";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { FieldShell } from "@/components/controls/FieldShell";
import { SegmentedControl } from "@/components/controls/SegmentedControl";
import { TextField } from "@/components/controls/TextField";
import { useJob } from "@/hooks/useJob";
import * as api from "@/lib/api";
import { humanizeApiError, offlineMessage } from "@/lib/apiErrors";
import { expressView } from "@/lib/expressOrder";
import { orderProgressTotal } from "@/lib/productionSpecs";
import {
  canReportProgress,
  parseCount,
  progressProblem,
  trackerOf,
  type ProgressUnit,
} from "@/lib/tracker";

const UNITS = [
  { value: "pages", label: "Pages" },
  { value: "copies", label: "Copies" },
  { value: "pieces", label: "Pieces" },
] as const;

/**
 * "60 of 100" while a long job is on the press (report 83C6494A): the client
 * sees it under Printing on their tracker, and GRIDGO moves their ready time to
 * the press's pace. It never pushes and moves no state, so it is a short step
 * over the job, presented as a sheet.
 */
export default function ProgressScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { job, loading, error, reload } = useJob(id);
  const last = trackerOf(job)?.steps.find((step) => step.key === "printing")?.progress ?? null;
  const express = expressView(job);
  const suggestedTotal = last?.total ?? express?.totalPages ?? (job ? orderProgressTotal(job) : null);

  const [doneText, setDoneText] = useState<string | null>(null);
  const [totalText, setTotalText] = useState<string | null>(null);
  const [unitChoice, setUnitChoice] = useState<ProgressUnit | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);

  // Seeded from the last count once the job arrives, without fighting what the shop types.
  const done = doneText ?? (last ? String(last.done) : "");
  const total = totalText ?? (suggestedTotal != null ? String(suggestedTotal) : "");
  const unit: ProgressUnit = unitChoice ?? last?.unit ?? (express ? "pages" : "pieces");

  async function save() {
    if (!job || pending.current) return;
    const doneCount = parseCount(done);
    const totalCount = parseCount(total);
    const invalid = progressProblem(doneCount, totalCount);
    if (invalid) {
      setProblem(invalid);
      return;
    }
    pending.current = true;
    setBusy(true);
    setProblem(null);
    try {
      await api.reportProductionProgress(job.id, { done: doneCount!, total: totalCount!, unit });
      router.back();
    } catch (e) {
      setProblem(humanizeApiError(e, offlineMessage("save the count")));
      void reload();
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const open = job ? canReportProgress(job) : false;

  return (
    <FlowScreen
      loading={loading && !job}
      error={job ? null : error}
      onRetry={() => void reload()}
      title="Printing progress"
      lede="The client sees this count on their order. It does not send them a notification."
      subject={job?.title}
      actionError={problem}
      pinFooter
      onClose={() => router.back()}
      footer={
        open ? (
          <>
            <PrimaryButton label={busy ? "Saving…" : "Save progress"} disabled={busy} onPress={() => void save()} />
            <SecondaryButton label="Not now" disabled={busy} onPress={() => router.back()} />
          </>
        ) : (
          <SecondaryButton label="Back to the job" onPress={() => router.back()} />
        )
      }
    >
      {open ? (
        <View className="gap-5">
          <View className="flex-row gap-3">
            <View className="flex-1">
              <FieldShell label="Printed so far">
                <TextField
                  kind="count"
                  value={done}
                  onChange={(text) => setDoneText(text.replace(/\D/g, ""))}
                  placeholder="60"
                  accessibilityLabel="Printed so far"
                />
              </FieldShell>
            </View>
            <View className="flex-1">
              <FieldShell label="Total">
                <TextField
                  kind="count"
                  value={total}
                  onChange={(text) => setTotalText(text.replace(/\D/g, ""))}
                  placeholder="100"
                  accessibilityLabel="Total"
                />
              </FieldShell>
            </View>
          </View>
          <FieldShell label="Counted in">
            <SegmentedControl options={UNITS} value={unit} onChange={setUnitChoice} accessibilityLabel="Counted in" />
          </FieldShell>
        </View>
      ) : null}
    </FlowScreen>
  );
}
