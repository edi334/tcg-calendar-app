import { Platform } from "react-native";

declare global {
  interface Window {
    __RUNTIME_CONFIG__?: { apiUrl?: string; googleWebClientId?: string };
  }
}

// On web, the container injects window.__RUNTIME_CONFIG__ at pod startup —
// apiUrl from a ConfigMap, googleWebClientId from a Secret (see
// app/docker-entrypoint.d/) — so one image works in any environment with no
// rebuild. Neither is baked in by Metro at export time; the fallback to
// EXPO_PUBLIC_* only matters for native builds and local `expo start --web`,
// where nothing injects a runtime global.
function fromRuntimeConfig(key: "apiUrl" | "googleWebClientId"): string | undefined {
  if (Platform.OS !== "web" || typeof window === "undefined") return undefined;
  return window.__RUNTIME_CONFIG__?.[key] || undefined;
}

export function getApiUrl(): string {
  return fromRuntimeConfig("apiUrl") ?? process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:4000";
}

export function getGoogleWebClientId(): string | undefined {
  return fromRuntimeConfig("googleWebClientId") ?? process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
}
