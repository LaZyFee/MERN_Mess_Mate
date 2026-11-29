/* global process */
import { NextResponse } from "next/server";

const BACKEND_URL = process.env.BACKEND_URL || "http://localhost:5001";

// Allowlist of backend route prefixes the browser may reach
const ALLOWED_PREFIXES = [
  "users",
  "sessions",
  "messgroups",
  "memberships",
  "meals",
  "expenses",
  "money",
  "policies",
  "periods",
  "statements",
  "recurring",
  "reconciliation",
  "disputes",
  "notifications",
  "inbox",
  "attachments",
  "assets",
  "stats",
  "summary",
  "support",
  "routines",
  "shopping-list",
  "kitchen-inventory",
  "polls",
  "invite",
  "admin",
];

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "transfer-encoding",
  "upgrade",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "host",
]);

function filterRequestHeaders(headers) {
  const out = new Headers();
  for (const [key, value] of headers.entries()) {
    if (HOP_BY_HOP.has(key.toLowerCase())) continue;
    if (
      [
        "cookie",
        "idempotency-key",
        "x-csrf-token",
        "authorization",
        "content-type",
        "accept",
      ].includes(key.toLowerCase())
    ) {
      out.set(key, key.toLowerCase() === "cookie" ? stripExpiredAccessToken(value) : value);
    }
  }
  out.set("X-Client", "web");
  return out;
}

/**
 * The `mm_at` cookie outlives the access JWT it carries. Forwarding a dead one
 * makes every call answer 401 until the browser drops it — and `refreshToken`
 * (Path=/api) is still sent, so the browser API's silent rotation can take over
 * instead. Drop only the access token; everything else rides along untouched.
 * `mm_at` = `iat.exp.signature`, so the expiry is the middle segment.
 */
function stripExpiredAccessToken(cookieHeader) {
  if (!cookieHeader) return cookieHeader;
  const parts = cookieHeader.split(";");
  let changed = false;
  const kept = parts.filter((part) => {
    const cookie = part.trim();
    if (!cookie.startsWith("mm_at=")) return true;
    const value = decodeURIComponent(cookie.slice("mm_at=".length));
    const exp = Number(value.split(".")[1]) || 0;
    if (exp && exp * 1000 <= Date.now()) {
      changed = true;
      return false;
    }
    return true;
  });
  return changed ? kept.join(";") : cookieHeader;
}

// Optional defense-in-depth for the hidden admin plane: the backend only checks
// X-Admin-Key when ADMIN_PANEL_KEY is set, so the key is attached here (server
// env only — never NEXT_PUBLIC_*) and only for admin paths.
const ADMIN_PANEL_KEY = process.env.ADMIN_PANEL_KEY || "";

function withAdminKey(headers, isAdminPath) {
  if (isAdminPath && ADMIN_PANEL_KEY) headers.set("X-Admin-Key", ADMIN_PANEL_KEY);
  return headers;
}

function filterResponseHeaders(headers) {
  const out = new Headers();
  for (const [key, value] of headers.entries()) {
    const k = key.toLowerCase();
    if (HOP_BY_HOP.has(k)) continue;
    if (k === "set-cookie") {
      out.append("set-cookie", value);
      continue;
    }
    if (["content-type", "content-disposition", "cache-control"].includes(k)) {
      out.set(key, value);
    }
  }
  return out;
}

async function handler(request, { params }) {
  const { path } = await params;
  const segments = Array.isArray(path) ? path : [];
  const [first] = segments;
  if (!first || !ALLOWED_PREFIXES.includes(first)) {
    return NextResponse.json({ msg: "Not found" }, { status: 404 });
  }

  const url = new URL(request.url);
  const target = `${BACKEND_URL}/api/${segments.join("/")}${url.search}`;
  const method = request.method;

  const body = ["GET", "HEAD"].includes(method)
    ? undefined
    : await request.arrayBuffer();

  const res = await fetch(target, {
    method,
    headers: withAdminKey(filterRequestHeaders(request.headers), first === "admin"),
    body,
    credentials: "include",
    redirect: "manual",
  });

  const headers = filterResponseHeaders(res.headers);

  if (res.headers.get("content-type")?.includes("application/json") || res.status === 204) {
    const data = await res.text();
    return new NextResponse(data, { status: res.status, headers });
  }
  // stream blobs (attachments, xlsx, pdf)
  return new NextResponse(res.body, { status: res.status, headers });
}

export { handler as GET, handler as POST, handler as PUT, handler as PATCH, handler as DELETE };