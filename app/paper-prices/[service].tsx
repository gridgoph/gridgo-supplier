import { Redirect, useLocalSearchParams, type Href } from "expo-router";

import { PaperScreen } from "@/components/paper/PaperScreen";
import { services } from "@/lib/paperPrices";

export default function PaperService() {
  const { service } = useLocalSearchParams<{ service: string }>();
  const selected = services.find(key => key === service);
  return selected ? <PaperScreen service={selected} /> : <Redirect href={"/paper-prices" as Href} />;
}
