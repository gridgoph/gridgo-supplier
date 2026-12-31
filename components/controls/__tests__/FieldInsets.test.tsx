import fs from "node:fs";
import path from "node:path";

import { render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { colors } from "@/constants/theme";
import { ShopLocationPicker } from "@/components/ShopLocationPicker";
import { MoneyField } from "@/components/controls/MoneyField";
import { NoteField } from "@/components/controls/NoteField";
import { PasswordField } from "@/components/controls/PasswordField";
import { TextField } from "@/components/controls/TextField";
import { Field } from "@/components/previewProducts/Controls";

jest.mock("react-native-webview", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { View } = jest.requireActual<typeof import("react-native")>("react-native");

  const WebView = React.forwardRef((_props, ref) => {
    React.useImperativeHandle(ref, () => ({ injectJavaScript: () => undefined }));
    return React.createElement(View);
  });
  WebView.displayName = "MockWebView";

  return { WebView };
});

const ROOT = path.resolve(__dirname, "../../..");
const MINIMUM_TEXT_INSET = 16;

function flattenedInputStyle(accessibilityLabel: string): Record<string, unknown> {
  return StyleSheet.flatten(screen.getByLabelText(accessibilityLabel).props.style) ?? {};
}

function expectNativeInset(accessibilityLabel: string, vertical: "center" | "top" = "center") {
  const style = flattenedInputStyle(accessibilityLabel);

  expect(style.paddingStart).toEqual(expect.any(Number));
  expect(style.paddingStart).toBeGreaterThanOrEqual(MINIMUM_TEXT_INSET);
  expect(style.paddingEnd).toEqual(expect.any(Number));
  expect(style.paddingEnd).toBeGreaterThanOrEqual(MINIMUM_TEXT_INSET);
  expect(style.includeFontPadding).toBe(false);
  expect(style.textAlignVertical).toBe(vertical);
}

describe("field text insets", () => {
  it("keeps horizontal padding out of gg-field so NativeWind cannot clobber native insets", () => {
    const css = fs.readFileSync(path.join(ROOT, "global.css"), "utf8");
    const utility = css.match(/@utility gg-field\s*\{([^}]*)\}/)?.[1];

    expect(utility).toBeDefined();
    expect(utility).not.toMatch(/\b(?:p|px|ps|pe|pl|pr)-/);
  });

  it("applies the inset to the native TextInput, not only its wrapper", async () => {
    await render(
      <TextField
        value="Gridgo Press"
        onChange={jest.fn()}
        placeholder="Shop name"
        accessibilityLabel="Shop name"
      />,
    );

    expectNativeInset("Shop name");
  });

  it("gives password text the same inset without removing the trailing control", async () => {
    await render(
      <PasswordField
        value="secret-value"
        onChange={jest.fn()}
        placeholder="Your password"
        accessibilityLabel="Password"
      />,
    );

    expectNativeInset("Password");
    expect(screen.getByLabelText("Show Password")).toBeTruthy();
  });

  it("applies native insets to compound money fields", async () => {
    await render(
      <MoneyField value="1250" onChange={jest.fn()} accessibilityLabel="Supplier price" />,
    );

    expectNativeInset("Supplier price");
  });

  it("gives the preview price input the outline and keeps the currency overlay transparent to taps", async () => {
    await render(
      <MoneyField size="product" value="" onChange={jest.fn()} accessibilityLabel="Your price" />,
    );
    const field = screen.getByLabelText("Your price");
    expect(field.props.className).toContain("gg-field");
    expect(field.props.placeholderTextColor).toBe(colors.light.textSecondary);
    expect(screen.getByText("₱").parent?.props.pointerEvents).toBe("none");
  });

  it("applies native insets without vertically centering multiline notes", async () => {
    await render(
      <NoteField
        value=""
        onChange={jest.fn()}
        placeholder="Reason for the delay"
        accessibilityLabel="Delay note"
      />,
    );

    expectNativeInset("Delay note", "top");
  });

  it("applies native insets to both shop-location fields", async () => {
    await render(
      <ShopLocationPicker
        pin={{ lat: 7.0731, lng: 125.6128, label: "GRIDGO Press" }}
        onChange={jest.fn()}
      />,
    );

    // Icon sits in a 48dp well; anything smaller draws the first letter under it.
    const search = flattenedInputStyle("Search for your shop's address");
    expect(search.paddingStart).toBeGreaterThanOrEqual(48);
    expect(search.paddingLeft).toBeGreaterThanOrEqual(48);
    expect(search.includeFontPadding).toBe(false);
    expect(search.textAlignVertical).toBe("center");

    expectNativeInset("Address at this pin", "top");
  });

  it("applies native insets to preview product editor single-line and multiline fields", async () => {
    await render(
      <>
        <Field label="Product name" value="Key rings" placeholder="Name" onChange={jest.fn()} />
        <Field
          label="What the client should prepare"
          value=""
          placeholder="Optional"
          multiline
          onChange={jest.fn()}
        />
      </>,
    );

    expectNativeInset("Product name");
    expectNativeInset("What the client should prepare", "top");
  });
});
