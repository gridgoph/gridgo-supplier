import { useReadVersion } from "@/hooks/useReadVersion";
import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import { useCallback, useMemo, useState } from "react";
import { RefreshControl, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";

import { EmptyState } from "@/components/EmptyState";
import { ErrorNotice } from "@/components/ErrorNotice";
import { FormScrollView } from "@/components/FormScrollView";
import { JobCard } from "@/components/JobCard";
import { JobDocketRail } from "@/components/JobDocketRail";
import { LinkPill } from "@/components/LinkPill";
import { AlertsBell } from "@/components/AlertsBell";
import { ChatButton } from "@/components/ChatButton";
import { ScreenHeader } from "@/components/ScreenHeader";
import { SectionHeader } from "@/components/SectionHeader";
import { SkeletonList } from "@/components/Skeleton";
import { TourTarget } from "@/components/TourTarget";
import { useTourScreen } from "@/hooks/useTourScreen";
import * as api from "@/lib/api";
import { humanizeApiError, offlineMessage } from "@/lib/apiErrors";
import {
  DEFAULT_JOB_BOARD_QUERY,
  emptyJobBoardCopy,
  filterJobs,
  isJobBoardNarrowed,
  jobStageCounts,
  type JobBoardQuery,
} from "@/lib/jobBoard";
import { needsSupplierAction, needsYouTag } from "@/lib/jobState";
import { byFinishedNewest, isTerminalJob } from "@/lib/jobFinish";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { useThemeColors } from "@/hooks/useTheme";
import { isShopStaff, useSession } from "@/store/session";

/**
 * Every job GRIDGO has matched to this shop.
 *
 * Split by whether the shop has to do something, because that is the only
 * question a supplier opens this tab to answer. Work GRIDGO has closed
 * (completed, paid out or cancelled) and that asks nothing more of the shop
 * sits apart under Finished, newest first: it is not in flight.
 */
export default function JobsScreen() {
  const colors = useThemeColors();
  const staff = useSession((s) => isShopStaff(s.user));
  const [jobs, setJobs] = useState<api.Order[]>([]);
  const [query, setQuery] = useState<JobBoardQuery>(DEFAULT_JOB_BOARD_QUERY);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const nextRead = useReadVersion();
  const reload = useCallback(async () => {
    const current = nextRead();
    setLoading(true);
    try {
      const list = await api.listJobs();
      if (!current()) return;
      setJobs(list);
      setError(null);
      setLoaded(true);
    } catch (e) {
      if (!current()) return;
      setError(humanizeApiError(e, offlineMessage("load your jobs")));
    } finally {
      if (current())
      setLoading(false);
    }
  }, [nextRead]);

  useLiveRefresh(["jobs", "orders", "dispatch", "escalations", "claims"], reload);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  const counts = useMemo(() => jobStageCounts(jobs), [jobs]);
  const visible = useMemo(() => filterJobs(jobs, query), [jobs, query]);
  const { waiting, running, finished } = useMemo(() => {
    const waiting = visible.filter(needsSupplierAction);
    const rest = visible.filter((j) => !needsSupplierAction(j));
    const closed = rest.filter(isTerminalJob);
    return {
      waiting,
      running: rest.filter((j) => !isTerminalJob(j)),
      // Under a chosen sort the shop's order stands; by due date, the newest finish leads.
      finished: query.sort === "due_first" ? byFinishedNewest(closed) : closed,
    };
  }, [visible, query.sort]);
  const narrowed = isJobBoardNarrowed(query);
  const emptyDocket = loaded && !error && jobs.length > 0 && visible.length === 0;
  const emptyCopy = emptyDocket ? emptyJobBoardCopy(query) : null;

  const { refreshing, onRefresh } = usePullToRefresh(reload);
  const firstLoad = loading && !loaded;
  // The tour lights where jobs land, so it waits for the list to arrive.
  useTourScreen("jobs", !firstLoad);

  return (
    <View className="gg-screen">
      <FormScrollView
        contentClassName="gg-page pb-10"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.textMuted}
          />
        }
      >
        <ScreenHeader
          title="All jobs"
          back={{ label: "To do", onPress: () => router.navigate("/(tabs)/home") }}
          right={
            <View className="flex-row items-center">
              <ChatButton />
              <AlertsBell />
            </View>
          }
        />

        {/* The rest of To do: the week, for the Owner who sets it. */}
        {staff ? null : (
          <TourTarget step="jobs.scheduleTab" className="mb-4 self-start">
            <LinkPill label="Schedule" onPress={() => router.push("/(tabs)/schedule")} testID="jobs-schedule" />
          </TourTarget>
        )}

        {loaded && jobs.length > 0 ? (
          <JobDocketRail
            query={query}
            counts={counts}
            shown={visible.length}
            total={jobs.length}
            onChange={setQuery}
          />
        ) : null}

        {firstLoad ? (
          <SkeletonList label="Loading your assignments" count={3} sectioned />
        ) : null}

        {/* Where a matched job lands: what the tour lights on this tab. */}
        <TourTarget step="jobs.list">
          {error && !loaded ? (
            <EmptyState
              title="Jobs are not reachable"
              body={error}
              actionLabel="Try again"
              onAction={() => void reload()}
            />
          ) : error ? (
            <View className="mb-6">
              <ErrorNotice message={error} onRetry={() => void reload()} />
            </View>
          ) : null}

          {loaded && !error && !jobs.length && staff ? (
            <EmptyState title="No orders yet" body="New orders land here. Your phone alerts you." />
          ) : null}

          {loaded && !error && !jobs.length && !staff ? (
            <EmptyState
              title="No assignments yet"
              body="When GRIDGO matches a job to your shop, it lands here for accept or decline. Make sure the services you offer are up to date so the right work reaches you."
              actionLabel="Check your services"
              onAction={() => router.push("/services")}
              secondaryLabel="Set capacity"
              onSecondary={() => router.push("/capacity")}
            />
          ) : null}

          {emptyCopy ? (
            <EmptyState
              title={emptyCopy.title}
              body={emptyCopy.body}
              actionLabel="Show all jobs"
              onAction={() => setQuery(DEFAULT_JOB_BOARD_QUERY)}
            />
          ) : null}

          {waiting.length ? (
            <View className="gap-3">
              <SectionHeader title="NEEDS YOU" count={waiting.length} />
              {waiting.map((job) => (
                <JobCard
                  key={job.id}
                  job={job}
                  needsTag={needsYouTag(job)}
                  onPress={() => router.push({ pathname: "/job/[id]", params: { id: job.id } })}
                />
              ))}
            </View>
          ) : null}

          {running.length ? (
            <View className={waiting.length ? "mt-8 gap-3" : "gap-3"}>
              <SectionHeader
                title="IN FLIGHT"
                count={running.length}
                hint="Nothing to do on these until someone else moves."
              />
              {running.map((job) => (
                <JobCard
                  key={job.id}
                  job={job}
                  onPress={() => router.push({ pathname: "/job/[id]", params: { id: job.id } })}
                />
              ))}
            </View>
          ) : null}

          {finished.length ? (
            <View className={waiting.length || running.length ? "mt-8 gap-3" : "gap-3"} testID="jobs-finished">
              <SectionHeader
                title="FINISHED"
                count={finished.length}
                hint="GRIDGO has closed these. Nothing left to do."
              />
              {finished.map((job) => (
                <JobCard
                  key={job.id}
                  job={job}
                  onPress={() => router.push({ pathname: "/job/[id]", params: { id: job.id } })}
                />
              ))}
            </View>
          ) : null}

          {loaded && !error && running.length > 0 && !waiting.length && !narrowed ? (
            <Text className="mt-6 text-caption text-text-muted">
              Every job here is waiting on the client, GRIDGO, or a rider. You will see a new
              one the moment it needs your shop.
            </Text>
          ) : null}
        </TourTarget>
      </FormScrollView>
    </View>
  );
}
