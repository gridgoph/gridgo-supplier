import type { Installment } from "@/lib/api";
import { shopPaidInCash } from "@/lib/payment";

function initial(partial: Partial<Installment> = {}): Installment {
  return {
    amountMinor: 10000,
    method: "qr_manual",
    status: "not_submitted",
    submittedAt: null,
    confirmedAt: null,
    confirmationSource: null,
    ...partial,
  };
}

// The same cases as gridgo-api `shopPaidInCash`, on the fields the Owner's projection carries.
describe("shopPaidInCash", () => {
  it("is false for an online job and for a read that says nothing", () => {
    expect(shopPaidInCash({})).toBe(false);
    expect(shopPaidInCash({ paymentMethod: "qr_manual", clientPayment: { methods: ["in_app_qr"], settlement: "staged" } })).toBe(false);
    expect(shopPaidInCash({ clientPayment: { methods: ["voucher"] } })).toBe(false);
  });

  it("is true for a cash delivery, which the rider pays the shop for", () => {
    expect(shopPaidInCash({ cash: { method: "cash", status: "due", version: 1 } })).toBe(true);
    expect(shopPaidInCash({ cash: null })).toBe(false);
  });

  it("is true for counter cash, by method or by the client payment snapshot", () => {
    expect(shopPaidInCash({ paymentMethod: "counter_cash" })).toBe(true);
    expect(shopPaidInCash({ paymentMethod: null, clientPayment: { methods: ["counter_cash"], settlement: "daily" } })).toBe(true);
    expect(shopPaidInCash({ expressOrder: { payment: { method: "cash_at_pickup", release: { method: "cash_at_pickup" } } } })).toBe(true);
  });

  it("lets a confirmed first payment decide before any older cash choice", () => {
    const stale = { clientPayment: { methods: ["counter_cash"] }, paymentMethod: "counter_cash" };
    expect(shopPaidInCash({ ...stale, payments: { initial: initial({ status: "confirmed", confirmationSource: "qr_review" }) } })).toBe(false);
    expect(shopPaidInCash({ payments: { initial: initial({ status: "confirmed", confirmationSource: "counter_cash" }) } })).toBe(true);
  });

  it("lets a later QR choice win over a stale cash release", () => {
    expect(
      shopPaidInCash({
        paymentMethod: "qr_manual",
        clientPayment: { methods: ["counter_cash"] },
        expressOrder: { payment: { release: { method: "cash_at_pickup" } } },
      }),
    ).toBe(false);
  });
});
