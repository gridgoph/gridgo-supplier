import { fireEvent, render, screen } from "@testing-library/react-native";

import { ThemeToggle } from "@/components/ThemeToggle";
import { setThemePreference, useThemeName } from "@/hooks/useTheme";

jest.mock("@/hooks/useTheme", () => ({
  ...jest.requireActual("@/hooks/useTheme"),
  useThemeName: jest.fn(),
  setThemePreference: jest.fn(),
}));

function expectPill(dark: boolean) {
  const toggle = screen.getByRole("switch", { name: "Dark screen", checked: dark });
  expect(toggle.props.className.split(" ")).toEqual(
    expect.arrayContaining(["rounded-pill", "border", "border-outline", "bg-surface-variant"]),
  );
  // Jest doesn't flatten layout-only views like the native renderer does.
  expect(toggle.props.collapsableChildren).toBe(false);
  const dots = toggle.queryAll((node) => node.type === "View");
  expect(dots).toHaveLength(2);
  for (const dot of dots) expect(dot.props.className).toContain("rounded-pill");
  expect(dots[dark ? 1 : 0].props.className).toContain("bg-surface-high");
  expect(dots[dark ? 0 : 1].props.className).not.toContain("bg-surface-high");
  return toggle;
}

it("keeps the pill and both dots rounded while pressed and across theme changes", async () => {
  jest.mocked(useThemeName).mockReturnValue("light");
  await render(<ThemeToggle />);

  for (const theme of ["light", "dark"] as const) {
    const dark = theme === "dark";
    const next = dark ? "light" : "dark";
    await fireEvent(expectPill(dark), "pressIn");
    const pressed = expectPill(dark);
    expect(pressed).toHaveStyle({ opacity: 0.7 });
    await fireEvent(pressed, "pressOut");
    await fireEvent.press(pressed);
    expect(setThemePreference).toHaveBeenLastCalledWith(next);
    jest.mocked(useThemeName).mockReturnValue(next);
    await screen.rerender(<ThemeToggle />);
    expectPill(!dark);
  }
});
