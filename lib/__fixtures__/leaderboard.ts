/** An invented board in GRIDGO's shape (gridgo-api docs/SHOP_LEADERBOARDS_API.md). */
export function sampleBoard(overrides: Record<string, unknown> = {}, own: Record<string, unknown> = {}) {
  return {
    period: { kind: "week", startAt: "2026-11-29T16:00:00.000Z", endAt: "2026-12-06T16:00:00.000Z" },
    radiusKm: 5,
    minimumOrders: 5,
    monthlyTopCount: 3,
    own: {
      supplierId: "sup_own",
      name: "Sample Print Hub",
      printerType: "shop",
      rank: 4,
      score: 86.04,
      orderCount: 17,
      ordersToQualify: 0,
      unrankedReason: null,
      declines: 3,
      missed: 0,
      acceptance: { offered: 18, accepted: 17, declined: 1, timedOut: 0, rate: 0.9444 },
      parts: {
        stars: { weight: 40, value: 4.8, normalized: 96, contribution: 38.4, samples: 10 },
        acceptance: { weight: 30, value: 94.44, normalized: 94.44, contribution: 28.33, samples: 18 },
        onTime: { weight: 20, value: 97, normalized: 97, contribution: 19.4, samples: 17 },
        answerSpeed: { weight: 10, value: 20.4, normalized: 66, contribution: 6.6, samples: 18 },
      },
      gap: { nextRank: 3, scorePoints: 1.96, acceptedOrdersToPass: 3, assumption: "other_score_parts_and_competitors_unchanged" },
      ...own,
    },
    rows: [
      { supplierId: "sup_b", name: "Sample Copy Corner", printerType: "shop", rank: 1, score: 94.2, stars: 4.9, acceptedPercent: 99, onTimePercent: 98, orderCount: 30, isOwn: false },
      { supplierId: "sup_own", name: "Sample Print Hub", printerType: "shop", rank: 4, score: 86.04, stars: 4.8, acceptedPercent: 94.44, onTimePercent: 97, orderCount: 17, isOwn: true },
      { supplierId: "sup_c", name: "Sample Barangay", printerType: "home", rank: 2, score: 91, stars: 4.9, acceptedPercent: 96, onTimePercent: null, orderCount: 12, isOwn: false },
      { supplierId: "sup_d", name: "Sample Ink Shop", printerType: "shop", rank: 3, score: 88, stars: null, acceptedPercent: 95, onTimePercent: 90, orderCount: 9, isOwn: false },
    ],
    ...overrides,
  };
}
