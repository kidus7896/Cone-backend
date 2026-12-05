import { config } from "../config";
import { getObject } from "../lib/storage";
import { buildUserPrompt, parseVerdict, ReviewInput, SYSTEM_PROMPT, Verdict } from "./rules";

export class ReviewUnavailable extends Error {}
// Gemini refused to look at the content for safety reasons (treated as a sign of banned content).
export class ReviewBlocked extends Error {}

const MAX_PHOTOS_SENT = 4;

interface GeminiResponse {
  promptFeedback?: { blockReason?: string };
  candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string }> } }>;
}

export async function askGemini(input: ReviewInput, photoKeys: string[]): Promise<Verdict> {
  const parts: unknown[] = [{ text: buildUserPrompt(input) }];
  for (const key of photoKeys.slice(0, MAX_PHOTOS_SENT)) {
    const bytes = await getObject(key);
    parts.push({ inline_data: { mime_type: "image/webp", data: bytes.toString("base64") } });
  }

  const noBlock = ["HARM_CATEGORY_HARASSMENT", "HARM_CATEGORY_HATE_SPEECH", "HARM_CATEGORY_SEXUALLY_EXPLICIT", "HARM_CATEGORY_DANGEROUS_CONTENT"].map(
    (category) => ({ category, threshold: "BLOCK_NONE" })
  );

  let res: Response;
  try {
    res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.GEMINI_MODEL)}:generateContent`,
      {
        method: "POST",
        headers: { "x-goog-api-key": config.GEMINI_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{ role: "user", parts }],
          generationConfig: { temperature: 0, responseMimeType: "application/json" },
          safetySettings: noBlock,
        }),
        signal: AbortSignal.timeout(40_000),
      }
    );
  } catch (err) {
    throw new ReviewUnavailable(`request failed: ${err instanceof Error ? err.message : err}`);
  }

  const text = await res.text();
  if (!res.ok) throw new ReviewUnavailable(`HTTP ${res.status}: ${text.slice(0, 300)}`);

  let json: GeminiResponse;
  try {
    json = JSON.parse(text) as GeminiResponse;
  } catch {
    throw new ReviewUnavailable("reply was not JSON");
  }
  if (json.promptFeedback?.blockReason) throw new ReviewBlocked(`blocked: ${json.promptFeedback.blockReason}`);
  const candidate = json.candidates?.[0];
  if (candidate?.finishReason === "SAFETY" || candidate?.finishReason === "PROHIBITED_CONTENT") {
    throw new ReviewBlocked(`blocked: ${candidate.finishReason}`);
  }
  const answer = candidate?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  const verdict = parseVerdict(answer);
  if (!verdict) throw new ReviewUnavailable(`could not read the answer: ${answer.slice(0, 200)}`);
  return verdict;
}
