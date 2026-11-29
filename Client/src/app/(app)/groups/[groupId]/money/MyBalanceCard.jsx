"use client";

/**
 * "Where do I stand?" — one panel, one sentence, one number.
 * Direction (owe / owed / settled) is carried by icon + wording + a left rail,
 * never by color alone.
 */
import { LuArrowDownLeft, LuArrowUpRight, LuInfo, LuScale } from "react-icons/lu";
import { useT } from "@/lib/i18n/LangProvider";
import { useMoney } from "@/lib/hooks/useMoney";

const RAIL = {
  owed: "border-l-(--success)",
  owe: "border-l-(--danger)",
  settled: "border-l-(--bd3)",
};

export default function MyBalanceCard({ balance }) {
  const t = useT();
  const { fmt } = useMoney();
  const poisha = Number(balance?.balancePoisha ?? 0);
  const state = poisha === 0 ? "settled" : poisha > 0 ? "owed" : "owe";
  const Icon = state === "settled" ? LuScale : state === "owed" ? LuArrowDownLeft : LuArrowUpRight;
  const sentence =
    state === "settled" ? t("money.settled") : state === "owed" ? t("money.groupOwesMe") : t("money.iOweGroup");
  const amountTone =
    state === "owed" ? "text-(--success)" : state === "owe" ? "text-(--danger)" : "text-(--tp)";

  return (
    <section
      className={`overflow-hidden rounded-2xl border border-(--bd) border-l-4 bg-(--bgs) px-4 py-4 sm:px-5 ${RAIL[state]}`}
    >
      <p className="text-sm text-(--tm)">{t("money.myBalance")}</p>
      <p className={`mt-1 truncate text-4xl font-black leading-none tracking-tight tabular-nums ${amountTone}`}>
        {fmt(Math.abs(poisha))}
      </p>
      <p className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-(--ts)">
        <Icon size={15} aria-hidden="true" /> {sentence}
      </p>
      {balance?.meaning && (
        <p className="mt-2 flex items-start gap-1.5 text-xs leading-snug text-(--tm)">
          <LuInfo size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
          {t(`money.meaning.${balance.meaning}`, {}) || balance.meaning}
        </p>
      )}
    </section>
  );
}