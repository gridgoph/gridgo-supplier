/**
 * Make a big photo smaller on the phone before it is sent.
 *
 * Which files and how far is `photoPlan` (`lib/photoPlan.ts`); this only does
 * the work, the way gridgo-client `lib/upload/compress.ts` does. The decoder
 * applies the photo's EXIF orientation, so the smaller copy stands the way the
 * camera held it. Anything that goes wrong here sends the file as picked: a
 * photo that could not be shrunk is still a photo GRIDGO can take.
 *
 * Expo web has no manipulator, so a browser sends its file as picked.
 */

import { Platform } from "react-native";

import { jpegName, photoPlan, pngName, resizeTarget } from "@/lib/photoPlan";

type Manipulator = typeof import("expo-image-manipulator");

export type PhotoSource = {
  uri: string;
  name: string;
  mimeType: string | null;
  size: number | null;
  /** A browser `File`: sent as picked. */
  file?: unknown;
};

let manipulator: Manipulator | null | undefined;
let jestManipulator = false;

function loadManipulator(): Manipulator | null {
  if (manipulator !== undefined) return manipulator;
  manipulator = null;
  // jest-expo answers for every native module; a test opts in with `jest.mock`.
  if (Platform.OS === "web" || (typeof process !== "undefined" && process.env.JEST_WORKER_ID && !jestManipulator)) {
    return manipulator;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { requireOptionalNativeModule } = require("expo-modules-core") as {
      requireOptionalNativeModule: (name: string) => unknown;
    };
    // An APK built before this module was added has no native side.
    if (!requireOptionalNativeModule("ExpoImageManipulator")) return manipulator;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    manipulator = require("expo-image-manipulator") as Manipulator;
  } catch {
    manipulator = null;
  }
  return manipulator;
}

/** Whether this pick will be made smaller before it is sent. */
export function willShrinkPhoto(source: PhotoSource, purpose: string): boolean {
  return !source.file && photoPlan(purpose, source) != null && loadManipulator() != null;
}

/** A retry of the same picked photo reuses the smaller copy already made. */
const prepared = new Map<string, PhotoSource>();

export async function preparePhoto<T extends PhotoSource>(source: T, purpose: string): Promise<T> {
  const plan = photoPlan(purpose, source);
  if (!plan || source.file) return source;
  const cacheKey = `${purpose}|${source.uri}`;
  const cached = prepared.get(cacheKey);
  if (cached) return { ...source, ...cached };
  const native = loadManipulator();
  if (!native) return source;
  try {
    const { ImageManipulator, SaveFormat } = native;
    const original = await ImageManipulator.manipulate(source.uri).renderAsync();
    const target = resizeTarget(original.width, original.height, plan.longEdge);
    const image = target
      ? await ImageManipulator.manipulate(source.uri).resize(target).renderAsync()
      : original;
    // A PNG keeps its format (and its transparency); it gains from the resize.
    const png = plan.format === "png";
    const saved = await image.saveAsync(
      png ? { format: SaveFormat.PNG } : { compress: plan.quality, format: SaveFormat.JPEG },
    );
    const result: PhotoSource = {
      uri: saved.uri,
      name: png ? pngName(source.name) : jpegName(source.name),
      mimeType: png ? "image/png" : "image/jpeg",
      // The picked size is the big photo's: left unknown, so the send weighs
      // the smaller copy itself before checking its limit.
      size: null,
    };
    prepared.set(cacheKey, result);
    return { ...source, ...result };
  } catch {
    return source;
  }
}

/** Test hook: forget the smaller copies made so far and the module lookup. */
export function resetPhotoCompress({ manipulatorInJest = false } = {}): void {
  prepared.clear();
  manipulator = undefined;
  jestManipulator = manipulatorInJest;
}
