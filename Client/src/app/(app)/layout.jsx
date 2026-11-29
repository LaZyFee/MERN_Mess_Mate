import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifyToken } from "@/lib/auth/authHelpers";
import AuthHydrator from "@/lib/store/AuthHydrator";
import { ToastProvider } from "@/components/shared/ToastProvider";
import RealtimeProvider from "@/components/realtime/RealtimeProvider";
import AppChrome from "./AppChrome";

export default async function AppLayout({ children }) {
  const cookieStore = await cookies();
  const user = await verifyToken();
  // Only hard-redirect when there is no session at all. If the access token
  // (mm_at) is expired but a refreshToken still exists, let the page render so
  // the client-side API layer can silently rotate the token (browserApi
  // _refreshToken) on the first request instead of forcing a login.
  const hasRefreshToken = cookieStore.has("refreshToken");
  if (!user && !hasRefreshToken) {
    // mm_at outlives the JWT inside it (both 1 h, but see middleware.js): drop
    // the dead value here, otherwise middleware sees it on the next navigation
    // and bounces `/` → `/dashboard` → `/login` for an anonymous visitor.
    try {
      cookieStore.delete("mm_at");
    } catch {
      // Server Component render is read-only in some contexts — harmless.
    }
    redirect("/login");
  }

  return (
    <ToastProvider>
      <AuthHydrator initialUser={user} />
      <RealtimeProvider />
      <AppChrome>{children}</AppChrome>
    </ToastProvider>
  );
}
