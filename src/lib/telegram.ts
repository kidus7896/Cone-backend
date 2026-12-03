import { config } from "../config";
import { prisma } from "../db";
import { normalizePhone } from "./phone";

// Telegram bot used to deliver sign-in codes.
// Flow: the person opens the bot, taps Start, then taps "Share my phone number". Telegram itself
// confirms the number belongs to that account, so we save phone -> chat. After that, code
// requests for that number are delivered by the bot instead of SMS.

const API = () => `https://api.telegram.org/bot${config.TELEGRAM_BOT_TOKEN}`;

async function call<T>(method: string, payload: Record<string, unknown> = {}, timeoutMs = 15000): Promise<T> {
  const res = await fetch(`${API()}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const json = (await res.json()) as { ok: boolean; result?: T; description?: string };
  if (!json.ok) throw new Error(`Telegram ${method} failed: ${json.description ?? res.status}`);
  return json.result as T;
}

export async function sendTelegramMessage(chatId: string | number, text: string, replyMarkup?: object) {
  await call("sendMessage", { chat_id: chatId, text, reply_markup: replyMarkup });
}

// ---- Message handling (kept separate from the network so it can be tested) ----

export interface TgUpdate {
  update_id: number;
  message?: {
    from?: { id: number };
    chat: { id: number; type: string };
    text?: string;
    contact?: { phone_number: string; user_id?: number };
  };
}

export interface TgIo {
  send(chatId: number, text: string, replyMarkup?: object): Promise<void>;
  saveLink(phone: string, chatId: string): Promise<void>;
}

const SHARE_BUTTON = {
  keyboard: [[{ text: "Share my phone number", request_contact: true }]],
  resize_keyboard: true,
  one_time_keyboard: true,
};

export async function handleUpdate(update: TgUpdate, io: TgIo): Promise<void> {
  const m = update.message;
  if (!m || m.chat.type !== "private") return;

  if (m.contact) {
    // Only accept the person's own number, never a contact card of someone else.
    if (!m.from || m.contact.user_id !== m.from.id) {
      await io.send(m.chat.id, "Please tap the button to share your own phone number.", SHARE_BUTTON);
      return;
    }
    const phone = normalizePhone(m.contact.phone_number);
    if (!phone) {
      await io.send(m.chat.id, "Cone works with Ethiopian mobile numbers (09... or 07...). This Telegram account uses a different number.");
      return;
    }
    await io.saveLink(phone, String(m.chat.id));
    await io.send(
      m.chat.id,
      `Done! ${phone} is linked. Go back to Cone and ask for a sign-in code. It will arrive here.`,
      { remove_keyboard: true }
    );
    return;
  }

  await io.send(
    m.chat.id,
    "Welcome to Cone! Tap the button below to share your phone number. We will send your sign-in codes here.",
    SHARE_BUTTON
  );
}

const realIo: TgIo = {
  send: (chatId, text, markup) => sendTelegramMessage(chatId, text, markup),
  saveLink: async (phone, chatId) => {
    await prisma.telegramLink.upsert({
      where: { phone },
      create: { phone, chatId },
      update: { chatId },
    });
  },
};

// Long polling: no public address is needed, so it works in a Codespace and on any server.
// Run only ONE copy per bot token (two running copies fight over the messages).
export function startTelegramBot(): void {
  let offset = 0;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  (async () => {
    try {
      await call("deleteWebhook"); // polling does not work while a webhook is set
      console.log(`Telegram bot started (@${config.TELEGRAM_BOT_USERNAME || "unknown"})`);
    } catch (err) {
      console.error("Telegram bot could not start:", err instanceof Error ? err.message : err);
    }
    for (;;) {
      try {
        const updates = await call<TgUpdate[]>(
          "getUpdates",
          { offset, timeout: 25, allowed_updates: ["message"] },
          40000
        );
        for (const u of updates) {
          offset = u.update_id + 1;
          await handleUpdate(u, realIo).catch((e) => console.error("Telegram update failed", e));
        }
      } catch (err) {
        console.error("Telegram polling error:", err instanceof Error ? err.message : err);
        await sleep(5000);
      }
    }
  })().catch((e) => console.error("Telegram bot stopped", e));
}
