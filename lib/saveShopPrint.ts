import { Directory, File, Paths } from "expo-file-system";
import { Platform, Share } from "react-native";

import { downloadShopPrint } from "@/lib/api";
import { printTypes, type ShopPrint } from "@/lib/shopCode";

/** Only the authenticated response bytes leave the API client. */
export async function saveShopPrint(file: ShopPrint, code: string, current: () => boolean) {
  const name = `GRIDGO-${code}-${file}`;
  const mime = printTypes[file];
  let folder: Directory | undefined;
  if (Platform.OS === "android") {
    try {
      folder = await Directory.pickDirectoryAsync();
    } catch (error) {
      if ((error as { code?: string })?.code === "ERR_PICKER_CANCELLED") return false;
      throw error;
    }
  }
  // The account or access may have changed while the system picker was open.
  if (!current()) return false;
  const data = await downloadShopPrint(file);
  if (!current()) return false;
  if (folder) {
    const destination = folder.createFile(name, mime);
    destination.write(new Uint8Array(data));
  } else if (Platform.OS === "ios") {
    const temporary = new File(Paths.cache, name);
    try {
      temporary.write(new Uint8Array(data));
      const result = await Share.share({ url: temporary.uri });
      return result.action === Share.sharedAction;
    } finally {
      if (temporary.exists) temporary.delete();
    }
  } else {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([data], { type: mime }));
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return true;
}
