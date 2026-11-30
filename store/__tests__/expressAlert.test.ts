import { useExpressAlert } from "@/store/expressAlert";

beforeEach(() => {
  useExpressAlert.setState({ enabled: true, pending: null, presented: [], open: null });
});

describe("when the new-job alert opens", () => {
  it("queues an offer once, however many ways it arrives", () => {
    expect(useExpressAlert.getState().offerArrived("ord_1")).toBe(true);
    expect(useExpressAlert.getState().pending).toBe("ord_1");
    useExpressAlert.getState().markPresented("ord_1");
    expect(useExpressAlert.getState().pending).toBeNull();
    // The push after the stream, or a re-sent offer: already shown.
    expect(useExpressAlert.getState().offerArrived("ord_1")).toBe(true);
    expect(useExpressAlert.getState().pending).toBeNull();
  });

  it("does not interrupt a shop already on that job", () => {
    expect(useExpressAlert.getState().offerArrived("ord_2", "ord_2")).toBe(true);
    expect(useExpressAlert.getState().pending).toBeNull();
  });

  it("leaves the ordinary toast to a shop that cannot take jobs", () => {
    useExpressAlert.getState().setEnabled(false);
    expect(useExpressAlert.getState().offerArrived("ord_3")).toBe(false);
    expect(useExpressAlert.getState().pending).toBeNull();
  });

  it("forgets everything on reset", () => {
    useExpressAlert.getState().offerArrived("ord_4");
    useExpressAlert.getState().reset();
    expect(useExpressAlert.getState()).toMatchObject({ pending: null, presented: [], open: null });
  });
});
