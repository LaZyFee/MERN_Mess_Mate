/**
 * Instant loading UI for every authenticated app route.
 *
 * Lives at `(app)/loading.jsx` — the first boundary under the persistent
 * AppChrome layout — so it streams back the moment a navigation starts. The
 * group shell has its own, layout-shaped `loading.jsx` one segment deeper.
 */
import RouteLoading from "./components/RouteLoading";

export default function AppLoading() {
  return <RouteLoading />;
}
