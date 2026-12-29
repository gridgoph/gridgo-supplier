import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Linking } from "react-native";

import { RequiredUpdate } from "@/components/RequiredUpdate";
import type { User } from "@/lib/api";
import { useSession } from "@/store/session";

jest.mock("@/lib/buildDistribution", () => ({ installChannel: () => "play" }));
jest.mock("@/components/SupportChatConversation", () => ({
  UpdateSupportConversation: () => null,
}));

it("blocks jobs, opens the installed channel and scopes chat to the current shop", async () => {
  const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
  const owner: User = { id: "owner", name: "", email: "", role: "supplier", verificationStatus: "approved" };
  const refresh = jest.fn(async () => {});
  useSession.setState({ user: owner, refresh });
  await render(<RequiredUpdate />);
  expect(screen.queryByText("Later")).toBeNull();
  await fireEvent.press(screen.getByText("Update now"));
  expect(open).toHaveBeenCalledWith("market://details?id=ph.gridgo.supplier");
  await fireEvent.press(screen.getByText("Chat with GRIDGO"));
  await fireEvent.press(screen.getByText("Back to update"));
  expect(screen.queryByText("Back to update")).toBeNull();
  await fireEvent.press(screen.getByText("Chat with GRIDGO"));
  await act(() => useSession.setState({ user: { ...owner, shopId: "other" } }));
  expect(screen.queryByText("Back to update")).toBeNull();
  await fireEvent.press(screen.getByText("Check again"));
  expect(refresh).toHaveBeenCalled();
  expect(screen.getByText(/Couldn’t check for updates/)).toBeTruthy();
  open.mockRestore();
});
