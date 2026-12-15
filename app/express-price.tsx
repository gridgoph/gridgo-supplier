import { useEffect, useState } from "react";
import { ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";

import { CheckboxRow } from "@/components/controls/CheckboxRow";
import { MoneyField } from "@/components/controls/MoneyField";
import { TextField } from "@/components/controls/TextField";
import { CountdownPill } from "@/components/express/CountdownPill";
import { Pressable } from "@/components/Pressable";
import { SheetSurface, sheetListMaxHeight } from "@/components/SheetSurface";
import { SpecialInstructionsPanel } from "@/components/SpecialInstructionsPanel";
import { useJob } from "@/hooks/useJob";
import { useServerNow } from "@/hooks/useNow";
import { usePriceLoweringSwitch } from "@/hooks/usePriceLoweringSwitch";
import * as api from "@/lib/api";
import { locksPrice, priceDiscussionError } from "@/lib/apiErrors";
import { isFixedPriceExpress } from "@/lib/expressOrder";
import { formatPhp, moneyInputValue } from "@/lib/money";
import { hasSpecialInstructions, itemInstructions } from "@/lib/orderChanges";
import {
  PRICE_NOTE_MAX,
  PRICE_REASONS,
  SEND_PRICE_NOTE,
  canSendPrice,
  discussionLapsed,
  clampNote,
  expressProductOf,
  isDiscussing,
  listedSummary,
  priceChangeLine,
  priceDiscussionOf,
  readPriceDraft,
  type PriceReason,
} from "@/lib/priceDiscussion";
import { LOWER_PRICE_NOTE, lowerPriceConfirm, lowerPriceWindow, priceFormMode, priceInForce } from "@/lib/priceLowering";
import { usePriceLock } from "@/store/priceLock";
import { askConfirm } from "@/store/sheets";
import { isShopStaff, useSession } from "@/store/session";

/**
 * Send agreed price (report 14BC3220, P1-R3): a bottom panel over the Express
 * chat, so the five minutes stay in view. The listed price, the new printing
 * price the shop gets, live "₱4.50 per page · +₱18.00 from your listed price",
 * why (the client sees it), and an optional short note. The price only goes
 * up and has no ceiling; one card per job, so it closes once sent.
 *
 * With GRIDGO's lowering switch on (`lib/priceLowering.ts`, report 7E79F1DC)
 * the same form also takes a lower price: inside the five minutes before the
 * card (either way), after the card, and in the unpaid Pay window (lower
 * only). A lower price applies at once, so its reason is optional and its
 * note says so. Off, the form is exactly the higher-price card.
 *
 * The countdown stays in view above the sheet, and the sheet keeps time on
 * GRIDGO's clock: at the deadline Send goes away and the job is read again,
 * even if nobody touches the form. The client's notes, when the job has any,
 * are shown in full before the tick that says they were read.
 */
export default function SendPriceSheet() {
  const params = useLocalSearchParams<{ orderId?: string }>();
  const orderId = typeof params.orderId === "string" ? params.orderId : "";
  const { job, reload } = useJob(orderId || undefined);
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const staff = isShopStaff(useSession((s) => s.user));
  const discussion = priceDiscussionOf(job);
  const listed = discussion?.listedPrintingMinor ?? null;
  // The Pay window has no discussion; the product is on the job itself.
  const product = discussion?.product ?? expressProductOf(job);
  const talking = isDiscussing(discussion);
  const unpaid = job?.state === "awaiting_initial_payment";
  const now = useServerNow(talking || unpaid ? 1000 : null);
  const switchOn = usePriceLoweringSwitch(!staff && Boolean(job));
  const locked = usePriceLock((s) => (job ? (s.locked[job.id] ?? null) : null));
  const lockPrice = usePriceLock((s) => s.lock);
  const lowerWindow = lowerPriceWindow(job, { switchOn, staff, locked: locked != null, now });
  const mode = priceFormMode(discussion, lowerWindow);
  const open = lowerWindow != null || canSendPrice(discussion, { staff, now });
  // In the Pay window the job is already accepted: its notes were read then.
  const needsTick = job && lowerWindow !== "payment" ? hasSpecialInstructions(job) : false;
  const notes = job && needsTick ? itemInstructions(job) : [];

  // Out of time on GRIDGO's clock, or a deadline that cannot be read: GRIDGO
  // says what happens next. Without GRIDGO's clock (a browser) the phone's own
  // never closes the sheet; a late card is GRIDGO's to refuse.
  const lapsed = discussionLapsed(discussion, now);
  const deadlineAt = discussion?.deadlineAt ?? null;
  const unreadable = talking && Number.isNaN(Date.parse(discussion?.deadlineAt ?? ""));
  useEffect(() => {
    if (lapsed || unreadable) void reload();
  }, [lapsed, unreadable, reload]);

  const [price, setPrice] = useState("");
  const [reason, setReason] = useState<PriceReason | null>(null);
  const [note, setNote] = useState("");
  const [read, setRead] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A lower price is compared with the price in force; the card with the listed price.
  const base = mode === "lower" && job ? priceInForce(job) : listed;
  const draft = base == null ? null : readPriceDraft(price, base, mode);
  const priceError = draft?.error ?? null;
  const lowering = draft?.lower === true;
  const ready = open && draft != null && !priceError && (lowering || reason != null) && (!needsTick || read);

  async function send() {
    if (busy || !job) return;
    if (!ready || draft?.minor == null || (!lowering && !reason)) {
      setShowErrors(true);
      return;
    }
    setBusy(true);
    setError(null);
    // A lower price applies at once and can never go back up: the shop says yes to the figures first.
    if (lowering && base != null) {
      const ok = await askConfirm(lowerPriceConfirm(base, draft.minor, lowerWindow));
      if (!ok) {
        setBusy(false);
        return;
      }
    }
    const trimmed = note.trim();
    try {
      await api.sendPriceOffer(job.id, {
        printingMinor: draft.minor,
        ...(reason ? { reason } : {}),
        ...(trimmed ? { note: trimmed } : {}),
        ...(needsTick ? { specialInstructionsRead: true } : {}),
      });
      router.back();
    } catch (e) {
      const why = priceDiscussionError(e, lowering ? "lower" : "send");
      setError(why);
      // GRIDGO says the price cannot change: nothing on this job offers a change again.
      if (lowering && locksPrice(e)) lockPrice(job.id, why);
      // The refusal may be stale state (time up, a card already sent): read again.
      void reload();
    } finally {
      setBusy(false);
    }
  }

  const verb = lowering || mode === "lower" ? "Lower the price" : "Send to client";
  const sendLabel = busy
    ? "Sending…"
    : draft?.minor != null && !priceError
      ? `${verb} · ${formatPhp(draft.minor)}`
      : verb;

  return (
    <SheetSurface
      title={lowerWindow === "payment" ? "Lower the price" : isFixedPriceExpress(job) ? "Listed price" : "Send agreed price"}
      titleSize="large"
      body={
        staff
          ? undefined
          : mode === "lower" && base != null
            ? listedSummary(base, product, "Your price now")
            : listed != null
              ? listedSummary(listed, product)
              : undefined
      }
      peek={
        talking && deadlineAt
          ? (onScrim: boolean) => (
          <View className="flex-row items-center justify-between gap-3" testID="express-price-peek">
            <Text className={onScrim ? "text-body-lg text-white" : "text-body-lg text-text-secondary"}>Discussing price</Text>
            <CountdownPill
              deadlineAt={deadlineAt}
              purpose="left to agree a price"
              onExpire={() => void reload()}
              testID="express-price-clock"
            />
          </View>
            )
          : undefined
      }
      footer={
        <>
          {open ? (
            <Pressable
              onPress={() => void send()}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={sendLabel}
              accessibilityState={{ disabled: busy }}
              className={
                busy
                  ? "gg-disabled min-h-14 flex-row items-center justify-center rounded-card bg-accent px-4"
                  : "min-h-14 flex-row items-center justify-center rounded-card bg-accent px-4"
              }
              style={({ pressed }) => (pressed ? { opacity: 0.85 } : undefined)}
              testID="express-price-send"
            >
              <Text className="text-h3 font-bold text-accent-on">{sendLabel}</Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => router.back()}
            accessibilityRole="button"
            className="gg-touch items-center justify-center"
            style={({ pressed }) => (pressed ? { opacity: 0.6 } : undefined)}
            testID="express-price-back"
          >
            <Text className="text-body-lg font-bold text-text-primary underline">Back</Text>
          </Pressable>
        </>
      }
    >
      <KeyboardAvoidingView behavior="padding">
        {/* Held below the screen, so Send and Back stay reachable with the notes and the keys up. */}
        <ScrollView
          style={{ maxHeight: sheetListMaxHeight(height, insets) }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          showsVerticalScrollIndicator={false}
        >
        {job && !open ? (
          <Text className="text-body text-text-secondary" testID="express-price-closed">
            {locked
              ? locked
              : discussion?.offer
              ? "You already sent a price on this job."
              : lapsed
                ? "Time is up. The five minutes are over."
                : "The price can't change now."}
          </Text>
        ) : (
          <View className="gap-3">
            <View className="gap-1">
              <Text className="text-body font-bold text-text-primary">New printing price (you get)</Text>
              <MoneyField
                value={price}
                onChange={(value) => {
                  setPrice(value);
                  setError(null);
                }}
                accessibilityLabel="New printing price (you get)"
                size="large"
                placeholder={base != null ? moneyInputValue(base) : "0.00"}
              />
              {draft?.minor != null && !priceError && base != null ? (
                <Text className="text-body font-medium text-success" accessibilityLiveRegion="polite" testID="express-price-change">
                  {priceChangeLine(draft.minor, base, product, mode === "lower" ? "current" : "listed")}
                </Text>
              ) : priceError && (showErrors || price.trim()) ? (
                <Text className="text-body text-error" accessibilityRole="alert" testID="express-price-error">
                  {priceError}
                </Text>
              ) : null}
            </View>

            <View className="gap-1.5">
              <Text className="text-body font-bold text-text-primary">
                {lowering || mode === "lower" ? "Why? (optional, the client sees this)" : "Why? (the client sees this)"}
              </Text>
              <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
                {PRICE_REASONS.map((option) => {
                  const selected = option.value === reason;
                  return (
                    <Pressable
                      key={option.value}
                      onPress={() => setReason(option.value)}
                      accessibilityRole="radio"
                      accessibilityState={{ selected, checked: selected }}
                      className={
                        selected
                          ? "gg-touch justify-center rounded-pill bg-accent px-4"
                          : "gg-touch justify-center rounded-pill border border-outline px-4"
                      }
                      testID={`express-price-reason-${option.value}`}
                    >
                      <Text className={selected ? "text-body-lg font-bold text-accent-on" : "text-body-lg text-text-primary"}>
                        {option.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              {showErrors && !reason && !lowering ? (
                <Text className="text-body text-error" accessibilityRole="alert">
                  Pick why the price is higher.
                </Text>
              ) : null}
            </View>

            {/* P1-R3 sets the note 16pt under the reasons, closer than the other groups. */}
            <View className="-mt-1 gap-1">
              <Text className="text-body text-text-secondary" style={{ lineHeight: 16 }}>
                {`Short note (optional, ${PRICE_NOTE_MAX} characters)`}
              </Text>
              <TextField
                value={note}
                onChange={(text) => setNote(clampNote(text))}
                placeholder="e.g. 8 pages are full-page photos"
                accessibilityLabel="Short note for the client"
              />
            </View>

            {needsTick ? (
              <View className="gap-2">
                <SpecialInstructionsPanel notes={notes} readAt={null} offer={false} />
                <CheckboxRow checked={read} onChange={setRead} label="I've read the client's notes" />
                {showErrors && !read ? (
                  <Text className="text-body text-error" accessibilityRole="alert">
                    Tick that you read the notes to send.
                  </Text>
                ) : null}
              </View>
            ) : null}

            <View className="rounded-card bg-surface-variant px-3 py-2.5">
              <Text className="text-body text-text-secondary" style={{ lineHeight: 19 }}>
                {lowering || mode === "lower" ? LOWER_PRICE_NOTE : SEND_PRICE_NOTE}
              </Text>
            </View>

            {error ? (
              <Text className="text-body text-error" accessibilityRole="alert">
                {error}
              </Text>
            ) : null}
          </View>
        )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SheetSurface>
  );
}
