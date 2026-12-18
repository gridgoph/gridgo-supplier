import { render, screen } from "@testing-library/react-native";

import { JourneyTrack } from "@/components/JourneyTrack";

// dev-vouchercash-20261218 failure 3: at text 2.0 the stage ran off the right edge. The row wraps,
// and the stage may shrink to the space it has instead of overflowing.
it("lets the stage wrap under the step count", async () => {
  await render(<JourneyTrack state="ready_for_dispatch" flow="rider_packs" />);
  const stage = screen.getByText("Pickup & packing");
  expect(stage.props.className).toContain("shrink");
  expect(stage.parent?.props.className ?? "").toContain("flex-wrap");
});
