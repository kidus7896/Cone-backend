import { recordAudit, recordModeration } from "../admin/audit";
import { config } from "../config";
import { prisma } from "../db";
import { getSettings } from "../lib/settings";
import { askGemini, ReviewBlocked } from "./gemini";
import { decide, SELLER_MESSAGES } from "./rules";

export const autoReviewEnabled = () => config.AUTO_MODERATION && !!config.GEMINI_API_KEY;

// Automatic decisions are recorded under this account so the audit trail stays complete.
// Its phone value is not a real number, so nobody can sign in as it.
async function systemUserId(): Promise<string> {
  const user = await prisma.user.upsert({
    where: { phone: "system:ai-review" },
    update: {},
    create: { phone: "system:ai-review", name: "Cone AI review", role: "moderator" },
  });
  return user.id;
}

const inFlight = new Set<string>();

/**
 * Reviews one listing that is waiting in pending_review and applies the result:
 * approve -> active, clear violation -> rejected, doubtful or failed -> stays for staff.
 * Returns what happened. Safe to call twice: the second call does nothing.
 */
export async function reviewListing(listingId: string): Promise<"approved" | "rejected" | "left_for_staff" | "skipped"> {
  if (!autoReviewEnabled() || inFlight.has(listingId)) return "skipped";
  inFlight.add(listingId);
  try {
    const listing = await prisma.listing.findUnique({
      where: { id: listingId },
      include: { images: { orderBy: { order: "asc" } }, category: true },
    });
    if (!listing || listing.status !== "pending_review") return "skipped";
    const version = listing.updatedAt;

    let outcome: ReturnType<typeof decide>;
    let record: Record<string, unknown>;
    try {
      const verdict = await askGemini(
        {
          title: listing.title,
          description: listing.description,
          categoryName: listing.category.name,
          priceEtb: listing.priceEtb,
          imageCount: listing.images.length,
        },
        listing.images.map((i) => i.storageKey)
      );
      outcome = decide(verdict);
      record = { source: "gemini", model: config.GEMINI_MODEL, verdict, decision: outcome.decision };
    } catch (err) {
      if (err instanceof ReviewBlocked) {
        // The AI service itself refused the content for safety reasons: treat as not allowed.
        outcome = { decision: "reject", reasonForSeller: SELLER_MESSAGES.explicit };
        record = { source: "gemini", model: config.GEMINI_MODEL, decision: "reject", blocked: err.message };
      } else {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`[ai-review] ${listingId} left for staff: ${message}`);
        outcome = { decision: "unsure", why: "automatic review unavailable" };
        record = { source: "gemini", decision: "unsure", error: message.slice(0, 300) };
      }
    }
    record.checkedAt = new Date().toISOString();

    if (outcome.decision === "unsure") {
      await prisma.listing.updateMany({ where: { id: listingId, status: "pending_review", updatedAt: version }, data: { aiReview: { ...record, why: outcome.why } as object, updatedAt: version } });
      // updatedAt is kept as it was, so a later edit by the seller is what triggers the next review.
      return "left_for_staff";
    }

    const approving = outcome.decision === "approve";
    const reason = approving ? "Approved automatically by AI review" : outcome.reasonForSeller;
    const settings = await getSettings();
    const systemId = await systemUserId();

    const applied = await prisma.$transaction(async (tx) => {
      // Only apply if the listing is unchanged since we looked at it (the seller may have edited it).
      const changed = await tx.listing.updateMany({
        where: { id: listingId, status: "pending_review", updatedAt: version },
        data: {
          status: approving ? "active" : "rejected",
          rejectReason: approving ? null : outcome.decision === "reject" ? outcome.reasonForSeller : null,
          expiresAt: approving ? new Date(Date.now() + settings.listingExpiryDays * 86_400_000) : undefined,
          aiReview: record as object,
        },
      });
      if (changed.count !== 1) return false;
      await recordModeration(tx, systemId, "listing", listingId, approving ? "approve" : "reject", reason);
      await recordAudit(tx, systemId, approving ? "listing.approve" : "listing.reject", "listing", listingId, {
        from: "pending_review",
        to: approving ? "active" : "rejected",
        by: "ai",
        reason,
      });
      return true;
    });
    if (!applied) return "skipped";
    return approving ? "approved" : "rejected";
  } finally {
    inFlight.delete(listingId);
  }
}

// Picks up listings that still need a first look: edits to live ads, ads submitted while the AI was
// down, and anything missed by a restart. Listings the AI already looked at stay for staff.
export async function sweepPendingReviews(): Promise<number> {
  if (!autoReviewEnabled()) return 0;
  const waiting = await prisma.listing.findMany({
    where: { status: "pending_review", updatedAt: { lt: new Date(Date.now() - 15_000) } },
    select: { id: true, updatedAt: true, aiReview: true },
    orderBy: { updatedAt: "asc" },
    take: 20,
  });
  let handled = 0;
  for (const row of waiting) {
    const checkedAt = (row.aiReview as { checkedAt?: string } | null)?.checkedAt;
    if (checkedAt && new Date(checkedAt) >= row.updatedAt) continue; // already reviewed this version
    await reviewListing(row.id);
    handled++;
  }
  return handled;
}
