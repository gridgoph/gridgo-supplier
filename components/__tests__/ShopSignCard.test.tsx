import { render, screen } from "@testing-library/react-native";

jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));

import { ShopSignCard } from "@/components/myshop/ShopSignCard";
import type { ShopStatusRecord } from "@/lib/shopStatus";

const closed = {
  version: 1,
  hours: null,
  todayHours: [],
  isOpenNow: false,
  nextOpeningAt: null,
  temporarilyClosed: true,
  expressEnabled: false,
  nightJobs: "off",
  nightWindow: null,
  printerDemandPings: false,
  pausedUntil: null,
  moneyPaused: false,
  performance: null,
  openUntil: null,
  openMinutes: [],
  openUntilMidnight: false,
} as unknown as ShopStatusRecord;

describe("the hanging sign", () => {
  it("keeps CLOSED on one line, never wrapping it as CLOSE / D", async () => {
    await render(
      <ShopSignCard
        shopName="Mark Prints"
        subtitle="Davao City"
        status={closed}
        canChange
        onSignPress={() => {}}
        verification={null}
      />,
    );
    const word = screen.getByText("CLOSED");
    expect(word.props.numberOfLines).toBe(1);
  });
});
