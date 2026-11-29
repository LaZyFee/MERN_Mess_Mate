"use client";

import { useEffect } from "react";
import { useAuthStore } from "./authStore";
import { authApi } from "@/lib/api/auth";

/**
 * Seeds the client authStore from server-rendered session props.
 * Rendered once in the protected layout with initialUser.
 *
 * When `initialUser` is absent (e.g. mm_at expired but refreshToken still
 * valid), attempts a client-side /users/profile fetch. browserApi auto-refreshes
 * the access token on 401, so a successful response re-hydrates the store and
 * the session survives a page refresh without forcing a login.
 */
export default function AuthHydrator({ initialUser }) {
  const hydrate = useAuthStore((s) => s.hydrate);
  const clear = useAuthStore((s) => s.clear);

  useEffect(() => {
    if (initialUser) {
      hydrate({
        user: initialUser,
        roles: initialUser.roles || [],
        isAdmin: Boolean(initialUser.isAdmin),
      });
      return;
    }

    let active = true;
    authApi
      .getProfile({ silent: true })
      .then((result) => {
        if (!active) return;
        const user = result?.user || result || null;
        if (user) {
          hydrate({
            user,
            roles: user.roles || [],
            isAdmin: Boolean(user.isAdmin),
          });
        } else {
          clear();
        }
      })
      .catch(() => {
        if (active) clear();
      });

    return () => {
      active = false;
    };
  }, [initialUser, hydrate, clear]);

  return null;
}
