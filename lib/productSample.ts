import { Asset } from "expo-asset";
import { Platform } from "react-native";
import { images } from "@/constants/images";
import type { UploadSource } from "@/lib/fileUploadPolicy";
import { illustration } from "@/lib/productForm";

// Only bundled product art can be a sample. Never fetch a taxonomy image or
// upload a generic placeholder as an example of the shop's work.
export async function productSample(code: string): Promise<UploadSource> {
  const key = illustration(code);
  if (key === "w-tag" || key === "more") throw new Error("No sample for this product.");
  const asset = Asset.fromModule(images.previewProducts[key]);
  const fileName = key + ".png";
  const mimeType = "image/png";
  if (Platform.OS === "web") {
    const response = await fetch(asset.uri);
    if (!response.ok) throw new Error("Sample unavailable.");
    const file = new File([await response.blob()], fileName, { type: mimeType });
    return { uri: asset.uri, file, fileName, mimeType, sizeBytes: file.size };
  }
  // Android may report an already downloaded drawable name. The multipart
  // uploader needs an actual local file, so ask Expo to cache the resource.
  const source =
    Platform.OS === "android" && !asset.uri.includes(":")
      ? new Asset({ name: key, uri: asset.uri, type: "png", hash: asset.hash })
      : asset;
  const { localUri } = await source.downloadAsync();
  if (!localUri) throw new Error("Sample unavailable.");
  return { uri: localUri, fileName, mimeType, sizeBytes: null };
}
