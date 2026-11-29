"use client";

import { useState } from "react";
import Link from "next/link";
import { LuSave, LuShieldCheck, LuShieldOff, LuMonitor, LuLifeBuoy, LuArrowUpRight } from "react-icons/lu";
import Button from "@/components/shared/Button";
import Card from "@/components/shared/Card";
import Checkbox from "@/components/shared/Checkbox";
import Input from "@/components/shared/Input";
import PasswordStrengthMeter from "@/components/shared/PasswordStrengthMeter";
import ProfileAvatarUpload from "@/components/shared/ProfileAvatarUpload";
import { useToast } from "@/components/shared/ToastProvider";
import { authApi } from "@/lib/api/auth";
import { notificationsApi } from "@/lib/api/notifications";
import { useAuthStore } from "@/lib/store/authStore";
import { useT } from "@/lib/i18n/LangProvider";

export default function ProfileClient({ initialProfile, notificationPrefsSlot = null }) {
  const t = useT();
  const { showToast } = useToast();
  const setUser = useAuthStore((s) => s.setUser);

  const [profile, setProfile] = useState(initialProfile || {});
  const [username, setUsername] = useState(profile.username || "");
  const [phone, setPhone] = useState(profile.phone || "");
  const [whatsapp, setWhatsapp] = useState(profile.whatsapp || "");
  const [savingProfile, setSavingProfile] = useState(false);

  const [avatarFile, setAvatarFile] = useState(null);
  const [avatarPreview, setAvatarPreview] = useState(profile.profilePic || null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);

  const [consent, setConsent] = useState(Boolean(profile.whatsappConsent));
  const [savingConsent, setSavingConsent] = useState(false);
  const [twoFactorSetup, setTwoFactorSetup] = useState(null);
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [twoFactorRecoveryCodes, setTwoFactorRecoveryCodes] = useState([]);
  const [twoFactorBusy, setTwoFactorBusy] = useState(false);
  const [disablePassword, setDisablePassword] = useState("");
  const [disableCode, setDisableCode] = useState("");

  const saveProfile = async () => {
    setSavingProfile(true);
    try {
      const res = await authApi.updateProfile({
        username: username.trim(),
        phone: phone.trim() || undefined,
        whatsapp: whatsapp.trim() || undefined,
      });
      const next = res?.user || { ...profile, username, phone, whatsapp };
      setProfile(next);
      setUser?.(next);
      showToast({ status: "success", title: t("profile.saved") });
    } catch (ex) {
      showToast({ status: "error", title: t("shell.error"), description: ex?.data?.msg || ex?.message });
    } finally {
      setSavingProfile(false);
    }
  };

  const uploadAvatar = async () => {
    if (!avatarFile) return;
    setUploadingAvatar(true);
    try {
      const res = await authApi.uploadProfilePic(avatarFile);
      const pic = res?.profilePic || res?.user?.profilePic;
      setAvatarFile(null);
      setAvatarPreview(pic || avatarPreview);
      showToast({ status: "success", title: t("profile.photoUpdated") });
    } catch (ex) {
      showToast({ status: "error", title: t("shell.error"), description: ex?.data?.msg || ex?.message });
    } finally {
      setUploadingAvatar(false);
    }
  };

  const changePassword = async () => {
    const strong = newPassword.length >= 8 && /[A-Z]/.test(newPassword) && /[a-z]/.test(newPassword) && /\d/.test(newPassword);
    if (!currentPassword || !strong) {
      showToast({ status: "warning", title: t("profile.checkPassword"), description: t("profile.passwordRules") });
      return;
    }
    setSavingPassword(true);
    try {
      await authApi.changePassword({ currentPassword, newPassword });
      setCurrentPassword("");
      setNewPassword("");
      showToast({ status: "success", title: t("profile.passwordChanged") });
    } catch (ex) {
      showToast({ status: "error", title: t("shell.error"), description: ex?.data?.msg || ex?.message });
    } finally {
      setSavingPassword(false);
    }
  };

  const toggleConsent = async () => {
    const next = !consent;
    setSavingConsent(true);
    try {
      await notificationsApi.setWhatsappConsent(next);
      setConsent(next);
      showToast({ status: "success", title: next ? t("profile.whatsappOn") : t("profile.whatsappOff") });
    } catch (ex) {
      showToast({ status: "error", title: t("shell.error"), description: ex?.data?.msg || ex?.message });
    } finally {
      setSavingConsent(false);
    }
  };

  const setupTwoFactor = async () => {
    setTwoFactorBusy(true);
    try {
      const data = await authApi.setupTwoFactor();
      setTwoFactorSetup({ secret: data?.secret, otpauthUrl: data?.otpauthUrl });
      setTwoFactorRecoveryCodes([]);
    } catch (ex) {
      showToast({ status: "error", title: t("shell.error"), description: ex?.data?.msg || ex?.message });
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const verifyTwoFactor = async () => {
    if (!/^\d{6}$/.test(twoFactorCode)) {
      showToast({ status: "warning", title: t("profile.enter2faCode") });
      return;
    }
    setTwoFactorBusy(true);
    try {
      const data = await authApi.verifyTwoFactor(twoFactorCode);
      setTwoFactorRecoveryCodes(data?.recoveryCodes || []);
      setTwoFactorSetup(null);
      setTwoFactorCode("");
      showToast({ status: "success", title: t("profile.twofaEnabled") });
    } catch (ex) {
      showToast({ status: "error", title: "Could not verify 2FA", description: ex?.data?.msg || ex?.message });
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const disableTwoFactor = async () => {
    if (!disablePassword || !disableCode.trim()) {
      showToast({ status: "warning", title: t("profile.passwordAndCode") });
      return;
    }
    setTwoFactorBusy(true);
    try {
      await authApi.disableTwoFactor({ password: disablePassword, code: disableCode.trim() });
      setDisablePassword("");
      setDisableCode("");
      showToast({ status: "success", title: t("profile.twofaDisabled") });
    } catch (ex) {
      showToast({ status: "error", title: t("shell.error"), description: ex?.data?.msg || ex?.message });
    } finally {
      setTwoFactorBusy(false);
    }
  };

  return (
    <div>
      <div className="min-w-0 space-y-4">

        <Card variant="outlined" padding="lg" className="min-w-0 rounded-2xl">
          <h2 className="mb-3 text-sm font-bold text-(--tp)">{t("profile.photo")}</h2>
          <ProfileAvatarUpload
            avatarPreview={avatarPreview}
            avatarFile={avatarFile}
            name={username || t("profile.user")}
            onFileChange={(file) => setAvatarFile(file || null)}
            onRemove={() => setAvatarFile(null)}
          />
          {avatarFile && (
            <Button variant="primary" className="mt-2" size="md" isLoading={uploadingAvatar} isDisabled={uploadingAvatar || !avatarFile} onClick={uploadAvatar}>
              {t("profile.uploadPhoto")}
            </Button>
          )}
        </Card>

        <Card variant="outlined" padding="lg" className="min-w-0 rounded-2xl">
          <h2 className="mb-3 text-sm font-bold text-(--tp)">{t("profile.account")}</h2>
          <div className="space-y-3">
            <Input size="lg" label={t("profile.username")} value={username} onChange={(e) => setUsername(e.target.value)} />
            <Input size="lg" label={t("profile.email")} value={profile.email || ""} isReadOnly helperText={t("profile.emailReadOnly")} />
            <Input size="lg" type="tel" label={t("profile.phone")} value={phone} onChange={(e) => setPhone(e.target.value)} />
            <Input
              size="lg"
              type="tel"
              label={t("profile.whatsapp")}
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)}
              placeholder="+8801XXXXXXXXX"
            />
            <Button variant="primary" size="lg" isFullWidth leftIcon={<LuSave size={15} />} isLoading={savingProfile} isDisabled={savingProfile} onClick={saveProfile}>
              {t("profile.saveChanges")}
            </Button>
          </div>
        </Card>

        <Card variant="outlined" padding="lg" className="min-w-0 rounded-2xl">
          <h2 className="mb-2 flex items-center gap-2 text-sm font-bold text-(--tp)">
            <LuShieldCheck size={16} className="text-(--p)" /> WhatsApp consent
          </h2>
          <p className="mb-2 text-xs text-(--tm)">{t("profile.whatsappConsentDesc")}</p>
          <Checkbox
            label={t("profile.whatsappConsentLabel")}
            isChecked={consent}
            isDisabled={savingConsent}
            onChange={toggleConsent}
          />
        </Card>

        <Card variant="outlined" padding="lg" className="min-w-0 rounded-2xl">
          <h2 className="mb-2 flex items-center gap-2 text-sm font-bold text-(--tp)">
            <LuShieldCheck size={16} className="text-(--p)" /> {t("profile.twoFactor")}
          </h2>
          {twoFactorSetup ? (
            <div className="space-y-3">
              <p className="text-xs text-(--tm)">{t("profile.twofaSetupDesc")}</p>
              <div className="rounded-lg border border-(--bd) bg-(--bgm) px-3 py-2 font-mono text-sm text-(--tp)">
                {twoFactorSetup.secret}
              </div>
              <Input
                size="lg"
                label={t("profile.authenticatorCode")}
                value={twoFactorCode}
                inputMode="numeric"
                maxLength={6}
                autoComplete="one-time-code"
                onChange={(event) => setTwoFactorCode(event.target.value)}
              />
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" onClick={() => setTwoFactorSetup(null)} isDisabled={twoFactorBusy}>{t("shell.cancel")}</Button>
                <Button variant="primary" className="flex-1" isLoading={twoFactorBusy} isDisabled={twoFactorBusy} onClick={verifyTwoFactor}>{t("profile.enable2fa")}</Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {twoFactorRecoveryCodes.length > 0 && (
                <div className="rounded-lg border border-(--warning) bg-(--warning-bg) p-3">
                  <p className="mb-2 text-xs font-bold text-(--warning)">{t("profile.saveRecoveryCodes")}</p>
                  <code className="block whitespace-pre-wrap text-xs text-(--tp)">
                    {twoFactorRecoveryCodes.join("\n")}
                  </code>
                </div>
              )}
              <Button variant="primary" size="md" leftIcon={<LuShieldCheck size={14} />} isLoading={twoFactorBusy} onClick={setupTwoFactor}>
                {t("profile.setupAuthenticator")}
              </Button>
              <div className="grid gap-2 border-t border-(--bd) pt-3 sm:grid-cols-2">
                <Input
                  size="lg"
                  type="password"
                  label={t("profile.password")}
                  value={disablePassword}
                  onChange={(event) => setDisablePassword(event.target.value)}
                  autoComplete="current-password"
                />
                <Input
                  size="lg"
                  label={t("profile.authenticatorCode")}
                  value={disableCode}
                  inputMode="text"
                  maxLength={8}
                  onChange={(event) => setDisableCode(event.target.value)}
                />
              </div>
              <Button size="md" variant="danger" leftIcon={<LuShieldOff size={14} />} isLoading={twoFactorBusy} onClick={disableTwoFactor}>
                {t("profile.disable2fa")}
              </Button>
            </div>
          )}
        </Card>

        <Card variant="outlined" padding="lg" className="min-w-0 rounded-2xl">
          <h2 className="mb-3 text-sm font-bold text-(--tp)">{t("profile.changePassword")}</h2>
          <div className="space-y-3">
            <Input
              size="lg"
              type="password"
              label={t("profile.currentPassword")}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
            />
            <Input
              size="lg"
              type="password"
              label={t("profile.newPassword")}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
            />
            {newPassword && <PasswordStrengthMeter password={newPassword} />}
            <Button variant="primary" size="lg" isFullWidth isLoading={savingPassword} isDisabled={savingPassword} onClick={changePassword}>
              {t("profile.updatePassword")}
            </Button>
          </div>
        </Card>
        <Card variant="outlined" padding="md" className="flex flex-col gap-3 bg-(--pale) sm:flex-row sm:items-center sm:justify-between">
          <div><h2 className="font-bold text-(--tp)">{t("profile.accountSecurity")}</h2><p className="mt-1 text-sm text-(--tm)">{t("profile.accountSecurityDesc")}</p></div>
          <Button as={Link} href="/profile/sessions" variant="outline" size="md" leftIcon={<LuMonitor size={16} />} rightIcon={<LuArrowUpRight size={15} />} className="shrink-0 mt-3">{t("profile.deviceSessions")}</Button>
        </Card>
        {notificationPrefsSlot}
      </div>
      <div className="space-y-4 py-10">
        <Card variant="outlined" padding="lg" className="rounded-2xl">
          <span className="grid size-10 place-items-center rounded-xl bg-(--pale) text-(--p)"><LuShieldCheck size={20} /></span>
          <h2 className="mt-4 font-bold text-(--tp)">{t("profile.keepSecure")}</h2>
          <p className="mt-2 text-sm leading-relaxed text-(--tm)">{t("profile.keepSecureDesc")}</p>
        </Card>
        <Card variant="outlined" padding="lg" className="rounded-2xl">
          <span className="grid size-10 place-items-center rounded-xl bg-(--pale) text-(--p)"><LuLifeBuoy size={20} /></span>
          <h2 className="mt-4 font-bold text-(--tp)">{t("profile.needHand")}</h2>
          <p className="mt-2 text-sm leading-relaxed text-(--tm)">{t("profile.needHandDesc")}</p>
          <Button as={Link} href="/support" variant="outline" size="md" isFullWidth className="mt-4">{t("profile.openSupport")}</Button>
        </Card>
      </div>
    </div>
  );
}
