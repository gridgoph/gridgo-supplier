import { Platform } from "react-native";

import { preparePhoto, resetPhotoCompress, willShrinkPhoto } from "@/lib/photoCompress";
import { COMPRESS_MIN_BYTES, jpegName, photoPlan, resizeTarget } from "@/lib/photoPlan";

const mockSaves: Array<{ compress?: number; format: string }> = [];
const mockRenders: Array<{ uri: string; resize?: { width?: number; height?: number } }> = [];
let mockShape = { width: 4000, height: 3000 };

jest.mock("expo-modules-core", () => ({
  ...jest.requireActual("expo-modules-core"),
  requireOptionalNativeModule: (name: string) => (name === "ExpoImageManipulator" ? {} : null),
}));
jest.mock("expo-image-manipulator", () => ({
  SaveFormat: { JPEG: "jpeg", PNG: "png" },
  ImageManipulator: {
    manipulate: (uri: string) => {
      const step: { uri: string; resize?: { width?: number; height?: number } } = { uri };
      const context = {
        resize: (size: { width?: number; height?: number }) => {
          step.resize = size;
          return context;
        },
        renderAsync: async () => {
          mockRenders.push(step);
          return {
            // The decoder has applied EXIF orientation: these are the upright pixels.
            width: mockShape.width,
            height: mockShape.height,
            saveAsync: async (options: { compress?: number; format: string }) => (mockSaves.push(options), {
              uri: `file:///cache/small-${mockRenders.length}.jpg`,
              options,
            }),
          };
        },
      };
      return context;
    },
  },
}));

const big = { uri: "file:///dcim/IMG_0001.JPG", name: "IMG_0001.JPG", mimeType: "image/jpeg", size: 5_400_000 };
const originalOS = Platform.OS;

beforeEach(() => {
  Platform.OS = "android";
  mockRenders.length = 0;
  mockSaves.length = 0;
  mockShape = { width: 4000, height: 3000 };
  resetPhotoCompress({ manipulatorInJest: true });
});

afterAll(() => {
  Platform.OS = originalOS;
});

describe("photoPlan", () => {
  it("shrinks big photos to a 2048 px long edge at JPEG 0.8", () => {
    expect(photoPlan("production_photo", big)).toEqual({ longEdge: 2048, quality: 0.8, format: "jpeg" });
    expect(photoPlan("supplier_payout_qr", big)).toEqual({ longEdge: 2048, quality: 0.8, format: "jpeg" });
    expect(photoPlan("support_chat_image", big)).toEqual({ longEdge: 2048, quality: 0.8, format: "jpeg" });
  });

  it("keeps more pixels for verification papers", () => {
    expect(photoPlan("verification_document", big)?.longEdge).toBe(2560);
  });

  it("never touches a PDF, artwork or a small photo", () => {
    expect(photoPlan("fulfilment_proof", { ...big, mimeType: "application/pdf", name: "proof.pdf" })).toBeNull();
    expect(photoPlan("verification_document", { mimeType: null, name: "permit.pdf", size: 9_000_000 })).toBeNull();
    expect(photoPlan("artwork", big)).toBeNull();
    // Die-lines and templates GRIDGO builds a product from are artwork too.
    expect(photoPlan("product_setup", big)).toBeNull();
    expect(photoPlan("product_setup", { ...big, mimeType: "image/png", name: "dieline.png" })).toBeNull();
    expect(photoPlan("production_photo", { ...big, size: COMPRESS_MIN_BYTES - 1 })).toBeNull();
    expect(photoPlan("production_photo", { ...big, size: null })).toBeNull();
  });

  it("always re-encodes HEIC, which GRIDGO refuses", () => {
    expect(photoPlan("production_photo", { mimeType: "image/heic", name: "a.heic", size: 400_000 })).not.toBeNull();
  });

  it("reads the name when the type is generic", () => {
    expect(photoPlan("production_photo", { ...big, mimeType: "application/octet-stream" })).not.toBeNull();
  });

  it("resizes on the long edge, landscape or portrait", () => {
    expect(resizeTarget(4000, 3000, 2048)).toEqual({ width: 2048 });
    expect(resizeTarget(3000, 4000, 2048)).toEqual({ height: 2048 });
    expect(resizeTarget(1600, 1200, 2048)).toBeNull();
    expect(jpegName("IMG_1.HEIC")).toBe("IMG_1.jpg");
  });
});

describe("preparePhoto", () => {
  it("sends a 12 MP photo as a 2048 px JPEG and leaves its size to be weighed", async () => {
    const out = await preparePhoto(big, "production_photo");
    expect(mockSaves.at(-1)).toEqual({ compress: 0.8, format: "jpeg" });
    expect(mockRenders.map((r) => r.resize)).toEqual([undefined, { width: 2048 }]);
    expect(out).toEqual({ uri: "file:///cache/small-2.jpg", name: "IMG_0001.jpg", mimeType: "image/jpeg", size: null });
  });

  it("follows the upright mockShape, so a portrait photo is resized by height", async () => {
    mockShape = { width: 3000, height: 4000 };
    await preparePhoto(big, "finished_product_photo");
    expect(mockRenders[1].resize).toEqual({ height: 2048 });
  });

  it("re-encodes without resizing a photo already inside the long edge", async () => {
    mockShape = { width: 1800, height: 1200 };
    const out = await preparePhoto(big, "supplier_payout_qr");
    expect(mockRenders).toHaveLength(1);
    expect(out.mimeType).toBe("image/jpeg");
  });

  it("keeps a PNG as a PNG, so a clear logo or QR background stays clear", async () => {
    const png = { uri: "file:///cache/qr.png", name: "qr.png", mimeType: "image/png", size: 3_000_000 };
    expect(photoPlan("supplier_payout_qr", png)?.format).toBe("png");
    expect(photoPlan("supplier_shop_image", { ...png, mimeType: null })?.format).toBe("png");
    const out = await preparePhoto(png, "supplier_payout_qr");
    expect(out).toMatchObject({ name: "qr.png", mimeType: "image/png" });
    expect(mockSaves.at(-1)).toEqual({ format: "png" });
  });

  it("reuses the smaller copy on a retry", async () => {
    const first = await preparePhoto(big, "production_photo");
    const again = await preparePhoto(big, "production_photo");
    expect(again.uri).toBe(first.uri);
    expect(mockRenders).toHaveLength(2);
  });

  it("returns a document and a browser file untouched", async () => {
    const pdf = { ...big, mimeType: "application/pdf", name: "permit.pdf" };
    await expect(preparePhoto(pdf, "verification_document")).resolves.toBe(pdf);
    const web = { ...big, file: {} };
    await expect(preparePhoto(web, "production_photo")).resolves.toBe(web);
    expect(mockRenders).toHaveLength(0);
  });

  it("sends the photo as picked when the phone cannot shrink it", async () => {
    Platform.OS = "web";
    await expect(preparePhoto(big, "production_photo")).resolves.toBe(big);
    expect(willShrinkPhoto(big, "production_photo")).toBe(false);
  });

  it("says ahead of time which picks will shrink", () => {
    expect(willShrinkPhoto(big, "supplier_payout_qr")).toBe(true);
    expect(willShrinkPhoto({ ...big, size: 200_000 }, "supplier_payout_qr")).toBe(false);
  });
});
