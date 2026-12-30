import { router, useFocusEffect, useLocalSearchParams, useNavigation, type Href } from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import { ApiError, getPaperPrices, savePaperPrices } from "@/lib/api";
import { addProductsRefusal, apiErrorCode } from "@/lib/apiErrors";
import { liveGeneration } from "@/lib/live";
import { buildPaperPatch, printerWidths, ProtectedPrice, type Draft, type PaperPrices, type Service } from "@/lib/paperPrices";
import { actingContextKey, paperAccess, useSession } from "@/store/session";
import { askConfirm, askPick } from "@/store/sheets";
import { useToasts } from "@/store/toasts";

const overview = "/paper-prices";
export function usePaperPrices(shopId: string, actor: string, editor: boolean, service?: Service) {
  const navigation = useNavigation();
  const checklist = useLocalSearchParams<{ checklist?: string }>().checklist === "1";
  const [row, setRow] = useState<PaperPrices | null>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [conflict, setConflict] = useState(false);
  const [exit, setExit] = useState<(() => void) | null>(null);
  const prompted = useRef(false);
  const active = useRef(false);
  const pending = useRef(false);
  const refreshOnReturn = useRef(true);
  const generation = useRef(liveGeneration());
  const current = useCallback(() => active.current && liveGeneration() === generation.current &&
    paperAccess(useSession.getState()) === shopId && actingContextKey(useSession.getState()) === actor, [actor, shopId]);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  const run = useCallback(async (edit?: ReturnType<typeof buildPaperPatch>["patch"]) => {
    if (pending.current || !current()) return false;
    pending.current = true;
    setBusy(true);
    setMessage("");
    try {
      const result = edit ? await savePaperPrices(shopId, edit) : await getPaperPrices(shopId);
      if (!current()) return false;
      // A stale membership can never promote the current login.
      if (result.canEdit !== editor) throw new ApiError(403, {});
      setRow(result);
      setDraft({});
      setConflict(false);
      if (edit) {
        useToasts.getState().show({
          id: "paper-" + result.version, title: "Saved",
          body: edit.listings ? "Price changes go through listing review." : "Your settings apply to new orders.",
        });
      }
      return true;
    } catch (error) {
      if (!current()) return false;
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
        setRow(null);
        setDraft({});
        setConflict(false);
        setMessage("Paper and prices isn’t available for this account.");
        void useSession.getState().refresh();
      } else if (error instanceof ApiError && error.status === 409) {
        setConflict(true);
        setMessage(apiErrorCode(error) === "paper_listing_read_only"
          ? "This listing can’t be edited here. Reload and check Add products."
          : "Someone changed these settings. Reload the latest prices before editing again.");
      } else if (edit) {
        setMessage(apiErrorCode(error) === "invalid_paper_prices"
          ? "Check the sizes and rates. Use Add products for prices that share a box."
          : addProductsRefusal(error)?.message ?? "Couldn’t confirm the save. Check your connection and try again.");
      } else {
        setMessage("Couldn’t load paper and prices. Check your connection and try again.");
      }
      return false;
    } finally {
      pending.current = false;
      if (current()) setBusy(false);
    }
  }, [current, editor, shopId]);

  useFocusEffect(useCallback(() => {
    if (refreshOnReturn.current) {
      refreshOnReturn.current = false;
      void run();
    }
  }, [run]));
  useLiveRefresh(["catalog", "services", "identity"], () => {
    if (!Object.keys(draft).length && !conflict && !exit) return run();
  });

  const change = useCallback((key: string, value: Draft[string]) => {
    if (!pending.current && current() && !conflict) {
      setMessage("");
      setDraft(previous => ({ ...previous, [key]: value }));
    }
  }, [current, conflict]);

  useEffect(() => {
    if (service || !row?.canEdit || !row.needsPrinterWidth || prompted.current) return;
    prompted.current = true;
    void askPick({
      title: "Widest paper your printer takes",
      body: "Pick a width for plans, then tap Save. Wider sizes stay priced but won’t match.",
      options: printerWidths.map(n => ({ value: String(n), label: n + " in" })),
      selected: null, cancelLabel: "Later",
    }).then(choice => { if (choice) change("width", Number(choice)); });
  }, [service, row, change]);

  let result: ReturnType<typeof buildPaperPatch> = { patch: null, removed: 0 };
  let problem = "";
  let blocked: ProtectedPrice | undefined;
  try {
    if (row) result = buildPaperPatch(row, draft);
  } catch (error) {
    if (error instanceof ProtectedPrice) blocked = error;
    problem = error instanceof Error ? error.message : "Check your prices.";
  }
  const dirty = !!result.patch || !!problem;
  usePreventRemove((dirty || busy && !!row) && !exit, ({ data }) => {
    if (pending.current) return;
    void askConfirm({
      question: "Discard your changes?", consequence: "Your saved settings will stay as they are.",
      confirmLabel: "Discard", cancelLabel: "Keep editing", destructive: true,
    }).then(ok => {
      if (ok && current()) setExit(() => () => navigation.dispatch(data.action));
    });
  });

  // Let the native back guard stand down before dispatching the removal.
  // Express can take focus while a PATCH or confirmation is in flight.
  useFocusEffect(useCallback(() => {
    if (!exit) return;
    const timer = setTimeout(() => {
      if (!current() || !navigation.isFocused()) return;
      exit();
    }, 0);
    return () => clearTimeout(timer);
  }, [exit, current, navigation]));

  function back() {
    if (router.canGoBack()) router.back();
    else if (service) router.replace(overview);
    else router.replace("/account");
  }

  async function save() {
    if (problem || conflict || pending.current) return;
    if (!await confirmRemoval()) return;
    if (!result.patch || await run(result.patch)) {
      setExit(() => checklist ? () => router.dismissTo("/(tabs)/home") : back);
    }
  }

  function confirmRemoval() {
    return !result.removed || askConfirm({
      question: "Remove saved prices?", consequence: "Cleared boxes will lose their prices. Switch a size off instead to keep its rates.",
      confirmLabel: "Remove prices", cancelLabel: "Keep editing", destructive: true,
    });
  }

  async function open(href: Href) {
    if (conflict || pending.current || problem) return;
    if (result.patch) {
      const agreed = result.removed ? await confirmRemoval() : await askConfirm({
        question: "Save your changes first?", consequence: "Save these settings before moving on.",
        confirmLabel: "Save and continue", cancelLabel: "Keep editing",
      });
      if (!agreed || !await run(result.patch)) return;
    }
    const proceed = () => {
      refreshOnReturn.current = true;
      if (checklist && typeof href === "string" && href.startsWith("/paper-prices/")) {
        router.push((href + "?checklist=1") as Href);
      } else router.push(href);
    };
    if (!current()) return;
    if (navigation.isFocused()) proceed();
    else setExit(() => () => { setExit(null); proceed(); });
  }

  return { row, draft, change, busy, conflict, blocked, checklist, invalid: !!problem, message: message || problem, back, open, save, reload: () => run() };
}
