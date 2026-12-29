/**
 * React Native with `TextInput` as a phone gets it: NativeWind swaps it for
 * react-native-css's own component, which Jest normally skips. Use it as
 * `jest.mock("react-native", () => require("@/test/nativeTextInput").nativeTextInput())`.
 * The library's component and its native style code run unpatched.
 */
export function nativeTextInput(): object {
  const actual = jest.requireActual("react-native");
  // While the library's component loads or runs, `TextInput` is the plain native one it wraps.
  let inside = false;
  let real: ((props: object) => unknown) | undefined;
  function CssTextInput(props: object) {
    inside = true;
    try {
      real ??= jest.requireActual("react-native-css/components/TextInput").TextInput as (props: object) => unknown;
      return real(props);
    } finally {
      inside = false;
    }
  }
  return new Proxy(actual, { get: (target, key) => (key === "TextInput" && !inside ? CssTextInput : target[key]) });
}
