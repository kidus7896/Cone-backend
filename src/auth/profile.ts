import type { User } from "@prisma/client";

// A profile is complete when the person has given a name and chosen their area.
// Customers must complete it before posting ads; staff accounts are not affected.
export function isProfileComplete(user: Pick<User, "name" | "areaId">): boolean {
  return !!user.name && user.name.trim().length >= 2 && !!user.areaId;
}
