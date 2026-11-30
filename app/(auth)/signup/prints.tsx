import { router } from "expo-router";
import { CircleAlert, Minus, Plus, Zap } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Text, useWindowDimensions, View } from "react-native";

import { BusyOverlay } from "@/components/BusyOverlay";
import { ErrorNotice } from "@/components/ErrorNotice";
import { Pressable } from "@/components/Pressable";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SwitchRow } from "@/components/controls/SwitchRow";
import { LineStep } from "@/components/onboarding/LineStep";
import { useGuidedStepDraft } from "@/hooks/useApplyEntry";
import { useThemeColors } from "@/hooks/useTheme";
import { isHomeSignup } from "@/lib/guidedSignup";
import {
  areaHint,
  COLOUR_LINE,
  lineStepLabel,
  priceGridFrom,
  PRICE_ROWS,
  printsStepValue,
  readAreaGuides,
  readyLine,
  resumeRoute,
  STARTING_A3,
  stepPrice,
  TIERS,
  type PriceGrid,
  type PriceRow,
  type Tier,
} from "@/lib/shopOnboarding";
import { useGuidedSignup } from "@/store/guidedSignup";

type Cell = { row: PriceRow; tier: Tier };

/**
 * Step 5 of the line: what the shop prints, at its own prices (report
 * 2EBCAAF0, gridgo-api `docs/SHOP_ONBOARDING_API.md`).
 *
 * Document printing with Express on, three colour tiers for A4 · Short and
 * Long, whole pesos on − / + steppers. The shop keeps the full price. A3 is
 * optional and gets its own row; a home printer never sees it. The hint is
 * GRIDGO's nearest area price guide, or nothing — no market figure is
 * made up on the phone.
 */
export default function SignupPrintsStep() {
  useGuidedStepDraft();
  const signup = useGuidedSignup((s) => s.signup);
  const terms = useGuidedSignup((s) => s.terms);
  const save = useGuidedSignup((s) => s.save);
  const home = isHomeSignup(signup);
  // Below 800 dp tall (a 360 × 740 phone) the same card is drawn tighter, so the
  // whole step still fits without scrolling.
  const compact = useWindowDimensions().height < 800;
  const [grid, setGrid] = useState<PriceGrid>(() => priceGridFrom(signup));
  const [focus, setFocus] = useState<Cell>({ row: "a4", tier: "bw" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const resumed = useRef(Boolean(signup?.steps.prints));

  // A draft read after the screen opened (a cold start) fills the steppers once.
  useEffect(() => {
    if (resumed.current || !signup?.steps.prints) return;
    resumed.current = true;
    setGrid(priceGridFrom(signup));
  }, [signup]);

  const hint = areaHint(readAreaGuides(terms?.areaPriceGuides));
  const autoApprove = terms?.onboardingSettings.autoApproveDocuments === true;
  const rows = PRICE_ROWS.filter((row) => row.value !== "a3" || (!home && grid.a3));

  function nudge(cell: Cell, delta: 1 | -1) {
    setFocus(cell);
    setGrid((current) => {
      const prices = current[cell.row];
      if (!prices) return current;
      return { ...current, [cell.row]: { ...prices, [cell.tier]: stepPrice(prices[cell.tier], delta) } };
    });
  }

  async function next() {
    setError(null);
    setBusy(true);
    const result = await save("prints", printsStepValue(grid, home));
    setBusy(false);
    if (result.status === "ok") router.push(resumeRoute(result.signup, { home, haveContact: true }));
    else if (result.status === "enrolled") router.replace("/setup");
    else setError(result.status === "failed" ? result.message : "Try again in a moment.");
  }

  return (
    <LineStep
      label={lineStepLabel(5)}
      filled={5}
      title="What you print"
      lede="Most students need documents. Set your prices once. Change them any time."
      contentClassName={compact ? "gap-2 pb-2 pt-3" : "gap-3 pb-4 pt-5"}
      overlay={<BusyOverlay visible={busy} label="Saving…" />}
      footer={
        <>
          {error ? <ErrorNotice message={error} /> : null}
          <PrimaryButton label="Continue" hint="Padayon" disabled={busy} onPress={() => void next()} testID="prints-continue" />
        </>
      }
    >
      <View className={compact ? "gap-2 rounded-card border-2 border-action-yellow bg-surface p-3" : "gap-3 rounded-card border-2 border-action-yellow bg-surface p-4"}>
        <View className="flex-row items-center justify-between gap-2">
          <Text className={compact ? "min-w-0 flex-1 text-body-lg font-bold text-text-primary" : "min-w-0 flex-1 text-h3 text-text-primary"} numberOfLines={1}>
            Document printing
          </Text>
          <ExpressBadge />
        </View>
        <Text className="text-body text-text-secondary">
          Set your own price per page. Whole pesos only. You keep the full price.
        </Text>

        <View className={compact ? "gap-1.5" : "gap-2"}>
          <View className="flex-row items-end gap-1.5">
            <Text className="w-16 text-caption font-bold text-text-muted">PAPER</Text>
            {TIERS.map((tier) => (
              <Text key={tier.value} className="flex-1 text-caption font-bold text-text-muted">
                {tier.label.toUpperCase()}
              </Text>
            ))}
          </View>
          {rows.map((row) => (
            <View key={row.value} className="flex-row items-center gap-1.5">
              <Text className="w-16 text-body text-text-primary">{row.label}</Text>
              {TIERS.map((tier) => (
                <PriceStepper
                  key={tier.value}
                  value={grid[row.value]?.[tier.value] ?? 0}
                  focused={focus.row === row.value && focus.tier === tier.value}
                  label={`${row.label} ${tier.label}`}
                  compact={compact}
                  onStep={(delta) => nudge({ row: row.value, tier: tier.value }, delta)}
                />
              ))}
            </View>
          ))}
        </View>

        <HintPanel lines={[hint, COLOUR_LINE].filter((line): line is string => Boolean(line))} />
        <Text className="text-caption text-text-muted" testID="ready-line">
          {readyLine(autoApprove)}
        </Text>
      </View>

      {home ? null : (
        <View className={compact ? "rounded-card border border-outline bg-surface px-3" : "rounded-card border border-outline bg-surface px-4 py-1"}>
          <SwitchRow
            value={Boolean(grid.a3)}
            onChange={(on) => setGrid((current) => ({ ...current, a3: on ? (current.a3 ?? STARTING_A3) : null }))}
            label="I also print A3"
            hint="Optional. You set your own A3 price."
          />
        </View>
      )}

      <Text className="text-body text-text-secondary">More products (tarps, shirts, plans) later from Home.</Text>
    </LineStep>
  );
}

function ExpressBadge() {
  const colors = useThemeColors();
  return (
    <View className="flex-row items-center gap-1 rounded-pill bg-action-yellow px-3 py-1" testID="express-on">
      <Zap size={12} color={colors.actionYellowOn} fill={colors.actionYellowOn} aria-hidden />
      <Text className="text-caption font-bold text-action-yellow-on">EXPRESS ON</Text>
    </View>
  );
}

function HintPanel({ lines }: { lines: string[] }) {
  const colors = useThemeColors();
  return (
    <View className="flex-row gap-2 rounded-card bg-surface-variant px-3 py-2">
      <CircleAlert size={16} color={colors.brand} aria-hidden />
      <Text className="min-w-0 flex-1 text-caption text-text-secondary" testID="price-hint">
        {lines.join(" ")}
      </Text>
    </View>
  );
}

function PriceStepper({
  value,
  focused,
  label,
  compact,
  onStep,
}: {
  value: number;
  focused: boolean;
  label: string;
  compact: boolean;
  onStep: (delta: 1 | -1) => void;
}) {
  const colors = useThemeColors();
  return (
    <View
      accessibilityLabel={`${label}: ₱${value} a page`}
      className={
        (compact ? "h-10 " : "h-12 ") +
        (focused
          ? "flex-1 flex-row items-center justify-between rounded-field border-2 border-action-yellow bg-surface"
          : "flex-1 flex-row items-center justify-between rounded-field border border-outline bg-surface")
      }
    >
      <Pressable
        onPress={() => onStep(-1)}
        accessibilityRole="button"
        accessibilityLabel={`Lower ${label}`}
        hitSlop={8}
        className="h-full w-6 items-center justify-center"
      >
        <Minus size={14} color={colors.textPrimary} strokeWidth={3} aria-hidden />
      </Pressable>
      <Text className="text-body-lg font-bold text-text-primary">{`₱${value}`}</Text>
      <Pressable
        onPress={() => onStep(1)}
        accessibilityRole="button"
        accessibilityLabel={`Raise ${label}`}
        hitSlop={8}
        className="h-full w-6 items-center justify-center"
      >
        <Plus size={14} color={colors.textPrimary} strokeWidth={3} aria-hidden />
      </Pressable>
    </View>
  );
}
