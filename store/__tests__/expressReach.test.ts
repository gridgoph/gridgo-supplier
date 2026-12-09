import * as api from "@/lib/api";
import { normalizeBoardPage } from "@/lib/listings";
import { useExpressReach } from "@/store/expressReach";

jest.mock("@/lib/api", () => ({ ...jest.requireActual("@/lib/api"), listCatalogItems: jest.fn() }));

const listing = {
  id: "sci_docs", supplierServiceId: "svc_1", name: "Document printing", subcategoryCode: "document_printing",
  pricingUnit: "per_page", basePriceMinor: 300, printLayouts: ["fit_to_paper"], version: 1,
};

describe("express reach from Home's own board read (perf run, 9 Dec)", () => {
  beforeEach(() => { jest.clearAllMocks(); useExpressReach.getState().reset(); });

  it("answers from a page that holds the whole board without reading the board again", async () => {
    const whole = normalizeBoardPage({ items: [listing], total: 1 });
    (api.listCatalogItems as jest.Mock).mockResolvedValue({ items: [listing], total: 1 });
    await useExpressReach.getState().load();
    const read = useExpressReach.getState().reach;
    (api.listCatalogItems as jest.Mock).mockClear();
    useExpressReach.getState().reset();

    await useExpressReach.getState().loadFrom(whole);
    expect(api.listCatalogItems).not.toHaveBeenCalled();
    expect(useExpressReach.getState().reach).toEqual(read);
  });

  it("reads its own capped page when the page it was handed is not the whole board", async () => {
    (api.listCatalogItems as jest.Mock).mockResolvedValue({ items: [listing], total: 30 });
    await useExpressReach.getState().loadFrom(normalizeBoardPage({ items: [listing], total: 30, nextCursor: "c2" }));
    expect(api.listCatalogItems).toHaveBeenCalledWith({ limit: 50 });
  });
});
