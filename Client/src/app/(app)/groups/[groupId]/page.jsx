/**
 * SSR Page — Layer 2 (Group Overview).
 * Dashboard, today's board, the month's meals and the month's bazar are fetched
 * server-side; passed to GroupOverviewClient.
 */
import { notFound, redirect } from "next/navigation";
import { getGroupDashboard } from "@/lib/actions/groups";
import { getBoardToday } from "@/lib/actions/routines";
import { getMonthMeals } from "@/lib/actions/meals";
import { getProfile } from "@/lib/actions/auth";
import { getGroupExpenses } from "@/lib/actions/expenses";
import { dhakaToday, toMonthString } from "@/lib/utils/format";
import GroupOverviewClient from "./GroupOverviewClient";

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

export default async function GroupOverviewPage({ params }) {
  const { groupId } = await params;
  const month = toMonthString(new Date(`${dhakaToday()}T12:00:00+06:00`));

  let dash;
  let board = null;
  let meals = [];
  let bazar = [];
  let profile = null;
  try {
    [dash, board, profile] = await Promise.all([
      getGroupDashboard(groupId),
      getBoardToday(groupId),
      getProfile(),
    ]);
  } catch (error) {
    if (error?.status === 401) redirect(`/login?next=${encodeURIComponent(`/groups/${groupId}`)}`);
    if (error?.status === 404 || error?.status === 403) notFound();
    throw error;
  }

  // The table is a bonus on this page — never let it take the overview down.
  const tableMonth = dash?.month || month;
  [meals, bazar] = await Promise.all([
    getMonthMeals(groupId, tableMonth).catch(() => []),
    getMonthBazar(groupId, tableMonth).catch(() => []),
  ]);

  return (
    <GroupOverviewClient
      initialDash={dash}
      initialBoard={board}
      initialMeals={Array.from(meals ?? [])}
      initialBazar={bazar}
      profileId={profile?._id || profile?.id}
      groupId={groupId}
    />
  );
}