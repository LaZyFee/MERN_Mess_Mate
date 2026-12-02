"use client";

/**
 * Mess daily meal list — the paper sheet, on screen.
 *
 *   rows     → every day of the month (28–31) + a TOTAL row
 *   columns  → one group per member: [Meal | Bazar], then an "All" group
 *              with the day's total meals (what the kitchen cooks for) and
 *              the day's total bazar spend.
 *
 * Meal  = that member's portions for the day (summed over enabled slots, 1½ style).
 * Bazar = what that member spent on bazar that day, in taka.
 * The day column is pinned, both header rows and the TOTAL row stay in view
 * while scrolling, today is highlighted and scrolled into view.
 *
 * The rows are LIVE: a `meal-updated` realtime event (fired whenever any member
 * saves an entry — including from their own "My meals" table) refetches the
 * month, so the sheet never shows a stale number.
 *
 * When `canEdit` is true (the mess owner) every day gets an edit button that
 * opens the same meal modal as "My meals", with a member picker — so the owner
 * can record anyone's meals from here.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LuClipboardList, LuPencil, LuX } from "react-icons/lu";
import Avatar from "@/components/shared/Avatar";
import Button from "@/components/shared/Button";
import { useToast } from "@/components/shared/ToastProvider";
import { onRealtime } from "@/components/realtime/RealtimeProvider";
import { mealsApi } from "@/lib/api/meals";
import { SectionCard } from "./GroupUI";
import { dhakaToday, monthRange } from "@/lib/utils/format";
import { useT } from "@/lib/i18n/LangProvider";
import { useMoney } from "@/lib/hooks/useMoney";
import MealEntryModal from "./meals/MealEntryModal";
import {
  civilDate,
  formatPortions,
  mealUserId,
  summarizeMeal,
  useTx,
} from "./meals/mealsShared";

const DAY_COL = 52;
const PLACEHOLDER_COLUMNS = 4;

const idOf = (value) => value?._id || value?.id || value || "";

/**
 * Pull "who bought what, when" out of an expense row. Field names differ between
 * endpoints, so this tolerates the common shapes — adjust here if yours differ.
 */
function readBazar(expense) {
  const status = expense?.status;
  if (status && !["approved", "submitted"].includes(status)) return null;
  const who = idOf(
    expense?.paidByUserId ?? expense?.paidBy ?? expense?.spentBy ?? expense?.createdBy ?? expense?.userId,
  );
  const membershipId = idOf(expense?.paidByMembershipId ?? expense?.membershipId);
  const date = civilDate(expense?.date ?? expense?.expenseDate ?? expense?.spentAt);
  const amount = Number(expense?.amountPoisha ?? expense?.totalPoisha ?? expense?.amount ?? 0);
  if (!date || !amount) return null;
  return { who: String(who), membershipId: String(membershipId), date, amount };
}

export default function MessDailyTable({
  groupId,
  month,
  meals: initialMeals = [],
  bazar,
  memberships,
  enabledSlots,
  profileId,
  canEdit = false,
  isLoading = false,
}) {
  const t = useT();
  const tx = useTx();
  const { n, lang } = useMoney();
  const { showToast } = useToast();
  const boxRef = useRef(null);
  const today = dhakaToday();
  const { days } = monthRange(month);

  const [meals, setMeals] = useState(() => Array.from(initialMeals ?? []));
  const [editorDate, setEditorDate] = useState(null);
  const [editorMemberId, setEditorMemberId] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setMeals(Array.from(initialMeals ?? []));
  }, [initialMeals]);

  const refresh = useCallback(async () => {
    if (!groupId) return;
    try {
      const data = await mealsApi.getMonth(groupId, month);
      setMeals(Array.from(data ?? []));
    } catch {
      /* keep the last good sheet; the manual refresh button reports errors */
    }
  }, [groupId, month]);

  // Live updates — someone (including me, in "My meals") saved an entry.
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useEffect(() => onRealtime((event) => {
    if (event === "meal-updated" || event === "absence-updated") refreshRef.current();
  }), []);

  const dateList = useMemo(
    () => Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`),
    [month, days],
  );

  const members = useMemo(
    () => (memberships ?? []).filter((m) => m?.userId && !m?.endDate && !m?.leftAt),
    [memberships],
  );

  // `${userId}|${date}` → meal
  const mealIndex = useMemo(() => {
    const map = new Map();
    (meals ?? []).forEach((meal) => {
      const id = mealUserId(meal);
      const date = civilDate(meal.date);
      if (id && date) map.set(`${id}|${date}`, meal);
    });
    return map;
  }, [meals]);

  // `${userId}|${date}` → poisha. Expenses may point at the user or the membership.
  const bazarIndex = useMemo(() => {
    const byMembership = new Map(members.map((m) => [String(m._id), String(idOf(m.userId))]));
    const map = new Map();
    (bazar ?? []).forEach((expense) => {
      const row = readBazar(expense);
      if (!row) return;
      const userId = row.who || byMembership.get(row.membershipId);
      if (!userId) return;
      const key = `${userId}|${row.date}`;
      map.set(key, (map.get(key) || 0) + row.amount);
    });
    return map;
  }, [bazar, members]);

  const realColumns = useMemo(
    () =>
      members.map((membership) => {
        const user = membership.userId;
        const id = String(idOf(user));
        const cells = dateList.map((date) => {
          const sum = summarizeMeal(mealIndex.get(`${id}|${date}`), enabledSlots);
          return {
            meal: sum.total,
            allAbsent: sum.absent === enabledSlots.length,
            bazar: bazarIndex.get(`${id}|${date}`) || 0,
          };
        });
        return {
          key: membership._id || id,
          id,
          user,
          name:
            membership.displayName || user?.username || user?.name || t("members.memberFallback"),
          isOwn: id === String(profileId),
          cells,
          meal: cells.reduce((s, c) => s + c.meal, 0),
          bazar: cells.reduce((s, c) => s + c.bazar, 0),
        };
      }),
    [members, dateList, mealIndex, bazarIndex, enabledSlots, profileId, t],
  );

  // No members yet → keep the same table, with blank placeholder columns (all "–").
  const placeholderColumns = useMemo(
    () =>
      realColumns.length > 0
        ? []
        : Array.from({ length: PLACEHOLDER_COLUMNS }, (_, m) => ({
          key: `placeholder-${m}`,
          id: `placeholder-${m}`,
          user: null,
          name: tx("overview.memberN", "Member {n}", { n: n(m + 1) }),
          isOwn: false,
          cells: dateList.map(() => ({ meal: 0, allAbsent: false, bazar: 0 })),
          meal: 0,
          bazar: 0,
        })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [realColumns.length, dateList, lang],
  );
  const columns = realColumns.length > 0 ? realColumns : placeholderColumns;

  const dayTotals = useMemo(
    () =>
      dateList.map((_, i) => ({
        meal: columns.reduce((s, c) => s + c.cells[i].meal, 0),
        bazar: columns.reduce((s, c) => s + c.cells[i].bazar, 0),
      })),
    [dateList, columns],
  );
  const grand = useMemo(
    () => ({
      meal: columns.reduce((s, c) => s + c.meal, 0),
      bazar: columns.reduce((s, c) => s + c.bazar, 0),
    }),
    [columns],
  );

  // Open with today's row in view (current month only).
  useEffect(() => {
    const box = boxRef.current;
    const row = box?.querySelector("[data-today]");
    if (box && row) box.scrollTop = Math.max(0, row.offsetTop - 110);
  }, [month, columns.length]);

  const locale = lang === "bn" ? "bn-BD" : "en-GB";
  const weekday = (date) =>
    new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "Asia/Dhaka" }).format(
      new Date(`${date}T12:00:00+06:00`),
    );
  const isWeekend = (date) => {
    const day = new Date(`${date}T12:00:00+06:00`).getDay();
    return day === 5 || day === 6; // Fri, Sat
  };

  const taka = (poisha) => {
    if (!poisha) return "–";
    const value = poisha / 100;
    return n(Number.isInteger(value) ? value : Number(value.toFixed(2)));
  };

  const mealLabel = tx("overview.colMeal", "Meal");
  const bazarLabel = tx("overview.colBazar", "Bazar");

  // ── Owner editing ───────────────────────────────────────────────────────
  const tenantOptions = useMemo(
    () => realColumns.map((col) => ({ id: col.id, name: col.name })),
    [realColumns],
  );

  const openEditor = (date, memberId) => {
    if (!canEdit) return;
    setEditorMemberId(memberId || String(profileId || ""));
    setEditorDate(date);
  };

  const save = async (date, slots, memberId) => {
    if (!memberId) return;
    setSaving(true);
    try {
      const data = await mealsApi.upsert(groupId, { date, slots, userId: memberId });
      const saved = data?.data || data;
      if (saved?._id) {
        setMeals((current) => {
          const next = current.filter(
            (meal) =>
              !(
                String(mealUserId(meal)) === String(mealUserId(saved)) &&
                civilDate(meal.date) === civilDate(saved.date)
              ),
          );
          next.push(saved);
          return next;
        });
      }
      setEditorDate(null);
      showToast({ status: "success", title: t("meals.saved") });
      refresh();
    } catch (error) {
      showToast({
        status: "error",
        title: t("meals.couldNotSave"),
        description: error?.data?.msg || error?.message,
      });
    } finally {
      setSaving(false);
    }
  };

  // header cell base — sits above the scrolling rows
  const head = "sticky z-20 border-b border-(--bd) bg-(--bgs)";
  const edge = "border-l border-(--bd)"; // left rule between member groups

  return (
    <SectionCard
      icon={LuClipboardList}
      title={tx("overview.messTitle", "Mess daily meal list")}
      subtitle={tx("overview.messSubtitle", "Meals eaten and bazar spent, day by day (৳)")}
      bodyClassName="px-0 py-0 sm:px-0"
    >
      <div
        ref={boxRef}
        className="max-h-[70dvh] overflow-auto overscroll-contain [scrollbar-width:thin]"
        role="region"
        aria-label={tx("overview.messTitle", "Mess daily meal list")}
        tabIndex={0}
      >
        <table className="w-max min-w-full border-separate border-spacing-0 text-center">
          <caption className="sr-only">{tx("overview.messTitle", "Mess daily meal list")}</caption>
          <thead>
            {/* Row 1 — member names */}
            <tr>
              <th
                rowSpan={2}
                scope="col"
                style={{ minWidth: DAY_COL }}
                className="sticky left-0 top-0 z-40 border-b border-(--bd) bg-(--bgs) px-2 py-2 text-xs font-bold text-(--tm)"
              >
                {tx("overview.colDay", "Day")}
              </th>
              {columns.map((col) => (
                <th
                  key={col.key}
                  colSpan={2}
                  scope="colgroup"
                  className={`${head} ${edge} top-0 px-2 py-2 ${col.isOwn ? "shadow-[inset_0_-2px_0_var(--p)]" : ""}`}
                >
                  <div className="flex items-center justify-center gap-1.5">
                    <Avatar name={col.name} size="xs" src={col.user?.profilePic || col.user?.avatar} />
                    <span
                      className={`max-w-[84px] truncate text-[12.5px] ${col.isOwn ? "font-extrabold text-(--p)" : "font-bold text-(--tp)"}`}
                    >
                      {col.name}
                    </span>
                  </div>
                </th>
              ))}
              <th
                colSpan={2}
                scope="colgroup"
                className={`${head} ${edge} top-0 bg-(--pale) px-2 py-2 text-[12.5px] font-extrabold text-(--p)`}
              >
                {tx("meals.total", "Total")}
              </th>
              {canEdit && (
                <th
                  rowSpan={2}
                  scope="col"
                  className={`${head} ${edge} top-0 px-1 text-[11px] font-bold text-(--tm)`}
                >
                  <span className="sr-only">{t("shell.edit")}</span>
                </th>
              )}
            </tr>
            {/* Row 2 — Meal | Bazar */}
            <tr>
              {[...columns, null].map((col, i) => (
                <FragmentHead
                  key={col?.key ?? "all"}
                  mealLabel={mealLabel}
                  bazarLabel={bazarLabel}
                  tinted={!col}
                  head={head}
                  edge={edge}
                  id={i}
                />
              ))}
            </tr>
          </thead>

          <tbody>
            {dateList.map((date, i) => {
              const isToday = date === today;
              const tint = isToday ? "bg-(--pale)" : isWeekend(date) ? "bg-(--bgm)" : "bg-(--bgs)";
              return (
                <tr key={date} {...(isToday ? { "data-today": "" } : {})}>
                  <th
                    scope="row"
                    style={{ minWidth: DAY_COL }}
                    className={`sticky left-0 z-10 border-b border-(--bd) px-2 py-1.5 text-center ${tint} ${isToday ? "shadow-[inset_3px_0_0_var(--p)]" : ""
                      }`}
                  >
                    <span
                      className={`block text-[13px] font-extrabold tabular-nums leading-none ${isToday ? "text-(--p)" : "text-(--tp)"}`}
                    >
                      {n(i + 1)}
                    </span>
                    <span className="mt-0.5 block text-[10px] font-semibold leading-none text-(--tm)">
                      {weekday(date)}
                    </span>
                  </th>

                  {columns.map((col) => {
                    const cell = col.cells[i];
                    return (
                      <DayCells
                        key={col.key}
                        tint={tint}
                        edge={edge}
                        onEdit={
                          canEdit && col.user ? () => openEditor(date, col.id) : undefined
                        }
                        meal={
                          cell.meal > 0 ? (
                            formatPortions(cell.meal, n)
                          ) : cell.allAbsent ? (
                            <LuX size={11} className="mx-auto text-(--danger)" aria-label={t("meals.absent")} />
                          ) : (
                            "–"
                          )
                        }
                        mealActive={cell.meal > 0}
                        bazar={taka(cell.bazar)}
                        bazarActive={cell.bazar > 0}
                      />
                    );
                  })}

                  <DayCells
                    tint={isToday ? "bg-(--pale)" : "bg-(--pale)/50"}
                    edge={edge}
                    meal={dayTotals[i].meal ? formatPortions(dayTotals[i].meal, n) : "–"}
                    mealActive={dayTotals[i].meal > 0}
                    bazar={taka(dayTotals[i].bazar)}
                    bazarActive={dayTotals[i].bazar > 0}
                    strong
                  />

                  {canEdit && (
                    <td className={`border-b border-(--bd) px-0.5 ${tint}`}>
                      <Button
                        variant="ghost"
                        size="sm"
                        isRound
                        ariaLabel={tx("meals.editDay", "Edit {date}", { date })}
                        onClick={() => openEditor(date, String(profileId || ""))}
                      >
                        <LuPencil size={13} />
                      </Button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>

          <tfoot>
            <tr>
              <th
                scope="row"
                style={{ minWidth: DAY_COL }}
                className="sticky bottom-0 left-0 z-30 border-t-2 border-(--bd2) bg-(--bgm) px-2 py-2.5 text-center text-[11px] font-extrabold text-(--tp)"
              >
                {tx("meals.total", "Total")}
              </th>
              {columns.map((col) => (
                <TotalCells
                  key={col.key}
                  edge={edge}
                  meal={col.meal ? `${formatPortions(col.meal, n)}` : "–"}
                  bazar={taka(col.bazar)}
                />
              ))}
              <TotalCells
                edge={edge}
                accent
                meal={grand.meal ? `${formatPortions(grand.meal, n)}` : "–"}
                bazar={taka(grand.bazar)}
              />
              {canEdit && (
                <td className="sticky bottom-0 z-20 border-l border-t-2 border-(--bd2) bg-(--bgm)" />
              )}
            </tr>
          </tfoot>
        </table>
      </div>

      {canEdit && (
        <MealEntryModal
          isOpen={editorDate !== null}
          onClose={() => setEditorDate(null)}
          initialDate={editorDate ?? today}
          initialMemberId={editorMemberId}
          month={month}
          ownMeals={mealIndex}
          mealsByMember={mealIndex}
          tenants={tenantOptions}
          enabledSlots={enabledSlots}
          isLockedDate={() => false}
          cutoffHour={23}
          saving={saving}
          onSave={save}
        />
      )}
    </SectionCard>
  );
}

function FragmentHead({ mealLabel, bazarLabel, tinted, head, edge }) {
  const base = `${head} top-[41px] px-1 py-1.5 text-[11px] font-bold ${tinted ? "bg-(--pale) text-(--p)" : "text-(--tm)"}`;
  return (
    <>
      <th scope="col" className={`${base} ${edge} min-w-[44px]`}>
        {mealLabel}
      </th>
      <th scope="col" className={`${base} min-w-[52px]`}>
        {bazarLabel}
      </th>
    </>
  );
}

function DayCells({ tint, edge, meal, mealActive, bazar, bazarActive, strong = false, onEdit }) {
  return (
    <>
      <td
        onClick={onEdit}
        className={`h-9 border-b border-(--bd) px-1 text-[12.5px] tabular-nums ${edge} ${tint} ${mealActive ? `${strong ? "font-extrabold" : "font-bold"} text-(--p)` : "text-(--tm)"
          } ${onEdit ? "cursor-pointer hover:brightness-[0.97]" : ""}`}
      >
        {meal}
      </td>
      <td
        className={`h-9 border-b border-(--bd) px-1 text-[12.5px] tabular-nums ${tint} ${bazarActive ? `${strong ? "font-extrabold" : "font-semibold"} text-(--tp)` : "text-(--tm)"
          }`}
      >
        {bazar}
      </td>
    </>
  );
}

function TotalCells({ meal, bazar, edge, accent = false }) {
  const base = `sticky bottom-0 z-20 border-t-2 border-(--bd2) px-1 py-2.5 text-[13px] font-extrabold tabular-nums ${accent ? "bg-(--pale) text-(--p)" : "bg-(--bgm) text-(--tp)"
    }`;
  return (
    <>
      <td className={`${base} ${edge}`}>{meal}</td>
      <td className={base}>{bazar}</td>
    </>
  );
}
