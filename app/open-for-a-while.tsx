import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { router } from "expo-router";

import { ErrorNotice } from "@/components/ErrorNotice";
import { Pressable } from "@/components/Pressable";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { SheetSurface } from "@/components/SheetSurface";
import * as api from "@/lib/api";
import { openChoiceLabel } from "@/lib/shopStatus";
import { useShopStatus } from "@/store/shopStatus";

type Choice = number | "midnight";

/**
 * "Open for a while?" (report 8CBA54AF, screen A1): where a job alert opens.
 * Students near the shop are looking for prints, even with the shop closed, so
 * the owner can open for a set time — GRIDGO's choices (`openOptions`), plus
 * until midnight — and come back to the floor. A temporary opening does not
 * lift an unpaid-week pause. Alerts can be muted here too.
 */
export default function OpenForAWhileSheet() {
  const status = useShopStatus((s) => s.status);
  const saving = useShopStatus((s) => s.saving);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [perDay, setPerDay] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void useShopStatus.getState().load();
    let live = true;
    void api.getShopMoneySettings().then(({ rules }) => {
      if (live && rules) setPerDay(rules.demandAlertsPerDay);
    });
    return () => {
      live = false;
    };
  }, []);

  const choices: Choice[] = status
    ? [...status.openMinutes, ...(status.openUntilMidnight ? (["midnight"] as const) : [])]
    : [];
  const selected = choice ?? (choices.includes(60) ? 60 : (choices[0] ?? null));

  async function openNow() {
    if (selected == null) return;
    setError(null);
    const outcome = await useShopStatus.getState().save({ openFor: selected });
    if (outcome.ok) router.dismissTo("/(tabs)/home");
    else if (outcome.message) setError(outcome.message);
  }

  async function setAlerts(on: boolean) {
    setError(null);
    const outcome = await useShopStatus.getState().save({ printerDemandPings: on });
    if (!outcome.ok && outcome.message) setError(outcome.message);
  }

  if (!status || !choices.length) {
    return (
      <SheetSurface
        title="Open for a while?"
        body={status ? "Opening for a while is not available yet." : "Reading your shop…"}
        footer={<SecondaryButton label="Close" onPress={() => router.back()} />}
      />
    );
  }

  const muted = !status.printerDemandPings;

  return (
    <SheetSurface
      title="Open for a while?"
      footer={
        <>
          <PrimaryButton
            label="Open now · get these jobs"
            disabled={saving}
            onPress={() => void openNow()}
            testID="open-for-a-while-open"
          />
          <View className="flex-row items-center justify-center gap-1 pt-1">
            <Text className="text-caption text-text-muted">
              {muted ? "Job alerts are off ·" : perDay ? `Max ${perDay} alerts a day ·` : "Job alerts are on ·"}
            </Text>
            <Pressable
              onPress={() => void setAlerts(muted)}
              accessibilityRole="button"
              disabled={saving}
              hitSlop={12}
              testID="open-for-a-while-mute"
            >
              <Text className="text-caption text-text-secondary underline">
                {muted ? "Turn on alerts" : "Mute alerts"}
              </Text>
            </Pressable>
          </View>
        </>
      }
    >
      <View className="gap-3">
        <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
          {choices.map((value) => {
            const on = value === selected;
            const label = value === "midnight" ? "Until 12 AM" : openChoiceLabel(value);
            return (
              <Pressable
                key={String(value)}
                onPress={() => setChoice(value)}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                className={
                  on
                    ? "gg-touch items-center justify-center rounded-pill bg-action-yellow px-4"
                    : "gg-touch items-center justify-center rounded-pill border border-outline bg-surface px-4"
                }
                testID={`open-for-${value}`}
              >
                <Text className={on ? "text-body font-bold text-action-yellow-on" : "text-body text-text-primary"}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {error ? <ErrorNotice message={error} /> : null}
      </View>
    </SheetSurface>
  );
}
