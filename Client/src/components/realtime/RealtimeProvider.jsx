"use client";
/* global process */

/**
 * T9.7 — Realtime bridge.
 * Connects Socket.IO with the HttpOnly `mm_at` cookie (no token in JS), joins
 * the active group room and broadcasts domain events on `window` so feature
 * clients can refresh only the data they own.
 *
 * Transport notes:
 *  - The socket server MUST share the HTTP API's origin/domain so the `mm_at`
 *    cookie is sent on the handshake (see Server/docs/VERCEL_DEPLOYMENT.md).
 *  - Only connects when NEXT_PUBLIC_SOCKET_URL is set; otherwise stays offline.
 *  - Rejoining the group room is re-done on every (re)connect, because a
 *    transport drop loses the server-side room membership.
 */
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { io } from "socket.io-client";
import { useGroupStore } from "@/lib/store/groupStore";

export const REALTIME_EVENT = "mealmate:realtime";

const GROUP_EVENTS = [
  "meal-updated",
  "expense-updated",
  "duty-updated",
  "menu-updated",
  "note-created",
  "note-updated",
  "shoppingList-updated",
  "kitchenInventory-updated",
  "roster-published",
];

const USER_EVENTS = ["inbox-new"];

// Realtime is served by the long-running backend (Server/index.js), which also
// hosts the HTTP API. Without an explicit URL the socket.io client would default
// to the app origin and hammer the BFF proxy with endless /socket.io polling.
// So: only connect when explicitly configured. See Server/docs/VERCEL_DEPLOYMENT.md.
const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL || undefined;

function broadcast(event, payload) {
  try {
    window.dispatchEvent(new CustomEvent(REALTIME_EVENT, { detail: { event, payload } }));
  } catch {
    /* no-op: Event constructor unavailable */
  }
}

export default function RealtimeProvider() {
  const groupId = useGroupStore((s) => s.groupId);
  const pathname = usePathname();
  const socketRef = useRef(null);
  const joinedRef = useRef(null);
  // Latest groupId, readable from the socket's `connect` handler without
  // re-creating the socket every time the group changes.
  const groupIdRef = useRef(groupId);
  groupIdRef.current = groupId;

  // Connect once per authenticated session.
  useEffect(() => {
    if (!SOCKET_URL) return undefined; // realtime host not configured — stay offline
    const socket = io(SOCKET_URL, {
      withCredentials: true,
      transports: ["websocket", "polling"],
      reconnectionAttempts: 8,
    });
    socketRef.current = socket;

    const joinCurrentGroup = () => {
      const gid = groupIdRef.current;
      if (!gid) return;
      socket.emit("join-group", gid);
      joinedRef.current = gid;
    };

    GROUP_EVENTS.forEach((event) => socket.on(event, (payload) => broadcast(event, payload)));
    USER_EVENTS.forEach((event) => socket.on(event, (payload) => broadcast(event, payload)));

    // A reconnect is a brand-new server-side socket: room membership is gone, so
    // re-join the active group. Without this, live updates stop after any drop.
    socket.on("connect", joinCurrentGroup);

    // Make failures visible instead of silently going quiet.
    socket.on("connect_error", (err) => {
      console.warn("[realtime] socket connect_error:", err?.message || err);
    });
    socket.on("disconnect", (reason) => {
      if (reason !== "io client disconnect") {
        console.warn("[realtime] socket disconnected:", reason);
      }
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
      joinedRef.current = null;
    };
  }, []);

  // Join/leave the group room as the user navigates between groups.
  useEffect(() => {
    const socket = socketRef.current;
    if (!socket) return;
    if (groupId && joinedRef.current && joinedRef.current !== groupId) {
      socket.emit("leave-group", joinedRef.current);
    }
    if (groupId) {
      socket.emit("join-group", groupId);
      joinedRef.current = groupId;
    }
  }, [groupId, pathname]);

  return null;
}

/** Subscribe to a realtime event; handler is called with the event payload. */
export function onRealtime(handler) {
  if (typeof window === "undefined") return () => { };
  const listener = (e) => handler(e.detail.event, e.detail.payload);
  window.addEventListener(REALTIME_EVENT, listener);
  return () => window.removeEventListener(REALTIME_EVENT, listener);
}
