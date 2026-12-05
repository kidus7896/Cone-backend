# Automatic ad review (Google Gemini)

When a seller submits an ad, Gemini looks at the title, description, category and up to 4 photos.

| Result | What happens |
|---|---|
| Clean | The ad goes live straight away (about 5-15 seconds). |
| Explicit or banned content (high confidence) | Rejected with a fixed message to the seller. |
| Photos clearly do not match the title (high confidence) | Rejected, the seller is asked to upload the real item. |
| Doubtful, suspected scam, low confidence, or the AI is unreachable | Stays "waiting for review" for staff. Nothing unchecked goes live. |

Edits to a live ad (new text or photos) are checked again within a minute. Decisions are recorded under the
"Cone AI review" account in the moderation history and audit log, and the AI's notes are saved on the listing
(`aiReview`) for staff.

## Set up
1. Get an API key in Google AI Studio (aistudio.google.com, "Get API key").
2. In `.env`: `GEMINI_API_KEY=<key>` (optional: `GEMINI_MODEL=<model name>`, `AUTO_MODERATION=false` to switch off).
3. Add the new column: `npx prisma migrate dev --name listing_ai_review`
4. Restart. The log says `Automatic ad review is ON`.

## Things to know
- Photos and ad text are sent to Google. Say so in your privacy policy and ask your lawyer about it.
- Free API tiers have limits and may allow Google to use the content to improve its products. Check the current terms
  before real users post, and consider the paid tier.
- AI makes mistakes both ways. Keep the Report button working and keep at least one moderator.
- Detecting child sexual abuse material is a legal matter. A general AI check is not enough for that; get legal advice.
- Reports from users still go to staff as before.
