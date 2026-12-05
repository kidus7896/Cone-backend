import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().min(1),
  CORS_ORIGINS: z.string().default(""),
  // Number of reverse proxies in front of the app (for correct client IPs).
  TRUST_PROXY: z.coerce.number().default(0),
  APP_SECRET: z.string().min(32, "APP_SECRET must be at least 32 characters"),
  SMS_PROVIDER: z.enum(["console", "afromessage", "telegram"]).default("console"),
  SMS_API_KEY: z.string().default(""),
  // Optional. "from" = identifier ID in the AfroMessage dashboard; sender = an approved sender name.
  SMS_IDENTIFIER_ID: z.string().trim().default(""),
  SMS_SENDER_NAME: z.string().trim().default(""),
  // Automatic ad review with Google Gemini (key from Google AI Studio). Without a key, ads wait for staff.
  GEMINI_API_KEY: z.string().trim().default(""),
  GEMINI_MODEL: z.string().trim().default("gemini-3.8-flash"),
  AUTO_MODERATION: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  // Telegram bot (from @BotFather). With SMS_PROVIDER=telegram, sign-in codes are sent through the bot.
  // Spaces, quotes and a leading "bot" are common copy-paste slips, so they are removed.
  TELEGRAM_BOT_TOKEN: z
    .string()
    .default("")
    .transform((v) => v.trim().replace(/^["']|["']$/g, "").trim().replace(/^bot(?=\d)/i, "")),
  TELEGRAM_BOT_USERNAME: z
    .string()
    .default("")
    .transform((v) => v.trim().replace(/^["']|["']$/g, "").replace(/^@/, "")),
  OTP_TTL_SECONDS: z.coerce.number().default(300),
  OTP_MAX_ATTEMPTS: z.coerce.number().default(5),
  SESSION_TTL_DAYS: z.coerce.number().default(30),
  // Where photos are kept. "local" (a folder on this machine) is for testing only; production needs "s3".
  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  LOCAL_UPLOAD_DIR: z.string().default("uploads"),
  // S3-compatible photo storage. Required in production.
  S3_ENDPOINT: z.string().default(""),
  S3_REGION: z.string().default("us-east-1"),
  S3_BUCKET: z.string().default(""),
  S3_ACCESS_KEY: z.string().default(""),
  S3_SECRET_KEY: z.string().default(""),
  PUBLIC_MEDIA_BASE_URL: z.string().default(""),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // Fail fast at startup with a readable list of what is wrong.
  const problems = parsed.error.issues
    .map((i) => `${i.path.join(".")}: ${i.message}`)
    .join("\n");
  throw new Error(`Invalid environment configuration:\n${problems}`);
}

if (parsed.data.SMS_PROVIDER === "afromessage" && !parsed.data.SMS_API_KEY) {
  throw new Error("SMS_API_KEY is required when SMS_PROVIDER=afromessage");
}

if (parsed.data.SMS_PROVIDER === "telegram" && (!parsed.data.TELEGRAM_BOT_TOKEN || !parsed.data.TELEGRAM_BOT_USERNAME)) {
  throw new Error("TELEGRAM_BOT_TOKEN and TELEGRAM_BOT_USERNAME are required when SMS_PROVIDER=telegram");
}

if (parsed.data.NODE_ENV === "production" && parsed.data.SMS_PROVIDER === "console") {
  throw new Error("SMS_PROVIDER=console is not allowed in production");
}

if (parsed.data.NODE_ENV === "production" && parsed.data.STORAGE_DRIVER !== "s3") {
  throw new Error("STORAGE_DRIVER must be s3 in production");
}

if (parsed.data.NODE_ENV === "production") {
  const d = parsed.data;
  if (!d.S3_BUCKET || !d.S3_ACCESS_KEY || !d.S3_SECRET_KEY || !d.PUBLIC_MEDIA_BASE_URL) {
    throw new Error("S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY and PUBLIC_MEDIA_BASE_URL are required in production");
  }
}

export const config = parsed.data;
