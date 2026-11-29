/**
 * SSR Page — Layer 2.
 * Fetches groups server-side; passes initialGroups to HomeClient (CSR).
 *
 * A Server Component cannot persist the rotated cookies a refresh would return,
 * so — like (app)/layout.jsx — an expired access token with a still-usable
 * `refreshToken` must render, not redirect: the client API layer rotates the
 * token on its first call. Redirecting here is what turned a returning visitor
 * into a `/ → /dashboard → /login` bounce with a 401 in the console.
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getMyGroups } from "@/lib/actions/groups";
import HomeClient from "../HomeClient";

export const metadata = { title: "Home — MealMate" };

export default async function AppHomePage() {
  let initialGroups = [];
  try {
    initialGroups = await getMyGroups();
  } catch (error) {
    const cookieStore = await cookies();
    if (error?.status === 401 && !cookieStore.has("refreshToken")) {
      redirect("/login?next=%2F");
    }
    // Expired access token but a refresh cookie exists, or a transient backend
    // failure: render the shell with no groups. HomeClient's refresh action
    // re-fetches through the BFF, which rotates the token silently.
  }

  return (
    <main className="min-h-[calc(100dvh-3.5rem)] bg-(--bg) px-4 py-6 sm:px-6 sm:py-9 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <HomeClient initialGroups={initialGroups} />
      </div>
    </main>
  );
}
