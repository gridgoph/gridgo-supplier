import { useState, type ReactNode } from "react";
import { Platform, Text, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EmptyState } from "@/components/EmptyState";
import { ErrorNotice } from "@/components/ErrorNotice";
import { FormScrollView } from "@/components/FormScrollView";
import { SecondaryButton } from "@/components/SecondaryButton";
import { SkeletonBlock } from "@/components/Skeleton";
import { spacing } from "@/constants/theme";

type Props = {
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  /** What this screen is for, in a verb. */
  title: string;
  /** One sentence of what taking this step means. Left out where the screen says it beside the action. */
  lede?: string;
  /** The job's name, so the shop always knows what it is acting on. */
  subject?: string;
  children: ReactNode;
  /** The action zone. Exactly one primary control belongs here. */
  footer: ReactNode;
  /** Names what went wrong on the last attempt and how to fix it. */
  actionError?: string | null;
  /**
   * Pin the action under the scroll instead of at its end. Set it on a screen
   * presented as a sheet, where the content can run past the bottom of a short
   * phone and the step's one button must stay on screen. Android only: iOS
   * form sheets can size the first scroll view to the whole sheet and hide a
   * sibling footer, so iOS keeps the action at the end of the scroll.
   *
   * `"always"` pins it on every platform, for a pushed screen (never a form
   * sheet) whose content runs past the fold above its one step: Send for
   * review and Ready for rider pickup sat below an 844-high phone (e2e dev
   * run, 6 Dec, shots 168 and 180).
   */
  pinFooter?: boolean | "always";
  /**
   * A visible way out while the job loads or after its read failed, for a
   * sheet drawn without a header: the footer, with its own way back, only
   * appears once the job is here.
   */
  onClose?: () => void;
};

/**
 * Shared shell for a single-step flow screen.
 *
 * Every flow reads the same way: what you are about to do, the job it applies
 * to, the fields it needs, then one action with room around it. Keeping the
 * rhythm here is what stops four screens drifting into four layouts.
 *
 * On a pushed screen the action lives *inside* the scroll view, and that is
 * what makes the keyboard case simple: one surface moves, so the focused field
 * and the button it leads to are reachable by the same scroll.
 *
 * An Android sheet (`pinFooter`) pins it instead (gridgo-supplier#350): on a 360 × 640
 * phone Start production's content is taller than the sheet, and a button at
 * the end of it sat under the navigation bar where nothing scrolled it into
 * view. The pinned footer stacks the bottom inset on its own padding, rides the
 * keyboard like `OnboardingStep`'s, and the scroll keeps the caret above it.
 */
export function FlowScreen({
  loading,
  error,
  onRetry,
  title,
  lede,
  subject,
  children,
  footer,
  actionError,
  pinFooter = false,
  onClose,
}: Props) {
  const insets = useSafeAreaInsets();
  const [footerHeight, setFooterHeight] = useState(0);

  if (loading) {
    return (
      <View className="gg-screen gg-page pt-4">
        {/* First, so it is on screen at a sheet's first, shorter stop. */}
        {onClose ? (
          <View className="mb-6">
            <SecondaryButton label="Close" onPress={onClose} />
          </View>
        ) : null}
        <View accessibilityRole="progressbar" accessibilityLabel="Loading this job">
          <View className="gap-3">
            <SkeletonBlock className="h-7 w-2/3" />
            <SkeletonBlock className="h-5 w-1/2" />
            <SkeletonBlock className="h-4 w-full" />
          </View>
          <View className="mt-8 gap-4">
            <SkeletonBlock className="h-24 w-full rounded-card" />
            <SkeletonBlock className="h-12 w-full" />
            <SkeletonBlock className="h-12 w-full" />
          </View>
        </View>
      </View>
    );
  }

  if (error) {
    return (
      <View className="gg-screen gg-page justify-center">
        <EmptyState
          title="This job is not reachable"
          body={error}
          actionLabel="Try again"
          onAction={onRetry}
        />
        {onClose ? (
          <View className="mt-4">
            <SecondaryButton label="Close" onPress={onClose} />
          </View>
        ) : null}
      </View>
    );
  }

  const actionErrorBlock = actionError ? (
    <View className="mt-6">
      <ErrorNotice message={actionError} />
    </View>
  ) : null;

  const heading = (
    <View className="gap-2">
      <Text className="text-h2 text-text-primary">{title}</Text>
      {subject ? (
        <Text className="text-body-lg font-medium text-text-primary">{subject}</Text>
      ) : null}
      {lede ? <Text className="text-body text-text-secondary">{lede}</Text> : null}
    </View>
  );

  if (pinFooter === "always" || (pinFooter && Platform.OS === "android")) {
    return (
      <View className="gg-screen">
        <FormScrollView
          contentClassName="gg-page pb-6 pt-4"
          // The footer floats over the end of the content once it rides the
          // keyboard, so the caret clears the buttons too — minus the inset
          // padding the sticky offset gives back while the keys are up.
          bottomOffset={Math.max(footerHeight - insets.bottom, 0) + spacing.md}
        >
          {heading}
          <View className="mt-8 gap-6">{children}</View>
        </FormScrollView>
        {/* `opened` hands back the inset: the navigation bar is under the keyboard while it is up. */}
        <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }}>
          <View
            testID="flow-footer"
            className="gg-page gap-3 border-t border-outline-subtle bg-canvas pt-4"
            style={{ paddingBottom: insets.bottom + spacing.lg }}
            onLayout={(event) => setFooterHeight(event.nativeEvent.layout.height)}
          >
            {/* A pinned action is pressed from the first screenful: its refusal stands beside it. */}
            {actionError ? <ErrorNotice message={actionError} /> : null}
            {footer}
          </View>
        </KeyboardStickyView>
      </View>
    );
  }

  return (
    <View className="gg-screen">
      <FormScrollView contentClassName="gg-page pb-16 pt-4">
        {heading}
        <View className="mt-8 gap-6">{children}</View>
        {actionErrorBlock}
        <View className="mt-8 gap-3">{footer}</View>
      </FormScrollView>
    </View>
  );
}
