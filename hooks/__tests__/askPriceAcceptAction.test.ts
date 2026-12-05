jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn() }), useRootNavigationState: () => undefined }));
jest.mock("@/store/push", () => ({ usePush: { getState: () => ({ registerIfGranted: jest.fn(), adoptToken: jest.fn() }) } }));
jest.mock("@/lib/api", () => ({ ...jest.requireActual("@/lib/api"), acceptExpress: jest.fn() }));

import { acceptFromPush } from "@/hooks/usePushNotifications";
import * as api from "@/lib/api";

/**
 * The lock-screen Accept on an Express offer (gridgo-api#530): GRIDGO sends
 * Ask price offers in the ordinary offer category, so its Accept button can
 * reach an offer that has no Accept. The refusal opens the timed price form.
 */
it("opens the timed price form when GRIDGO answers that the offer needs prices", async () => {
  (api.acceptExpress as jest.Mock).mockRejectedValue(new api.ApiError(409, { error: "express_ask_price_required" }));
  expect(await acceptFromPush("ord_ask")).toEqual({ pathname: "/express-offer", params: { orderId: "ord_ask" } });
});

it("still opens the accept step for any other refusal", async () => {
  (api.acceptExpress as jest.Mock).mockRejectedValue(new api.ApiError(409, { error: "special_instructions_acknowledgement_required" }));
  expect(await acceptFromPush("ord_x")).toEqual({ pathname: "/job/[id]/accept", params: { id: "ord_x" } });
});
