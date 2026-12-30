import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { router, useNavigation, useRoute } from "expo-router";
import { StackActions, type NavigationProp } from "expo-router/react-navigation";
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

function useVisitState(owner: string, deny: (denied: boolean) => void) {
  const [items, setItems] = useState<Product[]>();
  const [choices, setChoices] = useState<Choices>();
  const [row, setRow] = useState<Product>();
  const [form, edit] = useState<Form>();
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  const mark = useCallback((value: boolean) => {
    dirtyRef.current = value;
    setDirty(value);
  }, []);
  const [newProducts, setNewProducts] = useState<string[]>([]);
  const [batch, queue] = useState<Product[]>([]);
  const [sent, record] = useState<Product[]>([]);
  const [message, note] = useState("");
  const [stale, conflict] = useState(false);
  const confirmedRef = useRef(false);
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
  const handleDenial = useCallback(
    (error: unknown) => {
      if (!(error instanceof ApiError) || ![401, 403, 404].includes(error.status)) return false;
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
    setRow(p);
    edit(p ? editForm(p.draft) : undefined);
    mark(false);
    confirmedRef.current = false;
  }, [mark]);
  const update = useCallback((change: Partial<Form>) => {
    edit((f) => f && { ...f, ...change });
    mark(true);
  }, [mark]);
  const remember = useCallback((p: Product) => {
    setRow(p);
    setItems((rows) => rows?.map((item) => (item.id === p.id ? p : item)));
  }, []);
  return {
    stale,
    conflict,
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
  const { stale, conflict, current: sameVisit } = visit;
  const navigation = useNavigation<NavigationProp<Record<Page | "index", undefined>>>();
  const { key } = useRoute();
  const [busy, working] = useState("");
  const [error, fail] = useState("");

  const locked = useRef(false);
  const current = useCallback(() => {
    if (!sameVisit()) return false;
    const state = navigation.getState();
    return state?.routes[state.index]?.key === key;
  }, [sameVisit, key, navigation]);
  const run = async (label: string, work: () => Promise<void>) => {
    if (!current() || locked.current) return;
    locked.current = true;
    working(label);
    fail("");
    try {
      await work();
    } catch (e) {
      if (!visit.handleDenial(e) && current()) {
        fail(productError(e));
        conflict(apiErrorCode(e) === "product_stale");
      }
    } finally {
      locked.current = false;
      working("");
    }
  };
  // Target the product navigator, including after an async write. An incoming
  // offer or call above this stack must never become the target of a pop.
  function push(name: Page) {
    if (current()) navigation.dispatch({ ...StackActions.push(name), target: navigation.getState().key });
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
  function toggle(p: Product) {
    if (p.paperDestination && p.paused) return;
    void run("Updating visibility", async () => {
      if (
        !p.paused &&
        !(await askConfirm({
          question: "Pause " + p.draft.name + "?",
          consequence: "Clients cannot order it until you resume. Prices and open orders stay.",
          confirmLabel: "Pause product",
          cancelLabel: "Keep offering",
        }))
      )
        return;
      if (!current()) return;
      const next = check(await previewProducts.visibility(p, !p.paused));
      if (current()) {
        visit.remember(next);
        visit.note(next.paused ? "Hidden. Your prices are saved." : "Resumed. Your prices are unchanged.");
      }
    });
  }
  function remove(p: Product, invalidateList?: () => void) {
    void run("Deleting product", async () => {
      const yes = await askConfirm({
        question: "Delete " + (p.draft.name || "this draft") + "?",
        consequence: p.paperDestination
          ? "Only the old product will be removed. Paper prices and open orders stay. This cannot be undone."
          : "The product, prices and photos will be removed. Open orders stay. This cannot be undone.",
        confirmLabel: "Delete product",
        cancelLabel: "Keep product",
        destructive: true,
      });
      if (!yes || !current()) return;
      await previewProducts.remove(p);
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
    check,
    push,
    finish,
    run,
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
}: {
  page: ReturnType<typeof useProductPage>;
  children: ReactNode;
  footer?: ReactNode;
  retry?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { busy, error, stale, message } = page;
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
      {error || footer || stale ? (
        <View
          className="border-t border-outline bg-surface"
          style={{ paddingBottom: Math.max(12, insets.bottom) }}
        >
          <View className="w-full self-center gap-2 px-4 pt-3" style={{ maxWidth: 680 }}>
            {error ? <ErrorNotice announce message={error} onRetry={retry} /> : null}
            {stale ? (
              <SecondaryButton
                label="Reopen Products"
                onPress={() => {
                  page.conflict(false);
                  page.start();
                  if (page.navigation.getState().index === 0 && retry) retry();
                  else page.finish();
                }}
              />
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
