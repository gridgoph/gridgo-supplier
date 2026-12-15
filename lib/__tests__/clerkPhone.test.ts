import { clerkOffersPhoneNumbers } from "@/lib/clerkPhone";

const mockInstance = jest.fn();
jest.mock("@clerk/expo", () => ({ getClerkInstance: () => mockInstance() }));

const original = global.fetch;
afterEach(() => { global.fetch = original; });

it.each([false, true])("uses the loaded Clerk phone setting (%s) before any browser request", async (enabled) => {
  mockInstance.mockReturnValue({ loaded: true, environment: { userSettings: { attributes: { phone_number: { enabled } } } } });
  global.fetch = jest.fn();
  expect(await clerkOffersPhoneNumbers("")).toBe(enabled);
  expect(global.fetch).not.toHaveBeenCalled();
});

it("keeps a failed read unknown and checks again on retry", async () => {
  mockInstance.mockReturnValue({});
  global.fetch = jest.fn()
    .mockResolvedValueOnce({ ok: false, status: 401 })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ user_settings: { attributes: { phone_number: { enabled: false } } } }) });
  const key = "pk_test_" + btoa("example.com$");
  expect(await clerkOffersPhoneNumbers(key)).toBeNull();
  expect(await clerkOffersPhoneNumbers(key)).toBe(false);
});

it("ignores Clerk’s default false before the environment loads", async () => {
  mockInstance.mockReturnValue({ loaded: false, environment: { userSettings: { attributes: { phone_number: { enabled: false } } } } });
  global.fetch = jest.fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ ok: true, json: async () => ({ user_settings: { attributes: { phone_number: { enabled: true } } } }) });
  const key = "pk_test_" + btoa("example.com$");
  expect(await clerkOffersPhoneNumbers(key)).toBeNull();
  expect(await clerkOffersPhoneNumbers(key)).toBe(true);
});
