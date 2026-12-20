import { inArray } from "drizzle-orm";
import { db } from "../db/client.js";
import { pushTokens } from "../db/schema.js";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const CHUNK_SIZE = 100; // Expo's push API limit per request

export interface ExpoPushMessage {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

// Expo answers 200 even when it couldn't send anything; the real outcome is
// one ticket per message, in the order the messages were sent.
interface ExpoPushTicket {
  status: "ok" | "error";
  message?: string;
  details?: { error?: string };
}

function isExpoPushToken(token: string): boolean {
  return token.startsWith("ExponentPushToken[") || token.startsWith("ExpoPushToken[");
}

export async function sendExpoPushNotifications(messages: ExpoPushMessage[]): Promise<void> {
  const valid = messages.filter((m) => isExpoPushToken(m.to));

  for (let i = 0; i < valid.length; i += CHUNK_SIZE) {
    const chunk = valid.slice(i, i + CHUNK_SIZE);
    try {
      const upstream = await fetch(EXPO_PUSH_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(chunk),
      });
      if (!upstream.ok) {
        console.error(`[push] Expo push API responded ${upstream.status}`);
        continue;
      }
      const { data: tickets } = (await upstream.json()) as { data: ExpoPushTicket[] };
      const failed = tickets.filter((t) => t.status === "error");
      console.log(`[push] Expo accepted ${tickets.length - failed.length} of ${chunk.length} notification(s)`);
      for (const reason of new Set(failed.map((t) => `${t.details?.error ?? "unknown"}: ${t.message}`))) {
        console.error(`[push] Rejected by Expo — ${reason}`);
      }

      // The app was uninstalled or its token rotated; it will never work again.
      const dead = chunk.filter((_, n) => tickets[n]?.details?.error === "DeviceNotRegistered").map((m) => m.to);
      if (dead.length > 0) {
        await db.delete(pushTokens).where(inArray(pushTokens.token, dead));
        console.log(`[push] Removed ${dead.length} unregistered device(s)`);
      }
    } catch (err) {
      console.error("[push] Failed to send batch:", err);
    }
  }
}
