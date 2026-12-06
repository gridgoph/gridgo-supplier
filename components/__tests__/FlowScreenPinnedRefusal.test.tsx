import { render, screen, within } from "@testing-library/react-native";
import { Text } from "react-native";

import { FlowScreen } from "@/components/FlowScreen";

/**
 * A pinned action is pressed from the first screenful, so its refusal must be
 * where the button is: at the bottom of a long body it was out of view at
 * 360×640, and the same button came back with no visible reason.
 */
it("shows a pinned action's refusal beside the action", async () => {
  await render(
    <FlowScreen loading={false} error={null} onRetry={jest.fn()} title="Rider pickup" pinFooter="always"
      actionError="GRIDGO could not mark this job ready." footer={<Text>Ready for rider pickup</Text>}>
      <Text>Body</Text>
    </FlowScreen>,
  );
  const footer = screen.getByTestId("flow-footer");
  expect(within(footer).getByText("GRIDGO could not mark this job ready.")).toBeTruthy();
  expect(screen.getAllByText("GRIDGO could not mark this job ready.")).toHaveLength(1);
});

it("keeps an unpinned screen's refusal under the body, where its action is", async () => {
  await render(
    <FlowScreen loading={false} error={null} onRetry={jest.fn()} title="Accept"
      actionError="Refused." footer={<Text>Accept</Text>}>
      <Text>Body</Text>
    </FlowScreen>,
  );
  expect(screen.getAllByText("Refused.")).toHaveLength(1);
});
