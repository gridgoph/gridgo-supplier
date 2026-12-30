import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { Stack, router } from "expo-router";
import { Text } from "react-native";
import { Asset } from "expo-asset";
import { getInfoAsync } from "expo-file-system/legacy";
import { uploadFile } from "@/lib/files";
import { images } from "@/constants/images";
import * as api from "@/lib/api";
import { ApiError } from "@/lib/apiErrors";
import type { PricePreview, Product, ProductDraft } from "@/lib/previewProducts";
import { starter } from "@/lib/productForm";
import { productPreviewOwner, useSession } from "@/store/session";
import { PUBLISHED_FILE_FORMATS } from "@/data/fileFormats";
import { askConfirm, askPick } from "@/store/sheets";

import { paper as paperSettings } from "@/test/fixtures/paperPrices";
import PaperService from "../paper-prices/[service]";
import ProductLayout from "../preview-products/_layout";
import ProductIndex from "../preview-products/index";
import ProductPrices from "../preview-products/prices";
import ProductDetail from "../preview-products/detail";
import ProductCopy from "../preview-products/copy";
import ProductResult from "../preview-products/result";
import ProductPick from "../preview-products/pick";
import ProductChoices from "../preview-products/choices";
import ProductFiles from "../preview-products/files";
import ProductTime from "../preview-products/time";
import ProductPreview from "../preview-products/preview";
import ProductPhotos from "../preview-products/photos";
import ProductApproved from "../preview-products/approved";
import ProductWaiting from "../preview-products/waiting";

jest.mock("standard-navigation", () => ({}), { virtual: true });
function renderProducts() {
  return renderRouter(
    {
      _layout: () => <Stack />,
      "services/[category]": () => <Text>Service declaration</Text>,
      "services/index": () => <Text>Service list</Text>,
      "shop-hours": () => <Text>Shop hours settings</Text>,
      account: () => <Text>My shop</Text>,
      "express-offer": () => <Text>Incoming offer</Text>,
      "paper-prices/[service]": PaperService,
      "preview-products/_layout": ProductLayout,
      "preview-products/index": ProductIndex,
      "preview-products/prices": ProductPrices,
      "preview-products/detail": ProductDetail,
      "preview-products/copy": ProductCopy,
      "preview-products/result": ProductResult,
      "preview-products/pick": ProductPick,
      "preview-products/choices": ProductChoices,
      "preview-products/files": ProductFiles,
      "preview-products/time": ProductTime,
      "preview-products/preview": ProductPreview,
      "preview-products/photos": ProductPhotos,
      "preview-products/approved": ProductApproved,
      "preview-products/waiting": ProductWaiting,
    },
    { initialUrl: "/preview-products" },
  );
}
jest.mock("@/lib/files", () => ({ ...jest.requireActual("@/lib/files"), uploadFile: jest.fn() }));
jest.mock("expo-file-system/legacy", () => ({ getInfoAsync: jest.fn() }));
jest.mock("@/components/Skeleton", () => ({ SkeletonBlock: () => null }));
jest.mock("@/components/SamplePhoto", () => ({ SamplePhoto: () => null }));
jest.mock("@/store/sheets", () => ({ askConfirm: jest.fn(), askPick: jest.fn() }));
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getAcceptedFileFormats: jest.fn(),
  getPaperPrices: jest.fn(),
  previewProducts: {
    list: jest.fn(),
    get: jest.fn(),
    options: jest.fn(),
    pricePreview: jest.fn(),
    save: jest.fn(),
    create: jest.fn(),
    preview: jest.fn(),
    submit: jest.fn(),
    copy: jest.fn(),
    visibility: jest.fn(),
    remove: jest.fn(),
  },
}));
const owner: api.User = {
  id: "shop",
  name: "",
  email: "",
  role: "supplier",
  verificationStatus: "approved",
  designPreview: { enabled: true, minimumBuilds: { android: 0, ios: 0 } },
};
const line = { id: "line", categoryCode: "art", name: "Art", state: "live", dayMinutes: 480 };
const options = {
  services: [{ ...line, usable: true, expressAskPriceOnly: false }],
  categories: [{ code: "art", name: "Art", supplierServiceIds: ["line"] }],
  productTypes: [
    {
      name: "Drinkware",
      categoryCode: "art",
      code: "drinkware",
      examples: ["Mugs"],
      imageUrl: null,
      supplierServiceIds: ["line"],
      usable: true,
      paperDestination: null,
    },
  ],
};
const draft: ProductDraft = {
  ...starter(null, line, "Cards"),
  description: "Printed",
  photoFileIds: ["cover"],
  formatCodes: ["pdf"],
  pricing: { mode: "job", priceMinor: 1234 },
  productionTime: { mode: "days", minDays: 1, maxDays: 1 },
};
const row: Product = {
  submitAction: "review",
  paperDestination: null,
  priceComparison: { approved: null, draft: null },
  id: "p",
  supplierId: "shop",
  version: 3,
  draft,
  approved: draft,
  approvedVersion: 1,
  paused: false,
  status: "needs_revision",
  reason: "Clarify the size",
  photos: [{ fileId: "cover" }],
};
const apiRows = jest.mocked(api.previewProducts);
const press = async (label: string) =>
  fireEvent.press(screen.queryByLabelText(label) ?? (await screen.findByText(label)));
beforeEach(() => {
  jest.clearAllMocks();
  useSession.setState({ user: owner, identity: { kind: "supplier" }, authSource: "clerk", loading: false });
  apiRows.options.mockResolvedValue(options);
  jest.mocked(api.getPaperPrices).mockResolvedValue(paperSettings);
  apiRows.pricePreview.mockResolvedValue({
    item: {
      pricing: { mode: "job", clientPriceMinor: 1700 },
      groups: [],
      requiredExtraMinor: 0,
      clientFromPriceMinor: 1700,
    },
    quote: { priceMinor: 1234, clientItemSubtotalMinor: 1700 },
  });
  (api.getAcceptedFileFormats as jest.Mock).mockResolvedValue(PUBLISHED_FILE_FORMATS);
  jest.mocked(askConfirm).mockResolvedValue(true);
  apiRows.list.mockResolvedValue([row]);
  apiRows.get.mockRejectedValue(new Error("skip"));
});
afterEach(() => {
  jest.useRealTimers();
  useSession.getState().clearClerkIdentity();
});
it("denies workers, non-testers and managers and drops a mounted board on account change", async () => {
  const state = useSession.getState();
  for (const user of [
    { ...owner, shopRole: "manager" as const },
    { ...owner, shopRole: "staff" as const },
    { ...owner, designPreview: undefined },
    { ...owner, shopId: "another-shop" },
    { ...owner, worker: { pinStaffId: "pin" } } as api.User,
  ]) {
    expect(productPreviewOwner({ ...state, user })).toBeNull();
  }
  const view = await renderProducts();
  expect(await screen.findByText("Clarify the size")).toBeTruthy();
  await act(async () => useSession.setState({ user: { ...owner, shopRole: "manager" } }));
  expect(screen.queryByText("Cards")).toBeNull();
  await view.unmount();
});
it("saves and previews a correction, retries submit with the saved version", async () => {
  apiRows.preview.mockResolvedValue({
    item: {
      name: "Cards",
      description: "Large",
      prep: "",
      photos: [],
      formatCodes: ["pdf"],
      productionTime: draft.productionTime!,
      pricing: { mode: "job", clientPriceMinor: 1700 },
      clientFromPriceMinor: 1700,
      groups: [],
    },
    quote: { productionTime: draft.productionTime!, priceMinor: 1234, clientItemSubtotalMinor: 1700 },
  });
  const saved: Product = {
    ...row,
    draft: { ...draft, description: "Large" },
    status: "draft",
    version: 4,
    reason: null,
  };
  apiRows.save.mockResolvedValue(saved);
  apiRows.submit
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue({ ...saved, status: "pending", version: 5 });
  const view = await renderProducts();
  await press("Open Cards");
  jest.mocked(askPick).mockResolvedValueOnce("prices");
  await press("Fix and send again");
  await fireEvent.changeText(screen.getByLabelText("Description"), "Large");
  await press("Preview and send again");
  expect(await screen.findByText("Total ₱17")).toBeTruthy();
  expect(apiRows.save).not.toHaveBeenCalled();
  await press("Save and review changes");
  expect(await screen.findByText("What changed")).toBeTruthy();
  await act(async () => {
    jest.advanceTimersByTime(300);
  });
  await press("Send for review");
  expect(await screen.findByText(/Could not reach/)).toBeTruthy();
  await press("Send for review");
  expect(await screen.findByText("Sent to GRIDGO")).toBeTruthy();
  expect(apiRows.save).toHaveBeenCalledTimes(1);
  expect(apiRows.save).toHaveBeenCalledWith(row, saved.draft);
  expect(apiRows.submit).toHaveBeenNthCalledWith(2, saved);
  await view.unmount();
});
it("pauses, resumes, then copies to a separate draft without replacing prices", async () => {
  const paused = { ...row, paused: true, version: 4 };
  apiRows.visibility.mockResolvedValueOnce(paused).mockResolvedValueOnce({ ...row, version: 5 });
  apiRows.copy.mockResolvedValue({
    ...row,
    id: "copy",
    version: 1,
    status: "draft",
    approved: null,
    draft: { ...draft, name: "More cards" },
  });
  const view = await renderProducts();
  await press("Open Cards");
  await press("Pause product");
  await press("Resume product");
  expect(apiRows.visibility).toHaveBeenCalledWith(paused, false);
  await press("Copy product");
  await fireEvent.changeText(screen.getByLabelText("New product name"), "Cards");
  await press("Make a copy");
  expect(apiRows.copy).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByLabelText("New product name"), "More cards");
  await press("Make a copy");
  expect(await screen.findByDisplayValue("12.34")).toBeTruthy();
  expect(apiRows.copy).toHaveBeenCalledWith({ ...row, version: 5 }, "More cards");
  expect(apiRows.save).not.toHaveBeenCalled();
  await view.unmount();
});
it("creates each selection once, names a custom draft and saves partial input", async () => {
  apiRows.list.mockResolvedValue([]);
  apiRows.create.mockImplementation(async (d) => ({
    ...row,
    id: d.subcategoryCode ?? "custom",
    draft: d,
    status: "draft",
    approved: null,
    reason: null,
    version: 1,
  }));
  apiRows.save.mockResolvedValue(row);
  const view = await renderProducts();
  await press("Add a product");
  await press("Something else");
  await press("Drinkware");
  await press("Set prices for 2 products");
  await fireEvent.changeText(await screen.findByLabelText("Product name"), "Desk stand");
  await press("Art");
  await press("Save draft and exit");
  await waitFor(() =>
    expect(apiRows.save).toHaveBeenCalledWith(
      expect.objectContaining({ version: 1 }),
      expect.objectContaining({
        name: "Desk stand",
        supplierServiceId: "line",
        custom: true,
        photoFileIds: [],
      }),
    ),
  );
  expect(apiRows.create).toHaveBeenCalledTimes(2);
  expect(apiRows.submit).not.toHaveBeenCalled();
  await view.unmount();
});

it("keeps review intact on cancel and refuses to overwrite a stale version", async () => {
  apiRows.list.mockResolvedValue([{ ...row, status: "pending", reason: null }]);
  jest.mocked(askConfirm).mockResolvedValueOnce(false);
  apiRows.save.mockRejectedValueOnce(new api.ApiError(409, { error: "product_stale" }));
  const view = await renderProducts();
  await press("Open Cards");
  await press("Edit product");
  await fireEvent.changeText(screen.getByLabelText("Description"), "Updated");
  await press("Save draft and exit");
  expect(apiRows.save).not.toHaveBeenCalled();
  await press("Save draft and exit");
  expect(await screen.findByText(/Someone changed this product/)).toBeTruthy();
  expect(screen.queryByText("Save draft and exit")).toBeNull();
  await press("Reopen Products");
  expect(await screen.findByText("Pending review 1")).toBeTruthy();
  expect(apiRows.submit).not.toHaveBeenCalled();
  await view.unmount();
});

it("updates the client total from the server when quantity changes, without editing the listing", async () => {
  const priced: ProductDraft = { ...draft, pricing: { mode: "pack", packQty: 6, priceMinor: 1200 } };
  apiRows.list.mockResolvedValue([{ ...row, approved: priced }]);
  apiRows.preview.mockImplementation(async (input, selection) => ({
    item: {
      name: input.name,
      description: input.description,
      prep: "",
      photos: [],
      formatCodes: ["pdf"],
      productionTime: input.productionTime!,
      pricing: { mode: "pack", packQty: 6, clientPriceMinor: 1800 },
      clientFromPriceMinor: 1800,
      groups: [],
    },
    quote: {
      productionTime: input.productionTime!,
      priceMinor: 1200 * selection.quantity,
      clientItemSubtotalMinor: selection.quantity === 1 ? 1800 : 3575,
    },
  }));
  const view = await renderProducts();
  await press("Open Cards");
  await press("View approved version");
  expect(await screen.findByText("Total ₱18")).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText("Quantity"), "2");
  expect(await screen.findByText("Total ₱35.75")).toBeTruthy();
  expect(apiRows.preview).toHaveBeenLastCalledWith(priced, expect.objectContaining({ quantity: 2 }));
  expect(apiRows.save).not.toHaveBeenCalled();
  await view.unmount();
});

it("keeps only the chosen photos in cover order when saving a draft", async () => {
  const original = { ...row, draft: { ...draft, photoFileIds: ["cover", "next", "third"] } };
  const edited = { ...draft, photoFileIds: ["next", "third"] };
  apiRows.list.mockResolvedValue([original]);
  apiRows.save.mockResolvedValue({ ...row, draft: edited, version: 4 });
  const view = await renderProducts();
  await press("Open Cards");
  await press("Photos");
  await press("Move photo 2 up");
  await press("Remove photo 2");
  await press("Save draft and exit");
  await waitFor(() => expect(apiRows.save).toHaveBeenCalledWith(original, edited));
  await view.unmount();
});

const back = async () =>
  act(async () => {
    router.back();
  });
const tick = async () =>
  act(async () => {
    jest.advanceTimersByTime(350);
  });

it("uses actual native stack history and discards only when leaving the edit", async () => {
  const view = renderProducts();
  await view;
  await press("Open Cards");
  await press("Photos");
  expect(view.getPathname()).toBe("/preview-products/photos");
  await back();
  expect(view.getPathname()).toBe("/preview-products/detail");
  await press("Files accepted");
  expect(view.getPathname()).toBe("/preview-products/files");
  await back();
  expect(view.getPathname()).toBe("/preview-products/detail");
  jest.mocked(askPick).mockResolvedValueOnce("prices");
  await press("Fix and send again");
  await fireEvent.changeText(screen.getByLabelText("Product name"), "Discard me");
  await press("Choices and extras");
  await back();
  expect(view.getPathname()).toBe("/preview-products/prices");
  expect(screen.getByDisplayValue("Discard me")).toBeTruthy();
  expect(askConfirm).not.toHaveBeenCalled();
  await back();
  await tick();
  expect(view.getPathname()).toBe("/preview-products/detail");
  await press("Prices and options");
  expect(screen.getByDisplayValue("Cards")).toBeTruthy();
  expect(apiRows.save).not.toHaveBeenCalled();
  await (await view).unmount();
});

it("keeps unfinished edits when a direct preview link skips validation", async () => {
  const view = await renderProducts();
  await press("Open Cards");
  await press("Prices and options");
  await fireEvent.changeText(screen.getByLabelText("Product name"), "");
  await act(async () => {
    router.push("/preview-products/preview");
  });
  await press("Back to edit");
  expect(screen.getByLabelText("Product name").props.value).toBe("");
  expect(apiRows.preview).not.toHaveBeenCalled();
  expect(apiRows.save).not.toHaveBeenCalled();
  await view.unmount();
});

const paper = (
  [
    ["document_printing", "Documents", "documents"],
    ["blueprint_cad_plotting", "Plans", "plans"],
    ["scan_copy", "Scan and copy", "scanCopy"],
  ] as const
).map(([code, name, paperDestination]) => ({
  ...options.productTypes[0],
  code,
  name,
  paperDestination,
  examples: [],
  usable: false,
  supplierServiceIds: [],
}));

async function checkTable(destination: NonNullable<Product["paperDestination"]>) {
  const [label, amount] = {
    documents: ["Office prints, A4, Light colour, Some colour", "7.55"],
    plans: ["Plan prints, A0 / 36×42, Whiteprint, B&W lines", "70"],
    scanCopy: ["Scanner 1 · Office prints, A4, Scan fee, Added to print", "5.50"],
  }[destination];
  expect((await screen.findByLabelText(label)).props.value).toBe(amount);
  expect(api.getPaperPrices).toHaveBeenLastCalledWith("shop");
}

it("finds Shirts outside the shop's services and refreshes the selection only on return", async () => {
  const shirts = {
    ...options.productTypes[0],
    name: "Custom apparel",
    categoryCode: "merchandise",
    code: "custom_apparel",
    examples: [],
    starter: {
      ...draft,
      name: "Shirts",
      pricing: { mode: "ask" as const },
      productionTime: draft.productionTime!,
    },
  };
  const category = { code: "merchandise", name: "Merchandise", supplierServiceIds: [] };
  apiRows.list.mockResolvedValue([]);
  apiRows.options.mockResolvedValue({
    ...options,
    categories: [...options.categories, category],
    productTypes: [...options.productTypes, { ...shirts, usable: false, supplierServiceIds: [] }, ...paper],
  });
  const view = renderProducts();
  await view;
  await press("Add a product");
  await press("Drinkware");
  await fireEvent.changeText(screen.getByLabelText("Search products"), "Shirt");
  expect(screen.getByText("Set up service ›")).toBeTruthy();
  await press("Shirts");
  expect(view.getPathname()).toBe("/services/merchandise");
  expect(apiRows.create).not.toHaveBeenCalled();
  apiRows.options.mockResolvedValue({
    services: [
      ...options.services,
      { ...options.services[0], categoryCode: category.code, id: "second", state: "draft" },
    ],
    categories: [...options.categories, { ...category, supplierServiceIds: ["second"] }],
    productTypes: [...options.productTypes, { ...shirts, supplierServiceIds: ["second"] }],
  });
  await back();
  await waitFor(() => expect(screen.queryByText("Set up service ›")).toBeNull());
  expect(screen.getByText("Set prices for 1 product")).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText("Search products"), "T-shirt");
  await press("Shirts");
  expect(screen.getByText("Set prices for 2 products")).toBeTruthy();
  expect(apiRows.create).not.toHaveBeenCalled();
  expect(apiRows.submit).not.toHaveBeenCalled();
  await (await view).unmount();
});

it("keeps paper links out of a batch and refreshes an empty shop on return from Services", async () => {
  const empty = { categories: [], services: [], productTypes: paper };
  apiRows.options.mockResolvedValue(empty);
  const view = renderProducts();
  await view;
  await press("Add a product");
  for (const t of paper) {
    await press(t.name);
    expect(view.getPathname()).toBe("/paper-prices/" + t.paperDestination);
    await checkTable(t.paperDestination);
    await back();
  }
  expect(screen.queryByText("Something else")).toBeNull();
  expect(apiRows.create).not.toHaveBeenCalled();
  await press("Services you offer");
  expect(view.getPathname()).toBe("/services");
  apiRows.options.mockResolvedValue({ ...options, productTypes: [...options.productTypes, ...paper] });
  await back();
  await fireEvent.changeText(screen.getByLabelText("Search products"), "Mugs");
  await press("Drinkware");
  await fireEvent.changeText(screen.getByLabelText("Search products"), "");
  await press("Plans");
  await back();
  expect(screen.getByText("Set prices for 1 product")).toBeTruthy();
  expect(apiRows.create).not.toHaveBeenCalled();
  await (await view).unmount();
});

it.each(paper)(
  "opens a historical $name row in the real table without copy or resume",
  async ({ paperDestination }) => {
    apiRows.list.mockResolvedValue([{ ...row, paused: true, paperDestination }]);
    const view = renderProducts();
    await view;
    expect(screen.queryByLabelText("Resume Cards")).toBeNull();
    await press("Open Cards");
    expect(view.getPathname()).toBe("/paper-prices/" + paperDestination);
    await checkTable(paperDestination);
    expect(apiRows.options).not.toHaveBeenCalled();
    expect(apiRows.copy).not.toHaveBeenCalled();
    await (await view).unmount();
  },
);

it("leaves an incoming offer on top when a draft finishes saving", async () => {
  let finish!: (p: Product) => void;
  apiRows.save.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const view = renderProducts();
  await view;
  await press("Open Cards");
  await press("Photos");
  await press("Remove photo 1");
  await press("Save draft and exit");
  await act(async () => {
    router.push("/express-offer");
  });
  await act(async () => finish({ ...row, version: 4 }));
  await tick();
  expect(view.getPathname()).toBe("/express-offer");
  await back();
  expect(view.getPathname()).toBe("/preview-products");
  await (await view).unmount();
});

it("uses a saved immediate action without promising review, preserving pause", async () => {
  const saved: Product = {
    ...row,
    submitAction: "immediate",
    status: "draft",
    reason: null,
    paused: true,
    draft: { ...draft, name: "New name" },
  };
  apiRows.list.mockResolvedValue([saved]);
  apiRows.preview.mockResolvedValue({
    item: {
      ...draft,
      name: "New name",
      pricing: { mode: "job", clientPriceMinor: 1700 },
      groups: [],
      photos: [],
      clientFromPriceMinor: 1700,
      productionTime: draft.productionTime!,
      rush: undefined,
    },
    quote: { priceMinor: 1234, clientItemSubtotalMinor: 1700, productionTime: draft.productionTime! },
  });
  apiRows.submit.mockResolvedValue({ ...saved, submitAction: null, status: "approved", version: 4 });
  const view = renderProducts();
  await view;
  await press("Open New name");
  await press("Review changes");
  await tick();
  expect(screen.getByText("Changes apply right away. This product stays hidden.")).toBeTruthy();
  expect(screen.queryByText("Send for review")).toBeNull();
  await press("Save changes");
  expect(apiRows.submit).toHaveBeenCalledWith(saved);
  expect(apiRows.save).not.toHaveBeenCalled();
  expect(view.getPathname()).toBe("/preview-products/result");
  await back();
  expect(view.getPathname()).toBe("/preview-products");
  await (await view).unmount();
});

it("prices an unfinished product, ignores an old quote and clears amounts on blank input", async () => {
  const partial: ProductDraft = {
    ...draft,
    description: "",
    formatCodes: [],
    photoFileIds: [],
    productionTime: undefined,
    pricing: { mode: "each", tiers: [{ minQty: 1, priceMinor: 1234 }] },
  };
  apiRows.list.mockResolvedValue([
    { ...row, draft: partial, status: "draft", approved: null, reason: null, submitAction: "incomplete" },
  ]);
  let old!: (result: Awaited<ReturnType<typeof api.previewProducts.pricePreview>>) => void;
  const item = {
    pricing: { mode: "each" as const, tiers: [{ minQty: 1, clientPriceMinor: 1700 }] },
    groups: [],
    requiredExtraMinor: 0,
    clientFromPriceMinor: 1700,
  };
  apiRows.pricePreview
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          old = resolve;
        }),
    )
    .mockResolvedValueOnce({ item, quote: { priceMinor: 3702, clientItemSubtotalMinor: 4777 } });
  const view = await renderProducts();
  await press("Open Cards");
  await tick();
  expect(apiRows.pricePreview).toHaveBeenCalledWith(
    { pricing: partial.pricing, groups: partial.groups },
    expect.objectContaining({ quantity: 1 }),
  );
  await fireEvent.changeText(screen.getByLabelText("Example quantity"), "3");
  await tick();
  expect(screen.getByText("₱47.77")).toBeTruthy();
  expect(screen.getByText("₱37.02")).toBeTruthy();
  expect(screen.getByText("₱17")).toBeTruthy();
  await act(async () => old({ item, quote: { priceMinor: 1234, clientItemSubtotalMinor: 1700 } }));
  expect(screen.getByText("₱47.77")).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText("Your price 1"), "");
  expect(screen.queryByText("₱47.77")).toBeNull();
  expect(screen.queryByText("₱17")).toBeNull();
  expect(apiRows.preview).not.toHaveBeenCalled();
  expect(apiRows.save).not.toHaveBeenCalled();
  await view.unmount();
});

it("never draws another shop's board or carries a private form over a shop switch", async () => {
  const view = await renderProducts();
  await press("Open Cards");
  await press("Prices and options");
  await fireEvent.changeText(screen.getByLabelText("Product name"), "Private name");
  await act(async () =>
    useSession.setState({ user: { ...owner, id: "new", shopId: "new", shopRole: "owner" } }),
  );
  expect(screen.queryByDisplayValue("Private name")).toBeNull();
  if (screen.queryByText("Reopen Products")) await press("Reopen Products");
  expect(screen.queryByLabelText("Open Cards")).toBeNull();
  expect(apiRows.save).not.toHaveBeenCalled();
  await view.unmount();
});

it("opens an Added draft without putting it in the batch, and discards edits on Back", async () => {
  const existing: Product = {
    ...row,
    status: "draft",
    approved: null,
    draft: { ...draft, name: "Mug", custom: false, subcategoryCode: "drinkware" },
  };
  apiRows.list.mockResolvedValue([existing]);
  const view = renderProducts();
  await view;
  await press("Add a product");
  await press("Something else");
  await press("Drinkware");
  expect(view.getPathname()).toBe("/preview-products/prices");
  expect(screen.getByDisplayValue("Mug")).toBeTruthy();
  expect(screen.getByText("Copy product")).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText("Product name"), "Discard");
  await back();
  await tick();
  expect(view.getPathname()).toBe("/preview-products/pick");
  expect(screen.getByText("Set prices for 1 product")).toBeTruthy();
  await press("Drinkware");
  expect(screen.getByDisplayValue("Mug")).toBeTruthy();
  expect(apiRows.create).not.toHaveBeenCalled();
  expect(apiRows.copy).not.toHaveBeenCalled();
  expect(apiRows.save).not.toHaveBeenCalled();
  await (await view).unmount();
});

it("lets the owner pick among copies of an Added type before opening its detail", async () => {
  const mug = { ...draft, name: "Mug", custom: false, subcategoryCode: "drinkware" };
  apiRows.list.mockResolvedValue([
    { ...row, draft: mug },
    { ...row, id: "second", draft: { ...mug, name: "Tall mug" } },
  ]);
  jest.mocked(askPick).mockResolvedValueOnce("second");
  const view = renderProducts();
  await view;
  await press("Add a product");
  await press("Drinkware");
  expect(view.getPathname()).toBe("/preview-products/detail");
  expect(screen.getByText("Tall mug")).toBeTruthy();
  expect(screen.getByText("Copy product")).toBeTruthy();
  expect(apiRows.create).not.toHaveBeenCalled();
  await (await view).unmount();
});

it("requires confirmation to remove a historical paper row without opening its editor", async () => {
  const historical: Product = { ...row, paperDestination: "documents", paused: true };
  apiRows.list.mockResolvedValue([historical]);
  jest.mocked(askConfirm).mockResolvedValueOnce(false);
  const view = await renderProducts();
  await press("Delete Cards");
  expect(askConfirm).toHaveBeenCalledWith(
    expect.objectContaining({
      destructive: true,
      consequence: expect.stringContaining("Paper prices and open orders stay"),
    }),
  );
  expect(apiRows.remove).not.toHaveBeenCalled();
  await press("Delete Cards");
  expect(apiRows.remove).toHaveBeenCalledWith(historical);
  expect(screen.queryByLabelText("Open Cards")).toBeNull();
  expect(apiRows.options).not.toHaveBeenCalled();
  expect(apiRows.save).not.toHaveBeenCalled();
  await view.unmount();
});

it("uses the service's eight-hour day for the rush picker and validation against one standard day", async () => {
  apiRows.list.mockResolvedValue([
    {
      ...row,
      draft: { ...draft, rush: { productionTime: { mode: "same_day", hours: 9 }, feeMinor: 100 } },
    },
  ]);
  const view = renderProducts();
  await view;
  await press("Open Cards");
  await press("Ready time");
  expect(screen.getByText(/This is one working day of open hours or more/)).toBeTruthy();
  await press("Preview and send again");
  expect(screen.getByText(/Choose a rush time faster/)).toBeTruthy();
  expect(view.getPathname()).toBe("/preview-products/time");
  expect(apiRows.preview).not.toHaveBeenCalled();
  expect(apiRows.save).not.toHaveBeenCalled();
  apiRows.preview.mockRejectedValueOnce(new Error("offline"));
  await press("Decrease Hours until ready");
  await press("Preview and send again");
  expect(view.getPathname()).toBe("/preview-products/preview");
  await tick();
  expect(apiRows.preview).toHaveBeenCalledWith(
    expect.objectContaining({ rush: { productionTime: { mode: "same_day", hours: 7.5 }, feeMinor: 100 } }),
    expect.anything(),
  );
  await (await view).unmount();
});

it.each(["area", "length"] as const)(
  "keeps a tiny %s sample editable after a zero quote and shows a paid finish",
  async (mode) => {
    const pricing =
      mode === "area"
        ? { mode, minWidthMilli: 1, minHeightMilli: 1, printerMaxWidthFeet: 6 }
        : { mode, unit: "metre" as const, minLengthMilli: 1 };
    const measured: ProductDraft = {
      ...draft,
      groups: [
        {
          name: "Finish",
          kind: "spec",
          options: [{ id: "matte", name: "Matte", active: true, extraMinor: 100 }],
        },
      ],
      pricing: { ...pricing, priceMinor: 200 },
    };
    apiRows.list.mockResolvedValue([{ ...row, draft: measured }]);
    apiRows.preview
      .mockRejectedValueOnce(
        new ApiError(400, { error: "invalid_product", details: { field: "priceMinor" } }),
      )
      .mockResolvedValueOnce({
        item: {
          name: measured.name,
          description: measured.description,
          prep: measured.prep,
          formatCodes: measured.formatCodes,
          productionTime: draft.productionTime!,
          pricing: { ...pricing, clientPriceMinor: 360 },
          groups: [
            { name: "Finish", kind: "spec", options: [{ id: "matte", name: "Matte", clientExtraMinor: 0 }] },
          ],
          photos: [],
          clientFromPriceMinor: 360,
        },
        quote: { priceMinor: 300, clientItemSubtotalMinor: 360, productionTime: draft.productionTime! },
      });
    const view = await renderProducts();
    await press("Open Cards");
    await press("Prices and options");
    expect(screen.getByText("Matte +₱1")).toBeTruthy();
    await back();
    await press("Review changes");
    await tick();
    expect(screen.getByText(/change the sample/)).toBeTruthy();
    expect(screen.getByLabelText("Quantity")).toBeTruthy();
    if (mode === "area") {
      await fireEvent.changeText(screen.getByLabelText("Width in feet"), "1");
      await fireEvent.changeText(screen.getByLabelText("Height in feet"), "1");
    } else await fireEvent.changeText(screen.getByLabelText("Length in metres"), "1");
    await tick();
    expect(apiRows.preview).toHaveBeenLastCalledWith(
      measured,
      expect.objectContaining(
        mode === "area" ? { widthMilli: 1000, heightMilli: 1000 } : { lengthMilli: 1000 },
      ),
    );
    expect(screen.getByText("Total ₱3.60")).toBeTruthy();
    expect(screen.getByText(/Matte · ₱1 per .* included/)).toBeTruthy();
    expect(apiRows.save).not.toHaveBeenCalled();
    await view.unmount();
  },
);

it("preserves ambiguous pasted prices, choice extras and rush fees until corrected", async () => {
  apiRows.save.mockResolvedValue(row);
  const view = await renderProducts();
  await press("Open Cards");
  await press("Prices and options");
  const input = async (label: string, text: string) => {
    await fireEvent.changeText(screen.getByLabelText(label), text);
    expect(screen.getByLabelText(label).props.value).toBe(text);
  };
  await input("Your price", "5,50");
  await tick();
  expect(apiRows.pricePreview).not.toHaveBeenCalled();
  await press("Save draft and exit");
  expect(apiRows.save).not.toHaveBeenCalled();
  await input("Your price", "5.50");
  await press("Choices and extras");
  await input("Extra 1", "2,50");
  await press("Done");
  expect(screen.getByText(/Use a decimal point/)).toBeTruthy();
  await input("Extra 1", "2.50");
  await press("Done");
  expect(screen.getByLabelText("Your price").props.value).toBe("5.50");
  await press("Save draft and exit");
  expect(apiRows.save).toHaveBeenCalledWith(
    row,
    expect.objectContaining({
      pricing: { mode: "job", priceMinor: 550 },
      groups: [expect.objectContaining({ options: [expect.objectContaining({ extraMinor: 250 })] })],
    }),
  );
  await tick();
  await press("Open Cards");
  await press("Ready time");
  await fireEvent(screen.getByLabelText("Offer rush"), "valueChange", true);
  await fireEvent.press(screen.getAllByLabelText("Same day")[1]);
  await input("Extra per order", "3,50");
  await press("Save draft and exit");
  expect(screen.getByText(/Use a decimal point/)).toBeTruthy();
  expect(apiRows.save).toHaveBeenCalledTimes(1);
  await input("Extra per order", "3.50");
  await press("Save draft and exit");
  expect(apiRows.save).toHaveBeenLastCalledWith(
    row,
    expect.objectContaining({
      rush: expect.objectContaining({ feeMinor: 350 }),
    }),
  );
  await view.unmount();
});

it("keeps the stored fee and rechecks missing shop hours before comparing rush", async () => {
  const rush = { productionTime: { mode: "same_day" as const, hours: 9 }, feeMinor: 550 };
  apiRows.list.mockResolvedValue([{ ...row, draft: { ...draft, rush } }]);
  apiRows.options.mockResolvedValueOnce({
    ...options,
    services: [{ ...options.services[0], dayMinutes: undefined }],
  });
  const view = renderProducts();
  await view;
  await press("Open Cards");
  await press("Ready time");
  expect(screen.getByText(/same number of usual hours/)).toBeTruthy();
  expect(screen.queryByLabelText("Hours until ready")).toBeNull();
  await press("Open Shop hours");
  expect(view.getPathname()).toBe("/shop-hours");
  await back();
  expect((await screen.findByLabelText("Extra per order")).props.value).toBe("5.50");
  await press("Preview and send again");
  expect(screen.getByText(/Choose a rush time faster/)).toBeTruthy();
  expect(apiRows.preview).not.toHaveBeenCalled();
  expect(apiRows.save).not.toHaveBeenCalled();
  await (await view).unmount();
});

describe("when GRIDGO no longer authorizes the current editor", () => {
  const refresh = useSession.getState().refresh;
  const recheck = jest.fn(() => new Promise<void>(() => {}));
  beforeEach(() => {
    useSession.setState({ refresh: recheck });
  });
  afterEach(() => {
    useSession.setState({ refresh });
  });
  it.each(["board", "options", "rates", "preview", "save"] as const)(
    "clears the whole visit on a %s refusal",
    async (source) => {
      const error = new ApiError(source === "options" ? 404 : source === "board" ? 401 : 403, {
        error: "forbidden",
      });
      if (source === "board") apiRows.list.mockRejectedValueOnce(error);
      if (source === "options") apiRows.options.mockRejectedValueOnce(error);
      if (source === "rates") apiRows.pricePreview.mockRejectedValueOnce(error);
      if (source === "preview") apiRows.preview.mockRejectedValueOnce(error);
      if (source === "save") apiRows.save.mockRejectedValueOnce(error);
      const view = await renderProducts();
      if (source !== "board") await press("Open Cards");
      if (source === "rates" || source === "save") {
        await press("Prices and options");
        await fireEvent.changeText(screen.getByLabelText("Product name"), "Private edit");
        if (source === "save") await press("Save draft and exit");
      }
      if (source === "preview") await press("Review changes");
      await tick();
      expect(await screen.findByText("Products are unavailable for this account.")).toBeTruthy();
      expect(recheck).toHaveBeenCalledTimes(1);
      expect(screen.queryByDisplayValue("Private edit", { includeHiddenElements: true })).toBeNull();
      expect(screen.queryByText("Cards", { includeHiddenElements: true })).toBeNull();
      expect(screen.queryByText("Save draft and exit")).toBeNull();
      expect(apiRows.submit).not.toHaveBeenCalled();
      await press("Return to My shop");
      expect(await screen.findByText("My shop")).toBeTruthy();
      await view.unmount();
    },
  );
});

describe("revision flow (story 22)", () => {
  it("surfaces cover instructions and lets the shop fix photos without assuming a price problem or losing prices", async () => {
    const coverDraft: ProductDraft = {
      ...draft,
      photoFileIds: ["branded-cover", "clean-sample"],
    };
    const coverRow: Product = {
      ...row,
      status: "needs_revision",
      reason: "Remove the shop name from the cover photo.",
      draft: coverDraft,
      photos: [{ fileId: "branded-cover" }, { fileId: "clean-sample" }],
    };
    const saved: Product = {
      ...coverRow,
      version: 4,
      status: "draft",
      reason: null,
      draft: { ...coverDraft, photoFileIds: ["clean-sample", "branded-cover"] },
      photos: [{ fileId: "clean-sample" }, { fileId: "branded-cover" }],
    };
    apiRows.list.mockResolvedValue([coverRow]);
    apiRows.save.mockResolvedValue(saved);
    apiRows.submit.mockResolvedValue({ ...saved, version: 5, status: "pending" });
    jest.mocked(askPick).mockResolvedValueOnce("photos");

    const view = renderProducts();
    await view;
    await press("Open Cards");
    expect(screen.getByText("What GRIDGO asked to change")).toBeTruthy();
    expect(screen.getByText("Remove the shop name from the cover photo.")).toBeTruthy();
    await press("Fix and send again");
    expect(askPick).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "What needs changes?",
        body: "Remove the shop name from the cover photo.",
      }),
    );
    expect(view.getPathname()).toBe("/preview-products/photos");
    await press("Move photo 2 up");
    await press("Preview and send again");
    expect(view.getPathname()).toBe("/preview-products/preview");
    expect(await screen.findByText("Total ₱17")).toBeTruthy();
    await press("Save and review changes");
    expect(apiRows.save).toHaveBeenCalledWith(
      coverRow,
      expect.objectContaining({
        pricing: coverDraft.pricing,
        photoFileIds: ["clean-sample", "branded-cover"],
      }),
    );
    jest.mocked(askConfirm).mockResolvedValueOnce(true);
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    await press("Send for review");
    expect(apiRows.submit).toHaveBeenCalledWith(saved);
    await (await view).unmount();
  });

  it("uses a structured server revisionSection directly without prompting", async () => {
    const structuredRow: Product = {
      ...row,
      status: "needs_revision",
      reason: "Use a clear photo without watermarks.",
      revisionSection: "photos",
    };
    apiRows.list.mockResolvedValue([structuredRow]);
    const view = renderProducts();
    await view;
    await press("Open Cards");
    await press("Fix and send again");
    expect(askPick).not.toHaveBeenCalled();
    expect(view.getPathname()).toBe("/preview-products/photos");
    await (await view).unmount();
  });

  it("keeps photo reorder and remove controls compact and accessible beside long reviewer reasons", async () => {
    const longReason =
      "Please replace the cover photo with a clear sample that has no shop logo, watermark, phone number, or social media handle anywhere in the frame.";
    const twoPhotos: Product = {
      ...row,
      status: "needs_revision",
      reason: longReason,
      revisionSection: "photos",
      draft: { ...draft, photoFileIds: ["cover-1", "sample-2"] },
      photos: [{ fileId: "cover-1" }, { fileId: "sample-2" }],
    };
    apiRows.list.mockResolvedValue([twoPhotos]);
    const view = renderProducts();
    await view;
    await press("Open Cards");
    await press("Fix and send again");
    expect(screen.getByText(longReason)).toBeTruthy();
    const moveUp = screen.getByLabelText("Move photo 2 up");
    const remove = screen.getByLabelText("Remove photo 2");
    expect(moveUp.props.className).not.toContain("gg-btn-secondary");
    expect(remove.props.className).not.toContain("gg-btn-secondary");
    expect(moveUp.props.style).toEqual(expect.objectContaining({ minWidth: 44, minHeight: 44 }));
    expect(remove.props.style).toEqual(expect.objectContaining({ minWidth: 44, minHeight: 44 }));
    await (await view).unmount();
  });
});

const shirt = {
  ...options.productTypes[0],
  code: "custom_apparel",
  name: "Custom apparel",
  categoryCode: "merchandise",
  supplierServiceIds: ["merch"],
  examples: ["Uniforms"],
  starter: {
    name: "Shirts",
    description: "Cotton, front print",
    formatCodes: ["pdf"],
    pricing: {
      mode: "each" as const,
      tiers: [
        { minQty: 1, priceMinor: 14500 },
        { minQty: 20, priceMinor: 13000 },
      ],
    },
    productionTime: draft.productionTime!,
    groups: [
      {
        name: "Size",
        kind: "spec" as const,
        options: [
          { id: "s", name: "S", active: true, extraMinor: 0 },
          { id: "xxl", name: "2XL", active: true, extraMinor: 2000 },
        ],
      },
      {
        name: "Colour",
        kind: "spec" as const,
        options: [{ id: "white", name: "White", active: true, extraMinor: 0 }],
      },
      {
        name: "Print placement",
        kind: "addon" as const,
        options: [{ id: "back", name: "Back print", active: true, extraMinor: 5000 }],
      },
    ],
  },
};
const catalogue = {
  services: [...options.services, { ...options.services[0], categoryCode: shirt.categoryCode, id: "merch" }],
  categories: [
    ...options.categories,
    { code: shirt.categoryCode, name: "Merchandise", supplierServiceIds: ["merch"] },
  ],
  productTypes: [
    shirt,
    ...options.productTypes,
    { ...options.productTypes[0], code: "stickers_packaging_labels", name: "Stickers", examples: [] },
  ],
};
function newDraft(d: ProductDraft): Product {
  return {
    ...row,
    id: d.subcategoryCode ?? "custom",
    draft: d,
    status: "draft",
    approved: null,
    approvedVersion: null,
    photos: [],
    reason: null,
    version: 1,
  };
}

it("creates independent drafts across services and quotes changed shirt options only through the API", async () => {
  apiRows.list.mockResolvedValue([]);
  apiRows.options.mockResolvedValue(catalogue);
  apiRows.create.mockImplementation(async (d) => newDraft(d));
  apiRows.save.mockImplementationOnce(async (p, d) => ({ ...p, draft: d, version: 2 }));
  apiRows.pricePreview.mockResolvedValue({
    item: {
      pricing: { mode: "each", tiers: [{ minQty: 1, clientPriceMinor: 18480 }] },
      requiredExtraMinor: 0,
      clientFromPriceMinor: 18480,
      groups: [],
    },
    quote: { priceMinor: 21500, clientItemSubtotalMinor: 27654 },
  });
  const view = await renderProducts();
  await press("Add a product");
  await press("Shirts");
  await press("Drinkware");
  await press("Stickers");
  await press("Set prices for 3 products");
  expect(apiRows.create.mock.calls.map(([d]) => d.supplierServiceId)).toEqual(["merch", "line", "line"]);
  expect(apiRows.create.mock.calls[0][0]).toMatchObject({
    ...shirt.starter,
    custom: false,
    photoFileIds: [],
  });
  expect(screen.getByText(/example rates/)).toBeTruthy();
  expect(screen.getByText("Product 1 of 3")).toBeTruthy();
  expect(screen.getByLabelText("Your price 1").props.value).toBe("145");
  await press("2XL +₱20");
  await press("Back print +₱50");
  await tick();
  expect(apiRows.pricePreview).toHaveBeenLastCalledWith(
    expect.objectContaining({ pricing: shirt.starter.pricing, groups: shirt.starter.groups }),
    expect.objectContaining({ quantity: 1, optionIds: ["white", "xxl", "back"] }),
  );
  expect(screen.getByText("₱276.54")).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText("Your price 1"), "151.99");
  expect(screen.queryByText("₱276.54")).toBeNull();
  expect(screen.getByText(/Use whole pesos/)).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText("Your price 1"), "155");
  await press("Save draft and exit");
  await tick();
  expect(screen.getByText("0 sent, 3 saved as drafts")).toBeTruthy();
  expect(apiRows.save).toHaveBeenCalledWith(
    expect.objectContaining({ id: "custom_apparel" }),
    expect.objectContaining({
      pricing: {
        mode: "each",
        tiers: [
          { minQty: 1, priceMinor: 15500 },
          { minQty: 20, priceMinor: 13000 },
        ],
      },
    }),
  );
  expect(apiRows.submit).not.toHaveBeenCalled();
  await view.unmount();
});

it("requires a new file choice when a starter format has retired and never resets an existing draft", async () => {
  apiRows.list.mockResolvedValue([]);
  apiRows.options.mockResolvedValue(catalogue);
  apiRows.create.mockImplementation(async (d) => newDraft(d));
  jest
    .mocked(api.getAcceptedFileFormats)
    .mockResolvedValueOnce(PUBLISHED_FILE_FORMATS.filter((f) => f.code !== "pdf"));
  const view = await renderProducts();
  await press("Add a product");
  await press("Shirts");
  await press("Set prices for 1 product");
  expect(apiRows.create.mock.calls[0][0].formatCodes).toEqual([]);
  const saved = newDraft({
    ...apiRows.create.mock.calls[0][0],
    name: "Own shirts",
    pricing: { mode: "each", tiers: [{ minQty: 1, priceMinor: 9500 }] },
  });
  apiRows.list.mockResolvedValue([saved]);
  await back();
  await press("Open Own shirts");
  expect(screen.queryByText(/example rates/)).toBeNull();
  expect(screen.getByLabelText("Your price 1").props.value).toBe("95");
  expect(apiRows.create).toHaveBeenCalledTimes(1);
  await view.unmount();
});

it("uploads an explicitly chosen sample, retries it and sends only the first completed draft for review", async () => {
  apiRows.list.mockResolvedValue([]);
  apiRows.options.mockResolvedValue(catalogue);
  apiRows.create.mockImplementation(async (d) => newDraft(d));
  apiRows.save.mockImplementationOnce(async (p, d) => ({ ...p, draft: d, version: 2 }));
  apiRows.submit.mockImplementationOnce(async (p) => ({ ...p, status: "pending", version: 3 }));
  apiRows.preview.mockResolvedValue({
    item: {
      ...shirt.starter,
      prep: "",
      photos: [{ fileId: "ready" }],
      groups: [],
      pricing: { mode: "each", tiers: [{ minQty: 1, clientPriceMinor: 17123 }] },
      clientFromPriceMinor: 17123,
    },
    quote: {
      priceMinor: 14500,
      clientItemSubtotalMinor: 17123,
      productionTime: shirt.starter.productionTime,
    },
  });
  const uri = "file:///cache/example.png";
  const asset = jest.spyOn(Asset, "fromModule").mockReturnValue({
    uri,
    downloadAsync: async () => ({ localUri: uri }),
  } as Asset);
  jest
    .mocked(getInfoAsync)
    .mockResolvedValue({ exists: true, isDirectory: false, size: 1200, modificationTime: 1, uri });
  jest
    .mocked(uploadFile)
    .mockResolvedValueOnce({ ok: false, error: "Upload interrupted" })
    .mockResolvedValueOnce({ ok: true, fileId: "ready" });
  const view = await renderProducts();
  try {
    await press("Add a product");
    await press("Shirts");
    await press("Drinkware");
    await press("Stickers");
    await press("Set prices for 3 products");
    await press("Next · Photos");
    expect(uploadFile).not.toHaveBeenCalled();
    jest.mocked(askConfirm).mockResolvedValueOnce(false);
    await press("Use sample illustration");
    expect(uploadFile).not.toHaveBeenCalled();
    await press("Use sample illustration");
    expect(asset).toHaveBeenCalledWith(images.previewProducts["w-shirts"]);
    expect(uploadFile).toHaveBeenCalledWith(
      expect.objectContaining({
        fileName: "w-shirts.png",
        mimeType: "image/png",
        uri,
        sizeBytes: 1200,
      }),
      "catalog_item_photo",
      expect.any(Function),
      expect.objectContaining({ requireReady: true }),
    );
    expect(screen.getByText("Upload interrupted")).toBeTruthy();
    expect(screen.getByLabelText("Next · Ready time")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Keep as draft and exit" })).toBeDisabled();
    expect(screen.queryByText("Cover")).toBeNull();
    await press("Send w-shirts.png again");
    expect(screen.getByText("Cover")).toBeTruthy();
    expect(screen.getByText("GRIDGO sample")).toBeTruthy();
    expect(screen.queryByText("Use sample illustration")).toBeNull();
    await press("Next · Ready time");
    expect(screen.getByLabelText("PDF").props.accessibilityState.selected).toBe(true);
    await press("Preview listing");
    await tick();
    expect(screen.getByText("Total ₱171.23")).toBeTruthy();
    expect(apiRows.submit).not.toHaveBeenCalled();
    await press("Save draft to continue");
    await tick();
    expect(apiRows.save.mock.calls[0][1]).toMatchObject({ ...shirt.starter, photoFileIds: ["ready"] });
    expect(apiRows.save.mock.calls[0][1]).not.toHaveProperty("samplePhotoId");
    await press("Send for review");
    expect(screen.getByText("Product 2 of 3")).toBeTruthy();
    await press("Keep as draft and exit");
    await tick();
    expect(screen.getByText("1 sent, 2 saved as drafts")).toBeTruthy();
    expect(screen.getByText("Pending review")).toBeTruthy();
    expect(apiRows.submit).toHaveBeenCalledTimes(1);
    expect(apiRows.submit).toHaveBeenCalledWith(
      expect.objectContaining({ id: "custom_apparel", version: 2 }),
    );
  } finally {
    asset.mockRestore();
    await view.unmount();
  }
});

it("keeps a custom product on the shop's own photo path", async () => {
  apiRows.list.mockResolvedValue([newDraft({ ...draft, photoFileIds: [] })]);
  const view = await renderProducts();
  await press("Open Cards");
  await press("Next · Photos");
  expect(screen.queryByText("Use sample illustration")).toBeNull();
  await press("Next · Ready time");
  expect(screen.getByText("Add a photo of your work.")).toBeTruthy();
  expect(uploadFile).not.toHaveBeenCalled();
  expect(apiRows.submit).not.toHaveBeenCalled();
  await view.unmount();
});

it("recognizes unedited batch rates on a fresh visit without reapplying the starter", async () => {
  apiRows.options.mockResolvedValue(catalogue);
  const saved: Product[] = [];
  apiRows.list.mockImplementation(async () => [...saved]);
  apiRows.create.mockImplementation(async (d) => {
    const product = newDraft(d);
    saved.push(product);
    return product;
  });
  const visit = await renderProducts();
  await press("Add a product");
  await press("Drinkware");
  await press("Shirts");
  await press("Set prices for 2 products");
  await press("Keep as draft and exit");
  await tick();
  await visit.unmount();

  // A fresh board has no in-memory batch. The API may reorder JSON object keys.
  const shirtDraft = saved[1].draft;
  shirtDraft.pricing = {
    mode: "each",
    tiers: shirt.starter.pricing.tiers.map(({ minQty, priceMinor }) => ({ priceMinor, minQty })),
  };
  const reopened = await renderProducts();
  await press("Open Shirts");
  expect(screen.getByText(/match.*example rates/)).toBeTruthy();
  expect(screen.getByLabelText("Your price 1").props.value).toBe("145");
  await fireEvent.changeText(screen.getByLabelText("Your price 1"), "179");
  await fireEvent.changeText(screen.getByLabelText("Your price 2"), "150");
  expect(screen.queryByText(/example rates/)).toBeNull();
  expect(apiRows.create).toHaveBeenCalledTimes(2);
  expect(apiRows.save).not.toHaveBeenCalled();
  expect(apiRows.submit).not.toHaveBeenCalled();
  await reopened.unmount();
});

it.each(["drinkware", "custom"])(
  "asks before clearing reopened photos on a change to %s and waits for a save",
  async (destination) => {
    const original = {
      ...newDraft({
        ...starter(shirt, catalogue.services[1]),
        photoFileIds: ["saved-sample", "shop-photo"],
      }),
      version: 2,
    };
    apiRows.options.mockResolvedValue(catalogue);
    apiRows.list.mockResolvedValue([original]);
    apiRows.save.mockImplementationOnce(async (p, d) => ({ ...p, version: 3, draft: d }));
    jest.mocked(askPick).mockResolvedValueOnce(destination).mockResolvedValueOnce(destination);
    jest.mocked(askConfirm).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const view = await renderProducts();
    await press("Open Shirts");
    await press("Product type");
    expect(askConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ confirmLabel: "Change type and remove photos" }),
    );
    await press("Next · Photos");
    expect(screen.getByText("Cover")).toBeTruthy();
    expect(screen.getByText("Photo 2")).toBeTruthy();
    await back();
    await press("Product type");
    expect(screen.getByText(/example rates/)).toBeTruthy();
    await press("Next · Photos");
    expect(screen.queryByText("Cover")).toBeNull();
    await press("Next · Ready time");
    expect(screen.getByText("Add a photo of your work.")).toBeTruthy();
    expect(apiRows.save).not.toHaveBeenCalled();
    await press("Save draft and exit");
    expect(apiRows.save).toHaveBeenCalledWith(
      original,
      expect.objectContaining({
        subcategoryCode: destination === "custom" ? undefined : destination,
        custom: destination === "custom",
        pricing: shirt.starter.pricing,
        photoFileIds: [],
      }),
    );
    expect(original.draft.photoFileIds).toEqual(["saved-sample", "shop-photo"]);
    expect(apiRows.submit).not.toHaveBeenCalled();
    await tick();
    await view.unmount();
  },
);

describe("board filter and detail refresh", () => {
  it("resets an empty Draft filter back to All when returning after submitting the last draft", async () => {
    const approvedItem: Product = {
      ...row,
      id: "approved-1",
      status: "approved",
      reason: null,
      draft: { ...draft, name: "Approved Posters" },
      approved: { ...draft, name: "Approved Posters" },
      approvedVersion: 2,
    };
    const draftItem: Product = {
      ...row,
      id: "draft-1",
      status: "draft",
      reason: null,
      approved: null,
      approvedVersion: null,
      draft: { ...draft, name: "Draft Flyers" },
      submitAction: "review",
    };
    const submittedItem: Product = { ...draftItem, version: 4, status: "pending", submitAction: null };
    apiRows.list
      .mockResolvedValueOnce([approvedItem, draftItem])
      .mockResolvedValue([approvedItem, submittedItem]);
    apiRows.preview.mockResolvedValue({
      item: {
        name: "Draft Flyers",
        description: "Printed",
        prep: "",
        photos: [],
        formatCodes: ["pdf"],
        clientFromPriceMinor: 1700,
        pricing: { mode: "job", clientPriceMinor: 1700 },
        groups: [],
        productionTime: { mode: "days", minDays: 1, maxDays: 1 },
      },
      quote: {
        priceMinor: 1234,
        clientItemSubtotalMinor: 1700,
        productionTime: { mode: "days", minDays: 1, maxDays: 1 },
      },
    });
    apiRows.submit.mockResolvedValue(submittedItem);

    const view = renderProducts();
    await view;
    await press("Draft 1");
    expect(screen.getByText("Draft Flyers")).toBeTruthy();
    expect(screen.queryByText("Approved Posters")).toBeNull();

    await press("Open Draft Flyers");
    await press("Next · Photos");
    await press("Next · Ready time");
    await press("Preview listing");
    expect(await screen.findByText("Total ₱17")).toBeTruthy();
    await press("Send for review");
    expect(await screen.findByText("Sent to GRIDGO")).toBeTruthy();

    await press("See all products");
    expect(await screen.findByText("Approved Posters")).toBeTruthy();
    expect(screen.getByText("Draft Flyers")).toBeTruthy();
    expect(screen.queryByText("No products in this group.")).toBeNull();
    await (await view).unmount();
  });

  it("re-fetches approval state on product detail focus while preserving unsaved edits and respecting exits", async () => {
    const pendingItem: Product = {
      ...row,
      id: "pending-1",
      version: 3,
      status: "pending",
      reason: null,
      approved: null,
      approvedVersion: null,
      submitAction: null,
      draft: { ...draft, name: "Poster Run" },
    };
    const approvedItem: Product = {
      ...pendingItem,
      version: 4,
      status: "approved",
      approved: pendingItem.draft,
      approvedVersion: 1,
    };
    apiRows.list.mockResolvedValue([pendingItem]);
    apiRows.get.mockResolvedValueOnce(approvedItem);

    const view = renderProducts();
    await view;
    await press("Open Poster Run");
    expect(await screen.findByText("Pause product")).toBeTruthy();
    expect(screen.getByText("View approved version")).toBeTruthy();

    // Opening prices and making an unsaved edit, then returning to detail must not be overwritten.
    let resolveLate!: (value: Product) => void;
    apiRows.get.mockImplementationOnce(
      () =>
        new Promise<Product>((resolve) => {
          resolveLate = resolve;
        }),
    );
    await press("Prices and options");
    await fireEvent.changeText(screen.getByLabelText("Product name"), "Edited locally");
    await back();
    // Exiting detail before an in-flight refresh completes must ignore the late response.
    await back();
    await act(async () => {
      resolveLate?.({ ...approvedItem, supplierId: "other-shop" });
    });
    expect(screen.queryByText("Products are unavailable for this account.")).toBeNull();
    await (await view).unmount();
  });
});

describe("save actions, server fee display, and empty-state catalogue label", () => {
  it("shows Open existing catalogue on an empty board instead of Manage regular products", async () => {
    apiRows.list.mockResolvedValue([]);
    const view = await renderProducts();
    expect(await screen.findByText("What do you make?")).toBeTruthy();
    expect(screen.getByText("Open existing catalogue")).toBeTruthy();
    expect(screen.queryByText("Manage regular products")).toBeNull();
    await view.unmount();
  });

  it("shows server-provided fee amounts without computing locally, and shows Quote required for ask mode", async () => {
    const pricedDraft: ProductDraft = { ...draft, pricing: { mode: "job", priceMinor: 10000 } };
    const pricedRow: Product = { ...row, status: "draft", approved: null, draft: pricedDraft };
    apiRows.list.mockResolvedValue([pricedRow]);
    apiRows.pricePreview.mockResolvedValue({
      item: {
        pricing: { mode: "job", clientPriceMinor: 14500, serviceFeeMinor: 4500 },
        groups: [],
        requiredExtraMinor: 0,
        clientFromPriceMinor: 14500,
      },
      quote: { priceMinor: 10000, serviceFeeMinor: 4500, clientItemSubtotalMinor: 14500 },
    });
    const view = await renderProducts();
    await press("Open Cards");
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(await screen.findByText("Fee ₱45")).toBeTruthy();
    expect(screen.getByText("GRIDGO fee")).toBeTruthy();
    expect(screen.getByText("₱45")).toBeTruthy();
    expect(screen.getAllByText("₱145").length).toBeGreaterThanOrEqual(2);
    // Switch to Ask mode: never show ₱0 as the customer amount.
    apiRows.pricePreview.mockResolvedValue({
      item: {
        pricing: { mode: "ask" },
        groups: [],
        requiredExtraMinor: 0,
        clientFromPriceMinor: null,
      },
      quote: { priceMinor: null, clientItemSubtotalMinor: null, extrasMinor: 0, clientExtrasMinor: 0 },
    });
    jest.mocked(askPick).mockResolvedValueOnce("ask");
    await press("How do you charge?");
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(await screen.findByText("Quote required")).toBeTruthy();
    expect(screen.queryByText("₱0")).toBeNull();
    // Distinct save-and-exit never submits the draft for review.
    const savedDraft: Product = { ...pricedRow, version: 4 };
    apiRows.save.mockResolvedValue(savedDraft);
    await press("Save draft and exit");
    expect(apiRows.save).toHaveBeenCalledTimes(1);
    expect(apiRows.submit).not.toHaveBeenCalled();
    await view.unmount();
  });

  it("renders 2-material poster grids inline without clipping and groups 3-4 materials under visible size headers", async () => {
    const posterDraft: ProductDraft = {
      ...draft,
      name: "Posters",
      custom: false,
      subcategoryCode: "posters_standees",
      pricing: {
        mode: "table",
        cells: [
          { id: "c1", size: "A3", material: "Matte", priceMinor: 3500 },
          { id: "c2", size: "A3", material: "Gloss", priceMinor: 4000 },
          { id: "c3", size: "A2", material: "Matte", priceMinor: 7000 },
        ],
      },
    };
    const posterRow: Product = { ...row, status: "draft", approved: null, draft: posterDraft };
    apiRows.list.mockResolvedValue([posterRow]);
    apiRows.pricePreview.mockResolvedValue({
      item: {
        pricing: {
          mode: "table",
          cells: [
            { id: "c1", size: "A3", material: "Matte", clientPriceMinor: 5075, serviceFeeMinor: 1575 },
            { id: "c2", size: "A3", material: "Gloss", clientPriceMinor: 5800, serviceFeeMinor: 1800 },
            { id: "c3", size: "A2", material: "Matte", clientPriceMinor: 10150, serviceFeeMinor: 3150 },
          ],
        },
        groups: [],
        requiredExtraMinor: 0,
        clientFromPriceMinor: 5075,
      },
      quote: { priceMinor: 3500, serviceFeeMinor: 1575, clientItemSubtotalMinor: 5075 },
    });
    const view = await renderProducts();
    await press("Open Posters");
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(screen.getByTestId("price-matrix-compact")).toBeTruthy();
    expect(screen.getByLabelText("A3 Matte")).toBeTruthy();
    expect(screen.getByLabelText("A2 Gloss")).toBeTruthy();
    expect(await screen.findByText("1 unit: ₱50.75 · Fee ₱15.75")).toBeTruthy();
    // Add 3rd and 4th materials: switches to size-grouped cards keeping every size & material visible.
    await press("Edit materials");
    await press("Add material");
    await fireEvent.changeText(screen.getByLabelText("Material 3"), "Vinyl");
    await press("Add material");
    await fireEvent.changeText(screen.getByLabelText("Material 4"), "Canvas");
    expect(screen.getByTestId("price-matrix-grouped")).toBeTruthy();
    expect(screen.getByLabelText("A3 Vinyl")).toBeTruthy();
    expect(screen.getByLabelText("A2 Canvas")).toBeTruthy();
    await view.unmount();
  });

  it("shows server-derived threshold totals at qty 50 without multiplying unit estimates and never shows ₱0 while pending", async () => {
    const posterDraft: ProductDraft = {
      ...draft,
      name: "Posters",
      custom: false,
      subcategoryCode: "posters_standees",
      pricing: {
        mode: "table",
        cells: [{ id: "a2-matte", size: "A2", material: "Matte", priceMinor: 7000 }],
      },
      groups: [
        {
          name: "Finish",
          kind: "spec",
          options: [
            { id: "plain", name: "Plain", active: true, extraMinor: 0 },
            { id: "lam", name: "Laminated", active: true, extraMinor: 2000 },
          ],
        },
      ],
    };
    const posterRow: Product = { ...row, status: "draft", approved: null, draft: posterDraft };
    apiRows.list.mockResolvedValue([posterRow]);
    let resolvePending!: (v: PricePreview) => void;
    apiRows.pricePreview.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePending = resolve;
        }),
    );
    const view = await renderProducts();
    await press("Open Posters");
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    // Pending response must show dashes, never ₱0.
    expect(screen.queryByText("₱0")).toBeNull();
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(3);

    // Server returns exact bracketed total for A2 Matte + Laminated at qty 50:
    // shop ₱4,500, fee ₱1,525 (₱900 + ₱625), client ₱6,025.
    await act(async () => {
      resolvePending({
        item: {
          pricing: {
            mode: "table",
            cells: [{ id: "a2-matte", size: "A2", material: "Matte", clientPriceMinor: 10150, serviceFeeMinor: 3150 }],
          },
          groups: [
            {
              name: "Finish",
              kind: "spec",
              options: [
                { id: "plain", name: "Plain", clientExtraMinor: 0 },
                { id: "lam", name: "Laminated", clientExtraMinor: 2900 },
              ],
            },
          ],
          requiredExtraMinor: 0,
          clientFromPriceMinor: 10150,
        },
        quote: { priceMinor: 450000, serviceFeeMinor: 152500, clientItemSubtotalMinor: 602500 },
      });
    });
    expect(await screen.findByText("₱4,500")).toBeTruthy();
    expect(screen.getByText("₱1,525")).toBeTruthy();
    expect(screen.getByText("₱6,025")).toBeTruthy();
    expect(screen.getByText(/Exact server total for this quantity and options/)).toBeTruthy();
    await view.unmount();
  });

  it("keeps size and material name fields readable beside compact remove actions and preserves remaining prices on removal", async () => {
    const posterDraft: ProductDraft = {
      ...draft,
      name: "Posters",
      custom: false,
      subcategoryCode: "posters_standees",
      pricing: {
        mode: "table",
        cells: [
          { id: "c1", size: "A3", material: "Matte", priceMinor: 3500 },
          { id: "c2", size: "A3", material: "Gloss", priceMinor: 4000 },
          { id: "c3", size: "A2", material: "Matte", priceMinor: 7000 },
        ],
      },
    };
    const posterRow: Product = { ...row, status: "draft", approved: null, draft: posterDraft };
    apiRows.list.mockResolvedValue([posterRow]);
    const view = await renderProducts();
    await press("Open Posters");

    // Edit sizes: label sits above the row, field takes remaining width, and remove is a compact 44x44 IconAction.
    await press("Edit sizes");
    expect(screen.getByText("Size 1")).toBeTruthy();
    expect(screen.getByText("Size 2")).toBeTruthy();
    expect(screen.getByLabelText("Size 1").props.value).toBe("A3");
    expect(screen.getByLabelText("Size 2").props.value).toBe("A2");
    const removeSize1 = screen.getByLabelText("Remove size 1");
    expect(removeSize1.props.className).toContain("shrink-0");
    expect(removeSize1.props.className).not.toContain("gg-btn-secondary");
    expect(removeSize1.props.style).toEqual({ minWidth: 44, minHeight: 44 });

    // Edit materials: both fields and compact remove actions appear; removing Matte keeps Gloss prices and re-indexes.
    await press("Edit materials");
    expect(screen.getByText("Material 1")).toBeTruthy();
    expect(screen.getByText("Material 2")).toBeTruthy();
    expect(screen.getByLabelText("Material 1").props.value).toBe("Matte");
    expect(screen.getByLabelText("Material 2").props.value).toBe("Gloss");
    const removeMat1 = screen.getByLabelText("Remove material 1");
    expect(removeMat1.props.className).toContain("shrink-0");
    expect(removeMat1.props.className).not.toContain("gg-btn-secondary");
    expect(removeMat1.props.style).toEqual({ minWidth: 44, minHeight: 44 });

    await press("Remove material 1");
    expect(screen.getByLabelText("Material 1").props.value).toBe("Gloss");
    expect(screen.queryByLabelText("Remove material 1")).toBeNull();
    expect(screen.getByLabelText("A3 Gloss").props.value).toBe("40");
    expect(screen.getByLabelText("A2 Gloss").props.value).toBe("");

    // Removing Size 1 (A3) keeps A2 re-indexed as Size 1 without losing its cell.
    await press("Edit sizes");
    await press("Remove size 1");
    expect(screen.getByLabelText("Size 1").props.value).toBe("A2");
    expect(screen.queryByLabelText("Remove size 1")).toBeNull();
    expect(screen.getByLabelText("A2 Gloss").props.value).toBe("");
    await view.unmount();
  });
});
