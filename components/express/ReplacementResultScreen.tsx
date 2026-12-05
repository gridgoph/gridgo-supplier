import { router } from "expo-router";
import { FlowScreen } from "@/components/FlowScreen";
import { PrimaryButton } from "@/components/PrimaryButton";

export function ReplacementResultScreen({ title, body }: { title: string; body: string }) {
  return (
    <FlowScreen title={title} lede={body} loading={false} error={null} onRetry={() => {}}
      footer={<PrimaryButton label="Back to jobs" onPress={() => router.navigate("/(tabs)/jobs")} />}>
      {null}
    </FlowScreen>
  );
}
