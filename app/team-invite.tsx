import { Check, Info, X } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { Text, View, type LayoutChangeEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ErrorNotice } from "@/components/ErrorNotice";
import { Pressable } from "@/components/Pressable";
import { SkeletonBlock } from "@/components/Skeleton";
import { TeamQr } from "@/components/team/TeamQr";
import { useTeamViewer } from "@/hooks/useShopTeam";
import { useThemeColors } from "@/hooks/useTheme";
import * as api from "@/lib/api";
import { humanizeApiError, offlineMessage } from "@/lib/apiErrors";
import {
  canIssueRole,
  countdownLabel,
  inviteLifeMs,
  joinTeamLink,
  ROLE_ACCESS,
  type JoinRole,
} from "@/lib/shopTeam";

const ROLES: readonly { value: JoinRole; label: string }[] = [
  { value: "manager", label: "Manager" },
  { value: "staff", label: "Staff" },
];

/** Room under the code for its two lines and the card's padding. */
const QR_CARD_TEXT = 76;
const QR_MAX = 200;
const QR_MIN = 112;

type LiveCode = { link: string; role: JoinRole; endsAt: number };

/**
 * Add to your team (report 628471C9): pick the role first, read what it can
 * do, and let the new person scan the code.
 *
 * The code joins them with exactly that role, at once — no second approval —
 * so it lives one minute (GRIDGO's `refreshSeconds`) and works once. When it
 * runs out this screen asks GRIDGO for the next one by itself. Only an Owner
 * can issue a Manager code; a Manager sees the choice but cannot take it.
 *
 * One phone screen, no page scroll: the code takes whatever height is left.
 */
export default function TeamInviteScreen() {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { role: viewer } = useTeamViewer();
  const [role, setRole] = useState<JoinRole>("staff");
  const [code, setCode] = useState<LiveCode | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [qrRoom, setQrRoom] = useState(0);
  const asked = useRef(0);

  const issue = useCallback(async (forRole: JoinRole) => {
    const ask = ++asked.current;
    try {
      const made = await api.createRoleQr(forRole);
      if (ask !== asked.current) return;
      const at = Date.now();
      setNow(at);
      setProblem(null);
      setCode({ link: joinTeamLink(made.token), role: forRole, endsAt: at + inviteLifeMs(made.invite) });
    } catch (e) {
      if (ask !== asked.current) return;
      setCode(null);
      setProblem(humanizeApiError(e, offlineMessage("make a team QR")));
    }
  }, []);

  // The first code, for the role the screen opens on.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    void issue("staff");
  }, [issue]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // The code ran out: the next one, without a tap — once per code.
  const left = code ? code.endsAt - now : null;
  const renewed = useRef<number | null>(null);
  useEffect(() => {
    if (!code || left == null || left > 0 || renewed.current === code.endsAt) return;
    renewed.current = code.endsAt;
    void issue(code.role);
  }, [code, left, issue]);

  function pickRole(next: JoinRole) {
    if (next === role) return;
    setRole(next);
    setCode(null);
    setProblem(null);
    void issue(next);
  }

  function retry() {
    setProblem(null);
    void issue(role);
  }

  function onQrLayout(event: LayoutChangeEvent) {
    setQrRoom(event.nativeEvent.layout.height);
  }

  const qrSize = Math.max(QR_MIN, Math.min(QR_MAX, Math.floor(qrRoom - QR_CARD_TEXT)));
  const roleName = role === "manager" ? "Manager" : "Staff";

  return (
    <View className="gg-screen gg-page gap-3 pt-2" style={{ paddingBottom: insets.bottom + 16 }}>
      <Text className="text-body-lg text-text-secondary">
        Pick their role first. The QR joins them with exactly that access.
      </Text>

      <View
        className="flex-row gap-1 rounded-card bg-surface-variant p-1"
        accessibilityRole="radiogroup"
        accessibilityLabel="Their role"
      >
        {ROLES.map((option) => {
          const selected = option.value === role;
          const allowed = canIssueRole(viewer, option.value);
          return (
            <Pressable
              key={option.value}
              onPress={() => pickRole(option.value)}
              disabled={!allowed}
              accessibilityRole="radio"
              accessibilityState={{ selected, disabled: !allowed }}
              accessibilityHint={allowed ? undefined : "Only the owner can make managers"}
              className={[
                "min-h-11 flex-1 items-center justify-center rounded-field py-2.5",
                selected ? "bg-action-yellow" : "",
                allowed ? "" : "opacity-50",
              ]
                .filter(Boolean)
                .join(" ")}
              testID={`role-${option.value}`}
            >
              <Text className={selected ? "text-body-lg font-bold text-action-yellow-on" : "text-body-lg text-text-secondary"}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View className="gg-card gap-2 py-3" testID="role-access">
        {ROLE_ACCESS.map((row) => {
          const yes = role === "manager" ? row.manager : row.staff;
          return (
            <View
              key={row.label}
              className="flex-row items-center gap-3"
              accessibilityLabel={`${row.label}: ${yes ? "yes" : "no"}`}
            >
              {yes ? (
                <View className="h-6 w-6 items-center justify-center rounded-pill bg-success">
                  <Check size={14} color={colors.surface} strokeWidth={3} aria-hidden />
                </View>
              ) : (
                <View className="h-6 w-6 items-center justify-center rounded-pill border border-outline">
                  <X size={12} color={colors.textMuted} aria-hidden />
                </View>
              )}
              <Text className={yes ? "text-body-lg text-text-primary" : "text-body-lg text-text-muted"}>{row.label}</Text>
            </View>
          );
        })}
      </View>

      <View className="gg-card min-h-0 flex-1 items-center justify-center gap-1" onLayout={onQrLayout} testID="role-qr">
        {code && code.role === role && left != null && left > 0 ? (
          <>
            <TeamQr value={code.link} size={qrSize} />
            <Text className="mt-1 text-body-lg font-bold text-text-primary">{`Scan to join as ${roleName}`}</Text>
            <Text className="text-body text-text-secondary" accessibilityLiveRegion="polite">
              New code in <Text className="font-bold text-brand">{countdownLabel(left)}</Text> · works once
            </Text>
          </>
        ) : problem ? (
          <View className="w-full">
            <ErrorNotice message={problem} onRetry={retry} />
          </View>
        ) : (
          <>
            <View style={{ width: qrSize, height: qrSize }}>
              <SkeletonBlock className="h-full w-full rounded-card" />
            </View>
            <Text className="mt-1 text-body-lg font-bold text-text-primary">{`Scan to join as ${roleName}`}</Text>
            <Text className="text-body text-text-secondary">Making a new code…</Text>
          </>
        )}
      </View>

      <View className="flex-row items-start gap-2 rounded-card border border-outline px-4 py-3">
        <Info size={16} color={colors.brand} aria-hidden style={{ marginTop: 2 }} />
        <Text className="min-w-0 flex-1 text-body text-text-secondary">
          Only the owner can make managers. Managers can add staff, not other managers. Money stays with the owner.
        </Text>
      </View>

      <View
        className="min-h-12 items-center justify-center rounded-field border border-dashed border-outline"
        accessibilityRole="button"
        accessibilityState={{ disabled: true }}
        accessibilityLabel="Send link, coming soon"
      >
        <Text className="text-body-lg text-text-muted">Send link · Soon</Text>
      </View>
    </View>
  );
}
