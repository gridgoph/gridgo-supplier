import { View } from "react-native";
import { router } from "expo-router";
import { FlowScreen } from "@/components/FlowScreen";
import { OrderReference } from "@/components/OrderReference";
import { PrimaryButton } from "@/components/PrimaryButton";

type Props = { title: string; body: string; id?: string; subject?: string };

/** A replacement's outcome after access is withdrawn: what happened, and to which job. */
export function ReplacementResultScreen({ title, body, id, subject }: Props) {
  return (
    <FlowScreen title={title} subject={subject} lede={body} loading={false} error={null} onRetry={() => {}}
      footer={<PrimaryButton label="Back to jobs" onPress={() => router.navigate("/(tabs)/jobs")} />}>
      {id ? <View className="flex-row"><OrderReference id={id} /></View> : null}
    </FlowScreen>
  );
}
