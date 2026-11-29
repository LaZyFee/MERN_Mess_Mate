"use client";

import { useState } from "react";
import Link from "next/link";
import AuthShell from "@/components/auth/AuthShell";
import Button from "@/components/shared/Button";
import Input from "@/components/shared/Input";
import { useT } from "@/lib/i18n/LangProvider";
import { authApi } from "@/lib/api/auth";

export default function ForgotPasswordClient() {
  const t = useT();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!email.trim()) return;
    setLoading(true);
    try {
      await authApi.forgotPassword(email.trim());
    } catch {
      // swallowed on purpose — neutral response
    } finally {
      setLoading(false);
      setSent(true);
    }
  }

  return (
    <AuthShell
      title={t("auth.forgot.title")}
      subtitle={t("auth.forgot.subtitle")}
      footer={
        <Link href="/login" className="font-semibold text-(--p) no-underline hover:underline">
          {t("auth.forgot.back")}
        </Link>
      }
    >
      {sent ? (
        <p className="text-sm text-(--ts)">
          {t("auth.forgot.sent")}
        </p>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <Input
            size="lg"
            label={t("auth.forgot.email")}
            type="email"
            isRequired
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            inputMode="email"
          />
          <Button type="submit" variant="primary" size="lg" isFullWidth isLoading={loading} isDisabled={loading || !email.trim()}>
            {t("auth.forgot.send")}
          </Button>
        </form>
      )}
    </AuthShell>
  );
}