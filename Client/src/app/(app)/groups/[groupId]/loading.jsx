/**
 * Route-level loading UI for the group shell.
 *
 * Mirrors the overview layout (month + rate card, the members × days sheet,
 * then two half-width widgets) so the first paint never jumps when the page
 * arrives. Rendered inside GroupShell, under the already-visible header and
 * sidebar, so it appears immediately on navigation.
 */
import Skeleton from "@/components/shared/Skeleton";

export default function GroupLoading() {
  return (
    <div className="min-w-0 space-y-4" role="status" aria-busy="true">
      {/* Month + meal-rate card */}
      <div className="overflow-hidden rounded-3xl border border-(--bd) bg-(--bgs)">
        <div className="flex items-center justify-between gap-3 border-b border-(--bd) px-4 py-3 sm:px-6">
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton variant="text" width="45%" height="1.15rem" />
            <Skeleton variant="text" width="60%" height="0.75rem" />
          </div>
          <Skeleton variant="rect" width="72px" height="26px" borderRadius={999} />
        </div>
        <div className="grid gap-0 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div className="bg-(--bgm) px-4 py-6 sm:px-6 md:py-8">
            <Skeleton variant="text" width="40%" height="0.8rem" />
            <Skeleton variant="text" width="65%" height="2.6rem" className="mt-2" />
          </div>
          <div className="space-y-3 px-4 py-4 sm:px-6 md:py-5">
            {[1, 2, 3, 4].map((key) => (
              <Skeleton key={key} variant="text" height="0.9rem" />
            ))}
          </div>
        </div>
      </div>

      {/* Mess daily sheet */}
      <div className="overflow-hidden rounded-2xl border border-(--bd) bg-(--bgs)">
        <div className="flex items-center gap-2.5 border-b border-(--bd) px-4 py-3">
          <Skeleton variant="circle" width="17px" height="17px" />
          <div className="flex-1 space-y-1">
            <Skeleton variant="text" width="42%" height="0.9rem" />
            <Skeleton variant="text" width="60%" height="0.7rem" />
          </div>
        </div>
        <div className="space-y-2 p-3">
          {[1, 2, 3, 4, 5, 6].map((key) => (
            <Skeleton key={key} variant="rect" height={34} borderRadius={8} />
          ))}
        </div>
      </div>

      <div className="grid min-w-0 gap-4 lg:grid-cols-2 lg:items-start">
        <Skeleton variant="rect" height={200} className="rounded-2xl" />
        <Skeleton variant="rect" height={200} className="rounded-2xl" />
      </div>
    </div>
  );
}
