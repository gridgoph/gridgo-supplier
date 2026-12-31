import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { router, useNavigation, useRoute } from "expo-router";
import { StackActions, usePreventRemove, type NavigationProp } from "expo-router/react-navigation";
import { Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BusyOverlay } from "@/components/BusyOverlay";
import { ErrorNotice } from "@/components/ErrorNotice";
import { FormScrollView } from "@/components/FormScrollView";
import { SecondaryButton } from "@/components/SecondaryButton";
import { ApiError, apiErrorCode } from "@/lib/apiErrors";
import {
  productChoices,
  productError,
  type Choices,
  type PaperDestination,
  type Product,
} from "@/lib/previewProducts";
import { activeShopId } from "@/lib/shopContext";
import { editForm, type Form } from "@/lib/productForm";
import { productPreviewOwner, useSession } from "@/store/session";
import { askConfirm } from "@/store/sheets";
import { getAcceptedFileFormats, previewProducts } from "@/lib/api";

function refused(error: unknown): error is ApiError {
  return error instanceof ApiError && [401, 403, 404].includes(error.status);
}

function useVisitState(owner: string, deny: (denied: boolean) => void) {
  const [items, setItems] = useState<Product[]>();
  const [choices, setChoices] = useState<Choices>();
  const [row, setRow] = useState<Product>();
  const [form, edit] = useState<Form>();
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  // The form as last opened or saved. Undoing an edit is not a change to save.
  const formRef = useRef<Form | undefined>(undefined);
  const savedRef = useRef<Form | undefined>(undefined);
  const mark = useCallback((value: boolean) => {
    if (!value) savedRef.current = formRef.current;
    dirtyRef.current = value;
    setDirty(value);
  }, []);
  /** The open product, when the board confirms GRIDGO no longer has it. */
  const [missing, setMissing] = useState<string>();
  const [newProducts, setNewProducts] = useState<string[]>([]);
  const [batch, queue] = useState<Product[]>([]);
  const [sent, record] = useState<Product[]>([]);
  const [message, note] = useState("");
  const [stale, conflict] = useState(false);
  const confirmedRef = useRef(false);
  // The request GRIDGO is carrying out. Every step waits for it, so a reply
  // cannot be missed and a second press on another step cannot repeat it.
  const writingRef = useRef(false);
  const [writing, setWriting] = useState("");
  const rowRef = useRef<Product | undefined>(undefined);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const current = useCallback(
    () => mounted.current && productPreviewOwner(useSession.getState()) === owner,
    [owner],
  );
  // True when the refusal is already on screen. GRIDGO also answers 404 for one
  // deleted product, so only the board itself settles whether access is lost.
  const handleDenial = useCallback(
    async (error: unknown, { board = false, id }: { board?: boolean; id?: string } = {}) => {
      if (!refused(error)) return false;
      if (error.status === 404 && !board && current()) {
        try {
          const rows = await previewProducts.list();
          if (!current()) return true;
          setItems(rows);
          if (!id || rows.some((item) => item.id === id)) return false;
          setMissing(id);
          return true;
        } catch (e) {
          // Offline: nothing proves access was lost, so keep the work on screen.
          if (!refused(e)) return false;
        }
      }
      if (current()) {
        // Invalidate outstanding callbacks immediately, even while /me is offline.
        mounted.current = false;
        deny(true);
        void useSession.getState().refresh();
      }
      return true;
    },
    [current, deny],
  );
  const start = useCallback((p?: Product) => {
    rowRef.current = p;
    setRow(p);
    setMissing(undefined);
    formRef.current = p ? editForm(p.draft) : undefined;
    edit(formRef.current);
    mark(false);
    confirmedRef.current = false;
  }, [mark]);
  const update = useCallback((change: Partial<Form>) => {
    if (!formRef.current) return;
    formRef.current = { ...formRef.current, ...change };
    edit(formRef.current);
    mark(JSON.stringify(formRef.current) !== JSON.stringify(savedRef.current));
  }, [mark]);
  const remember = useCallback((p: Product) => {
    rowRef.current = p;
    setRow(p);
    setItems((rows) => rows?.map((item) => (item.id === p.id ? p : item)));
  }, []);
  /**
   * Take GRIDGO's reply to a save or submit of `from`, whichever step is showing.
   * Edits made since `sent` stay unsaved. A product opened since is left alone.
   */
  const adopt = useCallback((from: Product, saved: Product, sent: Form) => {
    if (rowRef.current?.id !== from.id) {
      setItems((rows) => rows?.map((item) => (item.id === saved.id ? saved : item)));
      return;
    }
    const same = JSON.stringify(formRef.current) === JSON.stringify(sent);
    // Discarded meanwhile: the form went back to the version before this save.
    if (!same && !dirtyRef.current) start(saved);
    remember(saved);
    if (same) mark(false);
    else if (dirtyRef.current) savedRef.current = sent;
  }, [mark, remember, start]);
  return {
    stale,
    conflict,
    gone: !!row && missing === row.id,
    items,
    setItems,
    choices,
    setChoices,
    row,
    form,
    dirty,
    dirtyRef,
    mark,
    newProducts,
    setNewProducts,
    batch,
    queue,
    sent,
    record,
    message,
    note,
    confirmedRef,
    handleDenial,
    current,
    start,
    update,
    remember,
    adopt,
    rowRef,
    writing,
    setWriting,
    writingRef,
  };
}
const Visit = createContext<ReturnType<typeof useVisitState> | null>(null);
export function ProductVisit({ owner, children }: { owner: string; children: ReactNode }) {
  const [denied, deny] = useState(false);
  if (denied)
    return (
      <View className="gg-screen items-center justify-center gap-4 p-5">
        <Text accessibilityRole="alert" className="text-center text-body-lg text-text-primary">
          Products are unavailable for this account.
        </Text>
        <SecondaryButton label="Return to My shop" onPress={() => router.dismissTo("/account")} />
      </View>
    );
  // Unmount the full private subtree on refusal, including blurred screens,
  // saved rows, photos, pending selections and unsaved form inputs.
  return (
    <ActiveVisit owner={owner} deny={deny}>
      {children}
    </ActiveVisit>
  );
}

function ActiveVisit({
  owner,
  deny,
  children,
}: {
  owner: string;
  deny: (denied: boolean) => void;
  children: ReactNode;
}) {
  const visit = useVisitState(owner, deny);
  return <Visit.Provider value={visit}>{children}</Visit.Provider>;
}

export function useProductDenial() {
  return useContext(Visit)!.handleDenial;
}

type Page =
  | "pick"
  | "detail"
  | "copy"
  | "prices"
  | "choices"
  | "files"
  | "photos"
  | "time"
  | "preview"
  | "approved"
  | "waiting"
  | "result";
export function useProductPage() {
  const visit = useContext(Visit)!;
  const { stale, conflict, current: sameVisit, writing, setWriting, writingRef } = visit;
  const navigation = useNavigation<NavigationProp<Record<Page | "index", undefined>>>();
  const { key } = useRoute();
  const [running, working] = useState("");
  // A question shows neither: nothing has started until the owner answers it.
  const busy = running || writing;
  const [error, fail] = useState("");

  // The label of the action in progress. It blocks a second press, also while
  // a question of that action is open and nothing is shown as busy.
  const locked = useRef("");
  const current = useCallback(() => {
    if (!sameVisit()) return false;
    const state = navigation.getState();
    return state?.routes[state.index]?.key === key;
  }, [sameVisit, key, navigation]);
  // Header, hardware and swipe Back wait for a write; its time limit still ends
  // it. Reads and questions never block Back, and neither does lost access.
  usePreventRemove(!!writing, ({ data }) => {
    if (!sameVisit()) navigation.dispatch(data.action);
  });
  const wrote = useRef(false);
  /** Send one change. Await released before leaving the step with finish. */
  async function commit<T>(label: string, request: () => Promise<T>) {
    wrote.current = true;
    writingRef.current = true;
    setWriting(label);
    try {
      return await request();
    } finally {
      writingRef.current = false;
      setWriting("");
    }
  }
  /** Let the guard above stand down, or it would hold finish as well. */
  const released = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  const run = async (label: string, work: () => Promise<void>) => {
    if (!current() || locked.current || writingRef.current) return;
    const id = visit.row?.id;
    locked.current = label;
    wrote.current = false;
    working(label);
    fail("");
    visit.note("");
    try {
      await work();
    } catch (e) {
      if (!(await visit.handleDenial(e, { id })) && sameVisit()) {
        if (current()) fail(productError(e));
        // Back landed just before the write began. Say so on the step showing now.
        else if (wrote.current) visit.note(productError(e));
        // Saving a conflicted edit as a new draft can fail. The conflict remains.
        if (apiErrorCode(e) === "product_stale" && (current() || (wrote.current && visit.rowRef.current?.id === id)))
          conflict(true);
      }
    } finally {
      locked.current = "";
      working("");
    }
  };
  /** Ask during an action. Its busy label waits until the owner says to go on. */
  async function ask(request: Parameters<typeof askConfirm>[0]) {
    working("");
    const yes = await askConfirm(request);
    if (yes) working(locked.current);
    return yes;
  }
  // Target the product navigator, including after an async write. An incoming
  // offer or call above this stack must never become the target of a pop.
  function push(name: Page) {
    if (!current()) return;
    // "Resumed" or "Hidden" describes this visit to the page, not the next edit.
    visit.note("");
    navigation.dispatch({ ...StackActions.push(name), target: navigation.getState().key });
  }
  function finish(name?: "prices" | "result") {
    if (!current()) return;
    const state = navigation.getState();
    const board = {
      name: "index" as const,
      key: state.routes[0]?.name === "index" ? state.routes[0].key : undefined,
    };
    navigation.reset({ index: name ? 1 : 0, routes: name ? [board, { name }] : [board] });
  }
  const check = useCallback((item: Product) => {
    if (item.supplierId !== activeShopId(useSession.getState().user)) throw new Error("Shop changed");
    return item;
  }, []);
  function openProduct(p: Product) {
    if (!current()) return;
    if (p.paperDestination) return openPaper(p.paperDestination);
    void run("Opening product", async () => {
      const [options, formats] = await Promise.all([previewProducts.options(), getAcceptedFileFormats()]);
      if (!current()) return;
      if (!formats.length) return fail("File types are unavailable. Try again.");
      visit.setChoices(productChoices(options, formats));
      visit.note("");
      visit.start(check(p));
      push(p.status === "draft" && !p.approved ? "prices" : "detail");
    });
  }
  // Drop an earlier read only once the change lands. A cancelled pause keeps it.
  function toggle(p: Product, invalidateRead?: () => void) {
    if (p.paperDestination && p.paused) return;
    void run("Updating visibility", async () => {
      if (
        !p.paused &&
        !(await ask({
          question: "Pause " + p.draft.name + "?",
          consequence: "Clients cannot order it until you resume. Prices and open orders stay.",
          confirmLabel: "Pause product",
          cancelLabel: "Keep offering",
        }))
      )
        return;
      if (!current()) return;
      const next = check(await commit("Updating visibility", () => previewProducts.visibility(p, !p.paused)));
      // GRIDGO has changed it. Keep its version even if Back left this step first.
      if (!sameVisit()) return;
      invalidateRead?.();
      if (visit.rowRef.current?.id === p.id) visit.remember(next);
      else visit.setItems((rows) => rows?.map((item) => (item.id === next.id ? next : item)));
      visit.note(next.paused ? "Hidden. Your prices are saved." : "Resumed. Your prices are unchanged.");
    });
  }
  function remove(p: Product, invalidateList?: () => void) {
    void run("Deleting product", async () => {
      const yes = await ask({
        question: "Delete " + (p.draft.name || "this draft") + "?",
        consequence: p.paperDestination
          ? "Only the old product will be removed. Paper prices and open orders stay. This cannot be undone."
          : "The product, prices and photos will be removed. Open orders stay. This cannot be undone.",
        confirmLabel: "Delete product",
        cancelLabel: "Keep product",
        destructive: true,
      });
      if (!yes || !current()) return;
      await commit("Deleting product", () => previewProducts.remove(p));
      if (!current()) return;
      invalidateList?.();
      visit.setItems((rows) => rows?.filter((r) => r.id !== p.id));
      visit.note("Product deleted. Open orders stay.");
      visit.mark(false);
      if (!p.paperDestination) setTimeout(() => finish(), 0);
    });
  }
  return {
    ...visit,
    navigation,
    current,
    /** Same owner and shop, whichever step is showing. */
    sameVisit,
    check,
    push,
    finish,
    run,
    ask,
    commit,
    released,
    busy,
    error,
    fail,
    stale,
    conflict,
    openProduct,
    toggle,
    remove,
  };
}

export function openPaper(service: PaperDestination) {
  router.push({ pathname: "/paper-prices/[service]", params: { service } });
}
export function services(category?: string) {
  if (category) router.push({ pathname: "/services/[category]", params: { category } });
  else router.push("/services");
}

export function PageShell({
  page,
  children,
  footer,
  retry,
  recover,
}: {
  page: ReturnType<typeof useProductPage>;
  children: ReactNode;
  footer?: ReactNode;
  retry?: () => void;
  /** Saves work from a deleted or conflicted product, offered above Reopen Products. */
  recover?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { busy, error, stale, gone, message } = page;
  async function reopen() {
    if (
      (page.dirty || (gone && recover)) &&
      !(await askConfirm({
        question: "Leave without your changes?",
        consequence: "The changes on this screen are not saved. Keep editing if you want to copy them first.",
        confirmLabel: "Leave without them",
        cancelLabel: "Keep editing",
        destructive: true,
      }))
    )
      return;
    if (!page.current()) return;
    page.conflict(false);
    page.start();
    // Let the editor's removal guard stand down before resetting the stack.
    setTimeout(() => {
      if (page.navigation.getState().index === 0 && retry) retry();
      else page.finish();
    }, 0);
  }
  return (
    <View className="gg-screen gg-product-contrast">
      <FormScrollView bottomOffset={160}>
        <View className="w-full self-center gap-4 p-4" style={{ maxWidth: 680 }}>
          {message ? (
            <Text accessibilityLiveRegion="polite" className="text-body text-text-primary">
              {message}
            </Text>
          ) : null}
          {children}
        </View>
      </FormScrollView>
      {error || footer || stale || gone ? (
        <View
          className="border-t border-outline bg-surface"
          style={{ paddingBottom: Math.max(12, insets.bottom) }}
        >
          <View className="w-full self-center gap-2 px-4 pt-3" style={{ maxWidth: 680 }}>
            {gone ? (
              <ErrorNotice
                announce
                message="This product is no longer in Products. It may have been deleted on another phone."
              />
            ) : null}
            {error ? <ErrorNotice announce message={error} onRetry={gone || stale ? undefined : retry} /> : null}
            {stale || gone ? recover : null}
            {stale || gone ? (
              <SecondaryButton label="Reopen Products" onPress={() => void reopen()} />
            ) : (
              footer
            )}
          </View>
        </View>
      ) : null}
      <BusyOverlay visible={!!busy} label={busy} />
    </View>
  );
}
