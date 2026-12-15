import { router, useFocusEffect, type Href } from "expo-router";
import { ChevronRight, QrCode, Send, Store, UserRound, type LucideIcon } from "lucide-react-native";
import { useCallback, useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { AlertsBell } from "@/components/AlertsBell";
import { EmptyState } from "@/components/EmptyState";
import { ErrorNotice } from "@/components/ErrorNotice";
import { Pressable } from "@/components/Pressable";
import { ScreenHeader } from "@/components/ScreenHeader";
import { SecondaryButton } from "@/components/SecondaryButton";
import { SkeletonList } from "@/components/Skeleton";
import { StatusChip } from "@/components/StatusChip";
import { ShopSwitcher } from "@/components/team/ShopSwitcher";
import { TeamFace } from "@/components/team/TeamFace";
import { useShopTeam, useTeamViewer } from "@/hooks/useShopTeam";
import { useThemeColors } from "@/hooks/useTheme";
import * as api from "@/lib/api";
import { humanizeApiError, offlineMessage } from "@/lib/apiErrors";
import { roleLabel } from "@/lib/shopTeam";
import { confirmSignOut } from "@/lib/signOut";
import { canManageTeam, teamLayout, type TeamPerson } from "@/lib/teamRoster";
import { isShopStaff, useSession } from "@/store/session";
import { askConfirm } from "@/store/sheets";
import { useShopWorker } from "@/store/shopWorker";

/**
 * The Team tab (report 628471C9): the shop's people, and for an Owner or a
 * Manager the ways to add someone.
 *
 * Everyone joins with their own login by scanning a role QR; "Staff without
 * a phone" is the only shared-phone path left. Removing someone is on their
 * card (tap a face). GRIDGO decides what each role receives — Staff get active
 * people only — and refuses every change a role may not make; this screen only
 * leaves out what a role cannot do.
 *
 * My shop (products, hours, account) opens onto the root stack from the
 * masthead shop icon. Sign out sits at the foot of this tab too so every role
 * can reach it without hunting (issue #365).
 */
export default function TeamTab() {
  const colors = useThemeColors();
  const { team, error, reload } = useShopTeam();
  const { role, selfKey } = useTeamViewer();
  const manage = canManageTeam(role);
  const owner = role === "owner";
  const user = useSession((s) => s.user);
  const logout = useSession((s) => s.logout);
  const lockPhone = useShopWorker((s) => s.lock);
  const fallbackShopName = user?.supplierName ?? null;
  const staff = isShopStaff(user);
  const sharedWorker = user?.worker != null;
  const [working, setWorking] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Someone may have joined from the QR while this tab sat behind another.
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  async function act(key: string, run: () => Promise<unknown>, fallback: string) {
    setWorking(key);
    setActionError(null);
    try {
      await run();
    } catch (e) {
      setActionError(humanizeApiError(e, offlineMessage(fallback)));
    } finally {
      setWorking(null);
      void reload();
    }
  }

  async function decline(person: TeamPerson) {
    const ok = await askConfirm({
      question: `Decline ${person.name}?`,
      consequence: "They will need a new QR to ask again.",
      confirmLabel: "Decline",
      cancelLabel: "Keep waiting",
      destructive: true,
    });
    if (ok) await act(person.key, () => api.removeShopMember(person.key), "decline this person");
  }

  const layout = team ? teamLayout(team.people) : null;
  const people = layout ? [...layout.leads, ...layout.staff] : [];

  function openPerson(person: TeamPerson) {
    router.push({ pathname: "/team-person", params: { key: person.key } } as unknown as Href);
  }

  async function signOut() {
    if (await confirmSignOut(staff)) void logout();
  }

  return (
    <View className="gg-screen">
      <ScrollView className="flex-1" contentContainerClassName="gg-page gap-4 pb-6">
        <ScreenHeader
          title="Team"
          right={
            <View className="flex-row items-center gap-1">
              <Pressable
                onPress={() => router.push("/account")}
                accessibilityRole="button"
                accessibilityLabel="My shop"
                className="gg-touch h-11 w-11 items-center justify-center rounded-pill"
                style={({ pressed }) => (pressed ? { opacity: 0.6 } : undefined)}
                testID="team-my-shop"
              >
                <Store size={22} color={colors.textPrimary} aria-hidden />
              </Pressable>
              <AlertsBell />
            </View>
          }
        />

        {user && !sharedWorker ? <ShopSwitcher currentId={user.shopId ?? user.id} /> : null}

        {!team && !error ? <SkeletonList label="Loading your team" count={2} /> : null}
        {error && !team ? (
          <EmptyState title="Your team is not reachable" body={error} actionLabel="Try again" onAction={() => void reload()} />
        ) : null}
        {error && team ? <ErrorNotice message={error} onRetry={() => void reload()} /> : null}
        {actionError ? <ErrorNotice message={actionError} /> : null}

        {team && layout ? (
          <>
            {/* Whose shop, and everyone on it: Owner, Managers, then Staff. */}
            <View className="gg-card gap-3" testID="team-shop-card">
              <Text className="text-h3 text-text-primary" numberOfLines={2}>
                {team.shopName ?? fallbackShopName ?? "Your shop"}
              </Text>
              <View className="flex-row flex-wrap gap-x-3 gap-y-4">
                {people.map((person) => (
                  <FaceTile
                    key={person.key}
                    person={person}
                    self={person.key === selfKey}
                    onPress={() => openPerson(person)}
                  />
                ))}
              </View>
            </View>

            {/* Older app versions still send people who wait for an answer. */}
            {manage && layout.waiting.length ? (
              <View className="gap-3">
                <Text className="text-overline text-text-muted">WANTS TO JOIN</Text>
                {layout.waiting.map((person) => (
                  <View key={person.key} className="gg-card gap-3">
                    <View className="flex-row items-center gap-3">
                      <TeamFace name={person.name} photoFileId={person.photoFileId} size={40} />
                      <Text className="min-w-0 flex-1 text-body-lg font-medium text-text-primary" numberOfLines={2}>
                        {person.name}
                      </Text>
                      <StatusChip tone="warning" icon="clock" label="Waiting" />
                    </View>
                    <View className="flex-row gap-3">
                      <View className="flex-1">
                        <SecondaryButton
                          label="Decline"
                          accessibilityLabel={`Decline ${person.name}`}
                          disabled={working != null}
                          onPress={() => void decline(person)}
                        />
                      </View>
                      <View className="flex-1">
                        <SecondaryButton
                          label="Approve"
                          accessibilityLabel={`Approve ${person.name}`}
                          disabled={working != null}
                          onPress={() =>
                            void act(person.key, () => api.updateShopMember(person.key, { status: "active" }), "approve this person")
                          }
                        />
                      </View>
                    </View>
                  </View>
                ))}
              </View>
            ) : null}

            {manage ? (
              <View className="gap-2">
                <Text className="text-overline text-text-muted">ADD TO YOUR TEAM</Text>
                <View className="gg-card-flush" testID="team-add-options">
                  <OptionRow
                    icon={QrCode}
                    title={owner ? "Add a manager or staff" : "Add staff"}
                    detail="Pick their role · they scan your QR"
                    badge="EASIEST"
                    onPress={() => router.push("/team-invite" as Href)}
                  />
                  <OptionRow
                    icon={Send}
                    title="Send link"
                    detail="Messenger, Viber or text"
                    badge="SOON"
                    disabled
                    divided
                  />
                  {team.hasPinStaff ? (
                    <OptionRow
                      icon={UserRound}
                      title="Staff without a phone"
                      detail="Name and 4-digit PIN on this shop phone"
                      chevron
                      divided
                      onPress={() => router.push("/team-pin" as Href)}
                    />
                  ) : null}
                </View>
                <Text className="text-body text-text-secondary">
                  {owner
                    ? "Managers can change prices, hours and staff. Staff accept and print jobs. Only you see Money. Remove anyone any time."
                    : "Managers can change prices, hours and staff. Staff accept and print jobs. Only the owner sees Money."}
                </Text>
              </View>
            ) : null}
          </>
        ) : null}

        <View className="mt-2">
          {sharedWorker ? (
            // Signing out here would end the shop phone's login for everyone.
            <SecondaryButton label="Switch person" onPress={() => void lockPhone()} />
          ) : (
            <SecondaryButton label="Sign out" onPress={() => void signOut()} />
          )}
        </View>
      </ScrollView>
    </View>
  );
}

function FaceTile({ person, self, onPress }: { person: TeamPerson; self: boolean; onPress: () => void }) {
  const role = roleLabel(person.role);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={self ? `You, ${role}` : `${person.name}, ${role}`}
      className="w-16 items-center gap-1"
      style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
      testID={`team-face-${person.key}`}
    >
      <TeamFace name={person.name} photoFileId={person.photoFileId} size={56} ring={self} />
      <Text className="text-caption font-bold text-text-primary" numberOfLines={1}>
        {self ? "You" : person.name}
      </Text>
      <Text className="-mt-1 text-caption text-text-muted" numberOfLines={1}>
        {role}
      </Text>
    </Pressable>
  );
}

function OptionRow({
  icon: Icon,
  title,
  detail,
  badge,
  chevron = false,
  onPress,
  disabled = false,
  divided = false,
}: {
  icon: LucideIcon;
  title: string;
  detail: string;
  badge?: "EASIEST" | "SOON";
  chevron?: boolean;
  onPress?: () => void;
  disabled?: boolean;
  divided?: boolean;
}) {
  const colors = useThemeColors();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={badge === "SOON" ? `${title}, coming soon` : title}
      accessibilityHint={detail}
      accessibilityState={{ disabled }}
      className={[
        "min-h-16 flex-row items-center gap-3 px-4 py-2.5",
        divided ? "border-t border-outline-subtle" : "",
        disabled ? "opacity-50" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      style={({ pressed }) => (pressed && !disabled ? { opacity: 0.7 } : undefined)}
    >
      <View className="h-11 w-11 items-center justify-center rounded-pill bg-surface-variant">
        <Icon size={20} color={colors.textPrimary} aria-hidden />
      </View>
      <View className="min-w-0 flex-1">
        <Text className="text-body-lg font-bold text-text-primary">{title}</Text>
        <Text className="text-body text-text-secondary">{detail}</Text>
      </View>
      {badge === "EASIEST" ? (
        <View className="rounded-pill bg-action-yellow px-2.5 py-1">
          <Text className="text-caption font-bold text-action-yellow-on">EASIEST</Text>
        </View>
      ) : null}
      {badge === "SOON" ? (
        <View className="rounded-pill bg-surface-variant px-2.5 py-1">
          <Text className="text-caption font-bold text-text-muted">SOON</Text>
        </View>
      ) : null}
      {chevron ? <ChevronRight size={20} color={colors.textMuted} aria-hidden /> : null}
    </Pressable>
  );
}
