import { useCallback, useMemo, useRef, useState } from "react";
import { Text, View } from "react-native";
import { router, useFocusEffect, useRoute } from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { modes, productChoices, shopHoursMessage, type ProductDraft } from "@/lib/previewProducts";
import { getAcceptedFileFormats, previewProducts } from "@/lib/api";
import { apiErrorCode } from "@/lib/apiErrors";
import { useReadVersion } from "@/hooks/useReadVersion";
import { ErrorNotice } from "@/components/ErrorNotice";
import { draftFrom, rushWithAsk, unfinishedWork, unsavedModes, type Stage } from "@/lib/productForm";
import { productChanges } from "@/lib/productChanges";
import { askConfirm } from "@/store/sheets";
import { ClientPreview } from "./ClientPreview";
import { Hint, Label } from "./Controls";
import { Groups, Prices } from "./Prices";
import { Files, Photos, Timing } from "./Preparation";
import { services, PageShell, useProductPage } from "./Visit";

const steps = ["prices", "photos", "time", "preview"];
type Step = Stage | "files" | "preview" | "approved" | "waiting";
export function Editor({ step }: { step: Step }) {
  const page = useProductPage();
  const { navigation, row, form, dirty, choices, batch, sent, confirmedRef, current, fail, update } = page;
  const refreshOnReturn = useRef(false);
  const [settingsFailed, setSettingsFailed] = useState(false);
  const nextRead = useReadVersion();
  const { setChoices, handleDenial, sameVisit } = page;
  // Finish even if the owner has moved to the next step: every step uses these
  // settings. A failure keeps its notice and is tried again on the next return.
  const refreshSettings = useCallback(() => {
    const active = nextRead();
    refreshOnReturn.current = false;
    setSettingsFailed(false);
    Promise.all([previewProducts.options(), getAcceptedFileFormats()])
      .then(([options, formats]) => {
        if (!active() || !sameVisit()) return;
        setChoices(productChoices(options, formats));
        if (current()) fail("");
      })
      .catch(async (e) => {
        if ((await handleDenial(e)) || !active() || !sameVisit()) return;
        refreshOnReturn.current = true;
        setSettingsFailed(true);
      });
  }, [nextRead, sameVisit, setChoices, current, fail, handleDenial]);
  useFocusEffect(
    useCallback(() => {
      if (refreshOnReturn.current) refreshSettings();
    }, [refreshSettings]),
  );
  const [pending, uploading] = useState(false);
  const [ready, validated] = useState(false);
  const { key } = useRoute();
  const routes = navigation.getState().routes;
  const from = routes[routes.findIndex((r) => r.key === key) - 1]?.name;
  const first = from === "index" || from === "pick" || from === "detail";
  const viewing = step === "approved" || step === "waiting";
  // Only leaving the entire edit discards work. Back within it is a normal
  // native pop, including Photos opened directly from Product.
  usePreventRemove(first && !viewing && (dirty || page.gone), ({ data }) => {
    // A save in progress owns this moment. Its own guard holds Back.
    if (page.writingRef.current || !current()) return;
    void askConfirm({
      question: "Discard unsaved changes?",
      consequence: page.gone
        ? "This product was deleted, so nothing on this screen is saved."
        : "The last saved version will stay in Products.",
      confirmLabel: "Discard changes",
      cancelLabel: "Keep editing",
      destructive: true,
    }).then((leave) => {
      if (!leave || !current()) return;
      page.start(row);
      setTimeout(() => {
        if (current()) navigation.dispatch({ ...data.action, target: navigation.getState().key });
      }, 0);
    });
  });

  const change = useCallback(
    (patch: Parameters<typeof update>[0]) => {
      if (!current()) return;
      fail("");
      if ("subcategoryCode" in patch) confirmedRef.current = false;
      update(patch);
    },
    [confirmedRef, current, fail, update],
  );
  const preview = useMemo(() => {
    if (step === "approved") return row?.approved;
    if (step === "waiting" || !dirty) return row?.draft;
    if (step === "preview" && form && choices) {
      // A direct link may skip the editor's Next validation.
      try {
        return draftFrom(form, choices);
      } catch {
        return undefined;
      }
    }
  }, [step, row, dirty, form, choices]);

  if (!row || !form || !choices || row.paperDestination)
    return (
      <PageShell page={page}>
        <SecondaryButton label="Reopen Products" onPress={() => page.finish()} />
      </PageShell>
    );

  if (step === "preview" && !preview)
    return (
      <PageShell page={page}>
        <Hint>Finish your product details before previewing.</Hint>
        <SecondaryButton label="Back to edit" onPress={() => navigation.goBack()} />
      </PageShell>
    );

  const line = choices.lines.find((l) => l.id === form.supplierServiceId);
  const example =
    page.newProducts.includes(row.id) && form.subcategoryCode === row.draft.subcategoryCode
      ? choices.types.find((t) => t.code === form.subcategoryCode)?.starter
      : undefined;
  const needsHours = step === "time" && line && !line.dayMinutes;
  const editing = !!row.approved || row.status !== "draft" || step === "files";
  async function policy() {
    if (!confirmedRef.current)
      confirmedRef.current = await page.ask({
        question: "Do these photos follow the rules?",
        consequence:
          (form?.custom ? "Use your own work." : "Use your own work or the matching GRIDGO sample.") +
          " No logo, watermark, shop name or contact details.",
        confirmLabel: "My photos follow these rules",
        cancelLabel: "Check my photos",
      });
    return confirmedRef.current && current();
  }
  function next(stage: Stage) {
    if (!form || !choices) return;
    try {
      draftFrom(form, choices, stage);
      if (stage === "choices") navigation.goBack();
      else page.push(({ prices: "photos", photos: "time", time: "preview" } as const)[stage]);
    } catch (e) {
      fail(e instanceof Error ? e.message : "Check your entries.");
    }
  }
  // GRIDGO drops a deleted product's photos, so a new draft may have to go without.
  async function createDraft(draft: ProductDraft) {
    try {
      return await page.commit("Saving draft", () => previewProducts.create(draft));
    } catch (e) {
      if (apiErrorCode(e) !== "file_not_ready" || !draft.photoFileIds.length || !current()) throw e;
      const without = await page.ask({
        question: "Save without the photos?",
        consequence:
          "GRIDGO can no longer use one or more of them. Your other details will be saved. Add photos again before you send it.",
        confirmLabel: "Save without photos",
        cancelLabel: "Keep editing",
      });
      if (!without || !current()) return null;
      return page.commit("Saving draft", () => previewProducts.create({ ...draft, photoFileIds: [] }));
    }
  }
  function save(exit: boolean, asNew = false) {
    if (!row || !form || !choices || pending || (page.stale && !asNew)) return;
    const changed = dirty || asNew;
    const { gaps, rest } =
      exit && changed ? unfinishedWork(form, line?.dayMinutes) : { gaps: [], rest: form };
    const others = changed ? unsavedModes(form) : [];
    if (!exit && changed && form.rush && form.mode === "ask") others.push(rushWithAsk);
    let draft;
    try {
      draft = draftFrom(rest, choices, exit ? "draft" : "time");
    } catch (e) {
      return fail(e instanceof Error ? e.message : "Check your entries.");
    }
    void page.run("Saving draft", async () => {
      if (
        gaps.length + others.length &&
        !(await page.ask({
          question: others.length ? "Save without your other pricing details?" : "Leave out unfinished details?",
          consequence: [
            ...(others.length ? [`This product will use “${modes[form.mode]}”.`, ...others] : []),
            ...gaps.slice(0, 4),
            ...(gaps.length > 4 ? ["And " + (gaps.length - 4) + " more."] : []),
            "A draft cannot keep these" + (others.length ? "." : " yet.") + " Everything else will be saved.",
          ].join(" "),
          confirmLabel: "Save without them",
          cancelLabel: "Keep editing",
          destructive: true,
        }))
      )
        return;
      if (!current()) return;
      if (
        row.status === "pending" &&
        dirty &&
        !asNew &&
        !(await page.ask({
          question: "Withdraw the pending version?",
          consequence:
            "Saving a draft withdraws the pending submission. You can review your edits before sending again.",
          confirmLabel: "Save draft",
          cancelLabel: "Keep in review",
        }))
      )
        return;
      if (!current()) return;
      const saved = asNew
        ? await createDraft(draft)
        : dirty
          ? await page.commit("Saving draft", () => previewProducts.save(row, draft))
          : row;
      // GRIDGO has saved it. Keep its version even if Back left this step first.
      if (!saved || !page.sameVisit()) return;
      page.check(saved);
      if (asNew && page.rowRef.current?.id === row.id) page.conflict(false);
      page.adopt(row, saved, form);
      if (exit || !current()) {
        const inBatch = sent.length + batch.length > 0;
        if (gaps.length) page.note("Draft saved without the unfinished details.");
        else if (asNew) page.note("Saved as a new draft in Products.");
        else if (!inBatch) page.note("Draft saved in Products.");
        // Let the native removal guard stand down before resetting the stack.
        setTimeout(() => {
          if (current()) page.finish(inBatch ? "result" : undefined);
        }, 0);
      }
    });
  }
  const action = dirty ? null : row.submitAction;
  const immediate = action === "immediate";
  function submit() {
    if (!row || !form || !ready || page.stale || dirty || !(immediate || action === "review")) return;
    void page.run(immediate ? "Saving changes" : "Sending product", async () => {
      if (!immediate && !(await policy())) return;
      if (!current()) return;
      const label = immediate ? "Saving changes" : "Sending product";
      const result = page.check(await page.commit(label, () => previewProducts.submit(row)));
      if (!page.sameVisit()) return;
      page.adopt(row, result, form);
      if (!current()) return page.note(immediate ? "Changes saved." : "Sent to GRIDGO.");
      page.record((rows) => [...rows, result]);
      await page.released();
      if (!current()) return;
      if (batch.length) {
        page.queue(batch.slice(1));
        page.start(batch[0]);
        page.finish("prices");
      } else page.finish("result");
    });
  }
  const index = steps.indexOf(step);
  const changes = step === "preview" && !dirty ? productChanges(row, choices) : [];
  const message = dirty
    ? "Save your draft to check what will change. Clients won’t see it yet."
    : immediate
      ? row.paused
        ? "Changes apply right away. This product stays hidden."
        : "Your changes apply right away."
      : action === "unavailable"
        ? "Check the service and photos before submitting."
        : action === "incomplete"
          ? "Finish the missing product details before submitting."
          : row.paused
            ? "This product stays hidden."
            : row.approved
              ? "Approved prices stay in place during review."
              : "GRIDGO checks this before clients see it.";
  function primary() {
    if (step === "approved" || step === "waiting")
      return <SecondaryButton label="Back to product" onPress={() => navigation.goBack()} />;
    if (step === "preview") {
      if (dirty)
        return (
          <PrimaryButton
            label={row?.approved ? "Save and review changes" : "Save draft to continue"}
            disabled={!ready}
            onPress={() => save(false)}
          />
        );
      if (immediate || action === "review")
        return (
          <PrimaryButton
            label={immediate ? "Save changes" : "Send for review"}
            disabled={!ready}
            onPress={submit}
          />
        );
      return (
        <SecondaryButton
          label={action ? "Back to edit" : "No changes, go back"}
          onPress={() => navigation.goBack()}
        />
      );
    }
    if (editing && step !== "choices") {
      if (!dirty && !action)
        return <SecondaryButton label="No changes, go back" onPress={() => navigation.goBack()} />;
      return (
        <PrimaryButton
          disabled={pending}
          label={row?.status === "needs_revision" ? "Preview and send again" : "Review changes"}
          onPress={() => next("time")}
        />
      );
    }
    return (
      <PrimaryButton
        disabled={pending}
        label={
          { prices: "Next · Photos", photos: "Next · Ready time", time: "Preview listing", choices: "Done" }[
            step
          ]
        }
        onPress={() => next(step)}
      />
    );
  }
  return (
    <PageShell
      page={page}
      recover={
        viewing || !(dirty || page.gone) ? null : (
          <>
            <Hint>Your details are still on this screen. Save them as a new draft to keep them.</Hint>
            <PrimaryButton label="Save as new draft" disabled={pending} onPress={() => save(true, true)} />
          </>
        )
      }
      footer={
        <>
          {settingsFailed ? (
            <ErrorNotice
              announce
              message="Could not refresh shop settings. Try again."
              onRetry={refreshSettings}
            />
          ) : null}
          {needsHours || page.error === shopHoursMessage ? (
            <PrimaryButton
              label="Open Shop hours"
              onPress={() => {
                refreshOnReturn.current = true;
                router.push("/shop-hours");
              }}
            />
          ) : (
            primary()
          )}
          {!viewing && step !== "choices" && (dirty || row.status === "draft") ? (
            <SecondaryButton
              label={dirty ? "Save draft and exit" : "Keep as draft and exit"}
              disabled={pending}
              onPress={() => save(true)}
            />
          ) : null}
        </>
      }
    >
      {index >= 0 && !editing ? (
        <View className="flex-row gap-1">
          {["Prices", "Photos", "Ready time", "Preview"].map((s, i) => (
            <View className="flex-1 gap-1" key={s}>
              <View
                className={
                  i === index
                    ? "h-1 rounded-pill bg-action-yellow"
                    : i < index
                      ? "h-1 rounded-pill bg-accent"
                      : "h-1 rounded-pill bg-outline"
                }
              />
              <Text className="text-caption text-text-primary" accessibilityState={{ selected: i === index }}>
                {s}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      {sent.length || batch.length ? (
        <Label>
          Product {sent.length + 1} of {sent.length + batch.length + 1}
        </Label>
      ) : null}
      {!viewing && row.reason ? <Text className="text-body text-error">{row.reason}</Text> : null}
      {step === "prices" ? (
        <>
          {line && line.state !== "live" ? (
            <Hint>GRIDGO can approve this product once your service is live.</Hint>
          ) : null}
          <Prices
            showExampleRates={!row.approved && row.status === "draft"}
            f={form}
            update={change}
            choices={choices}
            choicesPage={() => page.push("choices")}
            services={() => {
              refreshOnReturn.current = true;
              services();
            }}
          />
          {!row.approved && row.status === "draft" ? (
            <>
              {!dirty && !batch.length ? (
                <SecondaryButton label="Copy product" onPress={() => page.push("copy")} />
              ) : null}
              <SecondaryButton label="Delete draft" onPress={() => page.remove(row)} />
            </>
          ) : null}
        </>
      ) : null}
      {step === "choices" ? <Groups f={form} update={change} /> : null}
      {step === "photos" ? <Photos f={form} update={change} pending={uploading} policy={policy} /> : null}
      {step === "files" ? <Files f={form} update={change} choices={choices} /> : null}
      {needsHours ? (
        <Hint>{shopHoursMessage}</Hint>
      ) : step === "time" ? (
        <Timing f={form} update={change} choices={choices} showFiles={!editing} />
      ) : null}
      {changes.length ? (
        <View className="gg-card gap-3">
          <Label>What changed</Label>
          <View className="flex-row gap-3">
            <View className="flex-1">
              <Hint>Approved</Hint>
            </View>
            <View className="flex-1">
              <Hint>New draft</Hint>
            </View>
          </View>
          {changes.map((change, i) => (
            <View key={i} className="gap-1">
              <Label>{change.label}</Label>
              <View className="flex-row gap-3">
                <Text className="flex-1 text-body text-text-secondary">{change.old}</Text>
                <Text className="flex-1 text-body text-text-primary">{change.next}</Text>
              </View>
            </View>
          ))}
        </View>
      ) : null}
      {step === "preview" ? <Hint>{message}</Hint> : null}
      {(step === "preview" || viewing) && preview ? (
        <ClientPreview
          draft={preview}
          choices={choices}
          fromStarter={!!example && step === "preview"}
          validated={validated}
        />
      ) : null}
    </PageShell>
  );
}
