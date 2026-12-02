"use client";

/**
 * Route-transition loader ("radar").
 *
 * The sticky AppChrome header is rendered from the layout, so it stays on screen
 * while a server-rendered page streams in. That means the loader it owns is the
 * one thing that can appear the instant a tab is tapped — before anything else.
 * The radar pings until the new page paints.
 */
import { useT } from "@/lib/i18n/LangProvider";

export default function RouteLoading() {
  const t = useT();
  return (
    <div
      className="fixed inset-x-0 top-14 z-30 flex justify-center"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="flex items-center gap-2 rounded-b-2xl border border-t-0 border-(--bd) bg-(--bgs)/95 px-3 py-1.5 shadow-sm backdrop-blur-xl">
        <span className="relative grid size-4 place-items-center" aria-hidden="true">
          <span className="absolute inset-0 animate-ping rounded-full bg-(--p)/30" />
          <span className="size-2 rounded-full bg-(--p)" />
        </span>
        <span className="text-[11px] font-semibold text-(--tm)">{t("shell.loading")}</span>
      </div>
    </div>
  );
}
