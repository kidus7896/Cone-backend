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

// AfroMessage (Ethiopian SMS gateway): POST https://api.afromessage.com/api/send
//   Authorization: Bearer <API key>   body: { to, message, from?, sender? }
//   from   = the "identifier ID" shown in the AfroMessage dashboard (optional)
//   sender = an approved sender name (optional; leave empty until AfroMessage approves one)
// A reply with HTTP 200 can still be a failure: success is { "acknowledge": "success" }.
// Verify with a real account before launch (a free account may only reach certain numbers).
class AfroMessageSms implements SmsProvider {
  async send(to: string, message: string) {
    const body: Record<string, string> = { to, message };
    if (config.SMS_IDENTIFIER_ID) body.from = config.SMS_IDENTIFIER_ID;
    if (config.SMS_SENDER_NAME) body.sender = config.SMS_SENDER_NAME;

    let res: Response;
    try {
      res = await fetch("https://api.afromessage.com/api/send", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.SMS_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });
    } catch (err) {
      console.error("[sms:afromessage] request failed:", err instanceof Error ? err.message : err);
      throw new AppError(502, "code_delivery_failed", "We could not send your code. Please try again.");
    }

    const text = await res.text();
    let json: { acknowledge?: string; response?: unknown } | null = null;
    try {
      json = JSON.parse(text);
    } catch {
      // not JSON; handled below
    }
    if (!res.ok || json?.acknowledge !== "success") {
      // The API key is never logged. The provider's own explanation is, so problems can be fixed.
      console.error(`[sms:afromessage] not sent (HTTP ${res.status}): ${text.slice(0, 300)}`);
      throw new AppError(502, "code_delivery_failed", "We could not send your code. Please try again.");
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

// Telegram first (free) for numbers that linked the bot; everyone else gets an SMS.
// If the Telegram message itself fails, the SMS is tried too.
class TelegramThenSms implements SmsProvider {
  constructor(private sms: SmsProvider) {}
  async send(to: string, message: string) {
    const link = await prisma.telegramLink.findUnique({ where: { phone: to } });
    if (link) {
      try {
        await sendTelegramMessage(link.chatId, message);
        return;
      } catch (err) {
        console.error("[otp] Telegram delivery failed, trying SMS:", err instanceof Error ? err.message : err);
      }
    }
    await this.sms.send(to, message);
  }
}

export function createSmsProvider(): SmsProvider {
  if (config.SMS_PROVIDER === "telegram") return new TelegramSms();
  if (config.SMS_PROVIDER === "afromessage" && config.TELEGRAM_BOT_TOKEN) {
    return new TelegramThenSms(new AfroMessageSms());
  }
  return config.SMS_PROVIDER === "afromessage" ? new AfroMessageSms() : new ConsoleSms();
}
