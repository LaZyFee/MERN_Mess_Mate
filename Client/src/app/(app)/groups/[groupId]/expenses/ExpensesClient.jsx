"use client";

/**
 * Expenses tab (redesigned, logic unchanged).
 * The three tiles become one ledger summary; "awaiting approval" is the only
 * line that picks up the warning tone, so it is what the eye lands on.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    LuReceipt,
    LuPlus,
    LuRefreshCw,
    LuFileSpreadsheet,
    LuSlidersHorizontal,
    LuListFilter,
    LuX,
} from "react-icons/lu";
import Button from "@/components/shared/Button";
import Select from "@/components/shared/Select";
import Checkbox from "@/components/shared/Checkbox";
import Skeleton from "@/components/shared/Skeleton";
import { useToast } from "@/components/shared/ToastProvider";
import { expensesApi } from "@/lib/api/expenses";
import { onRealtime } from "@/components/realtime/RealtimeProvider";
import { useT } from "@/lib/i18n/LangProvider";
import { useMoney } from "@/lib/hooks/useMoney";
import { useGroupStore } from "@/lib/store/groupStore";
import { SegmentedControl, SectionCard, EmptyState, LedgerRow } from "../GroupUI";
import ExpenseCard from "./ExpenseCard";
import ExpenseDraftForm from "./ExpenseDraftForm";
import ExpenseImportWizard from "./ExpenseImportWizard";
import LegacyExpensePanel from "./LegacyExpensePanel";
import { memberKey } from "./expenseHelpers";

const STATUS_VALUES = ["", "draft", "submitted", "approved", "rejected", "reversed"];
const TREASURER_ROLES = ["owner", "manager", "treasurer"];

export default function ExpensesClient({
    groupId,
    initialGroup,
    initialExpensePage,
    initialCategories = [],
    initialMemberships = [],
}) {
    const t = useT();
    const { fmt, n } = useMoney();
    const { showToast } = useToast();
    const role = useGroupStore((s) => s.myRole) || initialGroup?.myRole;
    const canTreasurer = TREASURER_ROLES.includes(role);

    const [tab, setTab] = useState("list");
    const [expenses, setExpenses] = useState(initialExpensePage?.expenses ?? initialExpensePage?.items ?? []);
    const [nextCursor, setNextCursor] = useState(initialExpensePage?.nextCursor || null);
    const [status, setStatus] = useState("");
    const [payableOnly, setPayableOnly] = useState(false);
    const [filtersOpen, setFiltersOpen] = useState(false);
    const [loading, setLoading] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const [importOpen, setImportOpen] = useState(false);

    const myMembership = useMemo(
        () => initialMemberships.find((m) => m.isMe || m.isSelf) || initialMemberships[0],
        [initialMemberships],
    );
    const myMembershipId = myMembership ? memberKey(myMembership) : "";

    const statusOptions = useMemo(
        () => STATUS_VALUES.map((value) => ({ value, label: value ? t(`exp.${value}`) : t("exp.allStatuses") })),
        [t],
    );

    const load = useCallback(
        async (reset = true, overrides = {}) => {
            const nextStatus = overrides.status ?? status;
            const nextPayable = overrides.payableOnly ?? payableOnly;
            const query = {
                status: nextStatus || undefined,
                payable: nextPayable ? "true" : undefined,
                limit: 30,
                ...(reset || !nextCursor ? {} : { cursor: nextCursor }),
            };
            if (reset) setLoading(true);
            else setLoadingMore(true);
            try {
                const data = await expensesApi.list(groupId, query);
                const page = Array.isArray(data?.expenses) ? data.expenses : data?.items || [];
                setExpenses((current) => (reset ? page : [...current, ...page]));
                setNextCursor(data?.nextCursor || null);
            } catch (ex) {
                showToast({ status: "error", title: t("exp.couldNotLoad"), description: ex?.data?.msg || ex?.message });
            } finally {
                setLoading(false);
                setLoadingMore(false);
            }
        },
        [groupId, status, payableOnly, nextCursor, showToast, t],
    );

    const loadRef = useRef(load);
    loadRef.current = load;
    useEffect(() => {
        return onRealtime((event) => {
            if (event === "expense-updated") {
                setNextCursor(null);
                loadRef.current(true);
            }
        });
    }, []);

    const applyFilters = (patch = {}) => {
        const nextStatus = patch.status ?? status;
        const nextPayable = patch.payableOnly ?? payableOnly;
        setStatus(nextStatus);
        setPayableOnly(nextPayable);
        setNextCursor(null);
        load(true, { status: nextStatus, payableOnly: nextPayable });
    };

    const clearFilters = () => applyFilters({ status: "", payableOnly: false });

    const totals = useMemo(() => {
        const sum = expenses.reduce((acc, row) => acc + Number(row.amount || 0), 0);
        const awaiting = expenses.filter((row) => row.status === "submitted").length;
        return { count: expenses.length, sum, awaiting };
    }, [expenses]);

    const activeFilterCount = (status ? 1 : 0) + (payableOnly ? 1 : 0);
    const reload = () => {
        setNextCursor(null);
        load(true);
    };

    return (
        <div className="min-w-0 space-y-3">
            <SegmentedControl
                ariaLabel={t("overview.expenses")}
                value={tab}
                onChange={setTab}
                options={[
                    { value: "list", label: t("exp.allExpenses"), icon: LuReceipt },
                    { value: "new", label: t("exp.newDraft"), icon: LuPlus },
                    { value: "advanced", label: t("exp.advanced"), icon: LuSlidersHorizontal },
                ]}
            />

            {tab === "list" && (
                <>
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={() => setFiltersOpen((v) => !v)}
                            aria-expanded={filtersOpen}
                            className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--p)/50 ${filtersOpen || activeFilterCount
                                ? "border-(--p) bg-(--pale) text-(--p)"
                                : "border-(--bd) bg-(--bgs) text-(--ts)"
                                }`}
                        >
                            <LuListFilter size={14} aria-hidden="true" />
                            {t("exp.status")}
                            {activeFilterCount > 0 && <span className="tabular-nums">· {n(activeFilterCount)}</span>}
                        </button>
                        {activeFilterCount > 0 && (
                            <Button size="sm" variant="danger" leftIcon={<LuX size={13} />} onClick={clearFilters}>
                                {t("exp.clear")}
                            </Button>
                        )}
                        <Button size="sm" variant="outline" ariaLabel={t("exp.refresh")} isLoading={loading} onClick={reload} rightIcon={<LuRefreshCw size={15} />}
                        >
                            Refresh
                        </Button>
                        {canTreasurer && (
                            <Button size="sm" variant="outline" className="ml-auto rounded-full" leftIcon={<LuFileSpreadsheet size={14} />} onClick={() => setImportOpen(true)}>
                                {t("exp.import")}
                            </Button>
                        )}
                    </div>

                    {filtersOpen && (
                        <div className="grid grid-cols-1 items-end gap-2 rounded-2xl border border-(--bd) bg-(--bgs) p-3 sm:grid-cols-2">
                            <Select size="lg" label={t("exp.status")} options={statusOptions} value={status} onChange={(e) => applyFilters({ status: e.target.value })} />
                            <div className="pb-2">
                                <Checkbox label={t("exp.payableOnly")} isChecked={payableOnly} onChange={() => applyFilters({ payableOnly: !payableOnly })} />
                            </div>
                        </div>
                    )}

                    <div className="rounded-2xl border border-(--bd) bg-(--bgs) px-3.5 py-2">
                        <LedgerRow label={t("overview.expenses")} value={n(totals.count)} />
                        <LedgerRow label={t("exp.total")} value={fmt(totals.sum)} emphasis />
                        {totals.awaiting > 0 && <LedgerRow label={t("exp.submitted")} value={n(totals.awaiting)} tone="warning" />}
                    </div>

                    {loading && expenses.length === 0 ? (
                        <div className="space-y-2">
                            {[1, 2, 3].map((key) => (
                                <Skeleton key={key} variant="rect" height={92} className="rounded-2xl" />
                            ))}
                        </div>
                    ) : expenses.length === 0 ? (
                        <div className="rounded-2xl border border-(--bd) bg-(--bgs)">
                            <EmptyState
                                icon={LuReceipt}
                                title={t("exp.none")}
                                body={activeFilterCount ? t("exp.noneFiltered") : t("exp.noneEmpty")}
                                action={
                                    activeFilterCount ? (
                                        <Button variant="outline" size="md" onClick={clearFilters}>
                                            {t("exp.clear")}
                                        </Button>
                                    ) : (
                                        <Button size="md" leftIcon={<LuPlus size={15} />} onClick={() => setTab("new")}>
                                            {t("exp.newDraft")}
                                        </Button>
                                    )
                                }
                            />
                        </div>
                    ) : (
                        <div className="space-y-2">
                            {expenses.map((expense) => (
                                <ExpenseCard key={expense._id} groupId={groupId} expense={expense} memberships={initialMemberships} canTreasurer={canTreasurer} onChanged={reload} />
                            ))}
                        </div>
                    )}

                    {nextCursor && (
                        <Button variant="outline" size="md" isFullWidth className="rounded-xl" isLoading={loadingMore} onClick={() => load(false)}>
                            {t("exp.loadMore")}
                        </Button>
                    )}
                </>
            )}

            {tab === "new" && (
                <SectionCard icon={LuPlus} title={t("exp.draftForm")} subtitle={t("exp.newDraft")}>
                    <ExpenseDraftForm
                        groupId={groupId}
                        categories={initialCategories}
                        memberships={initialMemberships}
                        myMembershipId={myMembershipId}
                        onCreated={() => {
                            setTab("list");
                            reload();
                        }}
                    />
                </SectionCard>
            )}

            {tab === "advanced" && (
                <SectionCard icon={LuSlidersHorizontal} title={t("exp.advanced")} subtitle={t("exp.legacyTitle")}>
                    <LegacyExpensePanel groupId={groupId} categories={initialCategories} onChanged={reload} />
                </SectionCard>
            )}

            <ExpenseImportWizard isOpen={importOpen} onClose={() => setImportOpen(false)} groupId={groupId} onImported={reload} />
        </div>
    );
}