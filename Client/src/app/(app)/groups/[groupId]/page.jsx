/**
 * SSR Page — Layer 2 (Group Overview).
 *
 * The overview card (month, meal rate, ledger) is rendered as soon as the single
 * dashboard request resolves. The heavier extras — today's board, the month's
 * meal sheet and the month's bazar list — stream in behind their own Suspense
 * boundary, so a slow month of expenses can never hold the whole page blank.
 */
import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { getGroupDashboard } from "@/lib/actions/groups";
import { getBoardToday } from "@/lib/actions/routines";
import { getMonthMeals } from "@/lib/actions/meals";
import { getProfile } from "@/lib/actions/auth";
import { getGroupExpenses } from "@/lib/actions/expenses";
import { dhakaToday, toMonthString } from "@/lib/utils/format";
import GroupOverviewClient, { OverviewExtrasSkeleton } from "./GroupOverviewClient";

export const metadata = { title: "Overview — MealMate" };

/** All approved expenses of one cost period, following the cursor (capped). */
async function getMonthBazar(groupId, month) {
  const all = [];
  let cursor;
  for (let page = 0; page < 10; page += 1) {
    const { expenses, nextCursor, hasMore } = await getGroupExpenses(groupId, {
      status: "approved",
      costPeriod: month,
      cursor,
      limit: 100,
    });
    all.push(...expenses);
    if (!hasMore || !nextCursor) break;
    cursor = nextCursor;
  }
  return all;
}

/** Table + board data. Slow by nature — always behind Suspense. */
async function OverviewExtras({ groupId, month, dash, board, profileId }) {
  // The table is a bonus on this page — never let it take the overview down.
  const [meals, bazar, todayBoard] = await Promise.all([
    getMonthMeals(groupId, month).catch(() => []),
    getMonthBazar(groupId, month).catch(() => []),
    board ? Promise.resolve(board) : getBoardToday(groupId).catch(() => null),
  ]);

  return (
    <GroupOverviewClient
      groupId={groupId}
      initialDash={dash}
      initialBoard={todayBoard}
      initialMeals={Array.from(meals ?? [])}
      initialBazar={bazar}
      profileId={profileId}
    />
  );
}

export default async function GroupOverviewPage({ params }) {
  const { groupId } = await params;
  const month = toMonthString(new Date(`${dhakaToday()}T12:00:00+06:00`));

  let dash;
  let profile = null;
  let meals = [];
  let bazar = [];
  try {
    [dash, profile] = await Promise.all([getGroupDashboard(groupId), getProfile()]);
    [meals, bazar] = await Promise.all([
      getMonthMeals(groupId, month).catch(() => []),
      getMonthBazar(groupId, month).catch(() => []),
    ]);
  } catch (error) {
    if (error?.status === 401) redirect(`/login?next=${encodeURIComponent(`/groups/${groupId}`)}`);
    if (error?.status === 404 || error?.status === 403) notFound();
    throw error;
  }

  const tableMonth = dash?.month || month;
  const profileId = profile?._id || profile?.id;

  return (
    <div className="min-w-0 space-y-4 mt-8">
      {/* Top card — ready as soon as the dashboard resolves. */}
      <GroupOverviewClient
        initialDash={dash}
        groupId={groupId}
        profileId={profileId}
        initialMeals={Array.from(meals ?? [])}
        initialBazar={bazar}
        headOnly
      />

      {dash?.month && (
        <Suspense fallback={<OverviewExtrasSkeleton />}>
          <OverviewExtras groupId={groupId} month={tableMonth} dash={dash} profileId={profileId} />
        </Suspense>
      )}
    </div>
  );
}
