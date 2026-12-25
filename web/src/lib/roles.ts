import type { BudgetRole } from "@/lib/types";

export const ROLE_LABELS: Record<BudgetRole, string> = {
  viewer: "Can look",
  editor: "Can edit",
  admin: "Can edit and manage",
  owner: "Owner",
};
