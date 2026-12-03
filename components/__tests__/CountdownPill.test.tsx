import { act, render, screen } from "@testing-library/react-native";

import { CountdownPill, EXPIRED_RETRY_MS, MAX_RETRIES } from "@/components/express/CountdownPill";
import { resetServerClock } from "@/lib/serverClock";

/** An expired pill asks its screen to read GRIDGO again, a bounded number of times. */

beforeEach(() => {
  jest.useFakeTimers();
  resetServerClock(0);
});
afterEach(() => {
  jest.useRealTimers();
});

it("reads again at most MAX_RETRIES times after the time runs out", async () => {
  const onExpire = jest.fn();
  const view = await render(
    <CountdownPill deadlineAt={new Date(Date.now() - 1000).toISOString()} purpose="left" onExpire={onExpire} />,
  );
  expect(onExpire).toHaveBeenCalledTimes(1);
  await act(async () => {
    jest.advanceTimersByTime(EXPIRED_RETRY_MS * (MAX_RETRIES + 5));
  });
  expect(onExpire).toHaveBeenCalledTimes(MAX_RETRIES);
  await view.unmount();
});

it("stops reading when the pill goes away", async () => {
  const onExpire = jest.fn();
  const view = await render(
    <CountdownPill deadlineAt={new Date(Date.now() - 1000).toISOString()} purpose="left" onExpire={onExpire} />,
  );
  await view.unmount();
  await act(async () => {
    jest.advanceTimersByTime(EXPIRED_RETRY_MS * 4);
  });
  expect(onExpire).toHaveBeenCalledTimes(1);
});

it("says Checking… rather than 0:00 when the time ran out on a phone that cannot read GRIDGO's clock", async () => {
  resetServerClock(0, false);
  const view = await render(
    <CountdownPill deadlineAt={new Date(Date.now() - 1000).toISOString()} purpose="left to agree a price" testID="pill" />,
  );
  expect(screen.getByTestId("pill-time")).toHaveTextContent("Checking…");
  expect(screen.getByTestId("pill").props.accessibilityLabel).toBe("Checking the time left with GRIDGO");
  await view.unmount();
});

it("says 0:00 on a phone that knows GRIDGO's clock", async () => {
  resetServerClock(0, true);
  const view = await render(
    <CountdownPill deadlineAt={new Date(Date.now() - 1000).toISOString()} purpose="left to agree a price" testID="pill" />,
  );
  expect(screen.getByTestId("pill-time")).toHaveTextContent("0:00");
  await view.unmount();
});

it("shows no figure at all on a phone that cannot read GRIDGO's clock, even with time left", async () => {
  resetServerClock(0, false);
  const view = await render(
    <CountdownPill deadlineAt={new Date(Date.now() + 240_000).toISOString()} purpose="left to agree a price" testID="pill" />,
  );
  expect(screen.getByTestId("pill-time")).toHaveTextContent("Checking…");
  await view.unmount();
});
