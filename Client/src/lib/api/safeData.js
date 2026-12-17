/**
 * Safely normalizes API responses into the { ok, data, error } shape
 * expected by the shared DataTable component.
 *
 * Handles:
 *  - Already-normalized { ok, data, error } objects
 *  - Plain arrays
 *  - Objects with a `data` array property
 *  - Objects whose first array-valued property holds the records
 */
export function parseRecordListResponse(response) {
  // Already normalized: { ok, data, error }
  if (response && typeof response === "object" && typeof response.ok === "boolean") {
    const data = Array.isArray(response.data) ? response.data : [];
    return response.ok ? { ok: true, data } : { ok: false, error: response.error || "Failed to load data" };
  }

  // Plain array response
  if (Array.isArray(response)) {
    return { ok: true, data: response };
  }

  // Object response — look for a records array
  if (response && typeof response === "object") {
    if (Array.isArray(response.data)) {
      return { ok: true, data: response.data };
    }
    for (const key of Object.keys(response)) {
      if (Array.isArray(response[key])) {
        return { ok: true, data: response[key] };
      }
    }
    return { ok: true, data: [] };
  }

  return { ok: false, error: "Invalid response format" };
}