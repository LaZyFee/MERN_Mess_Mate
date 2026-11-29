"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cookies } from "next/headers";
import { normalizeLang, translate } from "@/lib/i18n";
import AuthShell from "@/components/auth/AuthShell";
import Button from "@/components/shared/Button";
import PasswordInput from "@/components/auth/PasswordInput";
import PasswordStrengthMeter from "@/components/shared/PasswordStrengthMeter";
import { useToast } from "@/components/shared/ToastProvider";
import { useT } from "@/lib/i18n/LangProvider";
import { authApi } from "@/lib/api/auth";

function ResetForm({ token }) {
  const t = useT();
  const router = useRouter();
  const { showToast } = useToast();
  const [form, setForm] = useState({ password: "", confirm: "" });
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  const set = (field) => (e) => setForm((p) => ({ ...p, [field]: e.target.value }));

  async function handleSubmit(e) {
    e.preventDefault();
    const errs = {};
    if (form.password.length < 8) errs.password = t("reset.errorPasswordShort");
    else if (!/[A-Z]/.test(form.password)) errs.password = t("reset.errorPasswordUpper");
    else if (!/[a-z]/.test(form.password)) errs.password = t("reset.errorPasswordLower");
    else if (!/\d/.test(form.password)) errs.password = t("reset.errorPasswordDigit");
    if (form.password !== form.confirm) errs.confirm = t("reset.errorPasswordMismatch");
    if (Object.keys(errs).length) {
      setErrors(errs);
      return;
    }
    setErrors({});
    setLoading(true);
    try {
      await authApi.resetPassword(token, form.password);
      setDone(true);
      setTimeout(() => router.push("/login"), 2500);
    } catch (ex) {
      showToast({
        status: "error",
        title: t("reset.errorTitle"),
        description: ex?.data?.message || t("reset.errorDesc"),
      });
    } finally {
      setLoading(false);
    }
  }

  // Toast once per state change — never during render (showToast sets state).
  useEffect(() => {
    if (!token) {
      showToast({
        status: "error",
        title: t("reset.invalidLink"),
        duration: 8000,
      });
    } else if (done) {
      showToast({
        status: "success",
        title: t("reset.successTitle"),
        description: t("reset.successDesc"),
        duration: 2500,
      });
    }
  }, [token, done, showToast]);

  if (!token) return null;

  if (done) return null;

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      <div>
        <PasswordInput
          label={t("reset.newPassword")}
          isRequired
          value={form.password}
          onChange={set("password")}
          isInvalid={!!errors.password}
          errorMessage={errors.password}
          autoComplete="new-password"
        />
        <PasswordStrengthMeter password={form.password} compact />
      </div>
      <PasswordInput
        label={t("reset.confirmPassword")}
        isRequired
        value={form.confirm}
        onChange={set("confirm")}
        isInvalid={!!errors.confirm}
        errorMessage={errors.confirm}
        autoComplete="new-password"
      />
      <Button type="submit" variant="primary" size="lg" isFullWidth isLoading={loading} isDisabled={loading}>
        {t("reset.save")}
      </Button>
    </form>
  );
}

export default function ResetPasswordClient({ token = "" }) {
  return (
    <AuthShell
      title={t("reset.title")}
      subtitle={t("reset.subtitle")}
      footer={
        <Link href="/login" className="font-semibold text-(--p) no-underline hover:underline">
          {t("reset.back")}
        </Link>
      }
    >
      <ResetForm token={token} />
    </AuthShell>
  );
}