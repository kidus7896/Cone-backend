import { config } from "../config";
import { prisma } from "../db";
import { AppError } from "./errors";
import { sendTelegramMessage } from "./telegram";

export interface SmsProvider {
  send(toE164: string, message: string): Promise<void>;
}

// Development only: prints the message instead of sending it.
class ConsoleSms implements SmsProvider {
  async send(to: string, message: string) {
    console.log(`[sms:console] to=${to} message=${message}`);
  }
}

// AfroMessage (Ethiopian SMS gateway). The endpoint and field names below come from
// a third-party client library's documentation and have NOT been tested against the
// live API or the official reference. Verify with a real account before launch.
class AfroMessageSms implements SmsProvider {
  async send(to: string, message: string) {
    const res = await fetch("https://api.afromessage.com/api/send", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.SMS_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ to, message, from: config.SMS_SENDER_NAME }),
    });
    if (!res.ok) {
      throw new Error(`SMS provider returned HTTP ${res.status}`);
    }
  }
}

// Sends the code through the Cone Telegram bot. The person must first open the bot and share
// their phone number (see telegram.ts). In development the code is also printed to the log,
// so staff and test numbers without Telegram can still sign in.
class TelegramSms implements SmsProvider {
  async send(to: string, message: string) {
    if (config.NODE_ENV !== "production") console.log(`[otp:telegram] to=${to} message=${message}`);
    const link = await prisma.telegramLink.findUnique({ where: { phone: to } });
    if (!link) {
      throw new AppError(
        400,
        "telegram_not_linked",
        `To get your code, open @${config.TELEGRAM_BOT_USERNAME} in Telegram, tap Start, and share your phone number. Then request the code again.`
      );
    }
    try {
      await sendTelegramMessage(link.chatId, message);
    } catch {
      throw new AppError(502, "code_delivery_failed", "We could not send your code on Telegram. Please try again.");
    }
  }
}

export function createSmsProvider(): SmsProvider {
  if (config.SMS_PROVIDER === "telegram") return new TelegramSms();
  return config.SMS_PROVIDER === "afromessage" ? new AfroMessageSms() : new ConsoleSms();
}
