import { render, screen } from "@testing-library/react-native";

import { ChangeRequestPanel } from "@/components/ChangeRequestPanel";
import { normalizeChangeRequest, type ChangeRequest } from "@/lib/orderChanges";

function applied(payoutStatus: "pending" | "released"): ChangeRequest {
  return normalizeChangeRequest({
    id: "change_1",
    status: "applied",
    version: 3,
    reason: "Lamination needs a second pass.",
    proposedSpec: "Matte lamination on the cover.",
    extraPrincipalMinor: 5000,
    createdAt: "2026-12-18T01:00:00.000Z",
    payout: { status: payoutStatus, amountMinor: 5000, releaseRequires: "final_payout_stage" },
  })!;
}

describe("ChangeRequestPanel extra wording", () => {
  it("promises nothing on a cancelled cash job", async () => {
    await render(<ChangeRequestPanel request={applied("pending")} money={{ shopPaidInCash: true, cancelled: true }} />);
    expect(screen.getByTestId("change-request-money").props.children).toBe(
      "This job was cancelled, so GRIDGO does not pay this ₱50.00 extra.",
    );
    expect(screen.queryByText(/pays you/)).toBeNull();
  });

  it("keeps the payout-part wording on an online job", async () => {
    await render(<ChangeRequestPanel request={applied("pending")} />);
    expect(screen.getByTestId("change-request-money").props.children).toBe(
      "₱50.00 extra for your shop, paid with your last payout part.",
    );
  });

  it("says GRIDGO pays the extra separately on a cash job, while waiting", async () => {
    await render(<ChangeRequestPanel request={applied("pending")} money={{ shopPaidInCash: true }} />);
    const line = screen.getByTestId("change-request-money").props.children as string;
    expect(line).toBe(
      "Waiting: GRIDGO confirmed the client's online payment and pays you the ₱50.00 extra separately from the cash.",
    );
    expect(screen.queryByText(/payout part/)).toBeNull();
  });

  it("says the extra was paid separately on a cash job, once paid", async () => {
    await render(<ChangeRequestPanel request={applied("released")} money={{ shopPaidInCash: true }} />);
    expect(screen.getByTestId("change-request-money").props.children).toBe(
      "Paid: GRIDGO paid your ₱50.00 extra separately from the cash. Money shows the transfer it was part of.",
    );
    expect(screen.queryByText(/payout part/)).toBeNull();
  });
});
