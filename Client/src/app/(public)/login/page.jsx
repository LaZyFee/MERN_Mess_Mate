import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { normalizeLang, translate } from "@/lib/i18n";
import AuthShell from "@/components/auth/AuthShell";
import Skeleton from "@/components/shared/Skeleton";
import LoginForm from "./LoginForm";
import { verifyToken } from "@/lib/auth/authHelpers";

export const metadata = { title: "Sign In — MealMate" };

export default async function LoginPage() {
  const cookieStore = await cookies();
  const lang = normalizeLang(cookieStore.get("mm_lang")?.value);
  const t = (key) => translate(lang, key);

  const user = await verifyToken();
  if (user) redirect("/dashboard");

  return (
    <AuthShell
      title={t("auth.login.title")}
      subtitle={t("auth.login.subtitle")}
      footer={
        <>
          {t("auth.login.noAccount")}{" "}
          <Link href="/register" className="font-semibold text-(--p) no-underline hover:underline">
            {t("auth.register.title")}
          </Link>
        </>
      }
    >
      <Suspense fallback={<Skeleton variant="rect" height={220} />}>
        <LoginForm />
      </Suspense>
    </AuthShell>
  );
}