import Link from "next/link";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { normalizeLang, translate } from "@/lib/i18n";
import AuthShell from "@/components/auth/AuthShell";
import RegisterForm from "./RegisterForm";
import { verifyToken } from "@/lib/auth/authHelpers";

export const metadata = { title: "Create Account — MealMate" };

export default async function RegisterPage() {
  const cookieStore = await cookies();
  const lang = normalizeLang(cookieStore.get("mm_lang")?.value);
  const t = (key) => translate(lang, key);

  const user = await verifyToken();
  if (user) redirect("/dashboard");

  return (
    <AuthShell
      title={t("auth.register.title")}
      subtitle={t("auth.register.subtitle")}
      footer={
        <>
          {t("auth.register.haveAccount")}{" "}
          <Link href="/login" className="font-semibold text-(--p) no-underline hover:underline">
            {t("auth.login.title")}
          </Link>
        </>
      }
    >
      <RegisterForm />
    </AuthShell>
  );
}