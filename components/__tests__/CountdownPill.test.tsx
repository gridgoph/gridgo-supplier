import { act, render } from "@testing-library/react-native";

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
