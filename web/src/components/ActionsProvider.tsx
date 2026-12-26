"use client";

import Link from "next/link";
import { createContext, useContext } from "react";
import * as server from "@/lib/actions";

const serverActions = {
  approveTransactionMatchAction: server.approveTransactionMatchAction,
  autoAssignAction: server.autoAssignAction,
  batchDeleteTransactionsAction: server.batchDeleteTransactionsAction,
  batchSetTransactionIgnoredAction: server.batchSetTransactionIgnoredAction,
  changeAssignedAction: server.changeAssignedAction,
  clearCategoryGoalAction: server.clearCategoryGoalAction,
  coverOverspendingAction: server.coverOverspendingAction,
  createAccountAction: server.createAccountAction,
  createBudgetAction: server.createBudgetAction,
  createCategoryAction: server.createCategoryAction,
  createTransactionAction: server.createTransactionAction,
  deleteAccountAction: server.deleteAccountAction,
  deleteBudgetAction: server.deleteBudgetAction,
  deleteCategoryAction: server.deleteCategoryAction,
  deleteCategoryGroupAction: server.deleteCategoryGroupAction,
  deleteTransactionAction: server.deleteTransactionAction,
  denyTransactionMatchAction: server.denyTransactionMatchAction,
  disconnectPlaidItemAction: server.disconnectPlaidItemAction,
  generateRoleInviteAction: server.generateRoleInviteAction,
  importYnabCsvAction: server.importYnabCsvAction,
  leaveBudgetAction: server.leaveBudgetAction,
  removeMemberAction: server.removeMemberAction,
  renameBudgetAction: server.renameBudgetAction,
  renameCategoryAction: server.renameCategoryAction,
  renameCategoryGroupAction: server.renameCategoryGroupAction,
  reorderCategoryAction: server.reorderCategoryAction,
  reorderCategoryGroupAction: server.reorderCategoryGroupAction,
  requestPasswordResetAction: server.requestPasswordResetAction,
  revokeInviteAction: server.revokeInviteAction,
  saveAssignRuleAction: server.saveAssignRuleAction,
  setAccountBalanceAction: server.setAccountBalanceAction,
  setAccountIncludeInTotalAction: server.setAccountIncludeInTotalAction,
  setCategoryGoalAction: server.setCategoryGoalAction,
  setCategoryProtectedAction: server.setCategoryProtectedAction,
  setTransactionIgnoredAction: server.setTransactionIgnoredAction,
  submitFeedbackAction: server.submitFeedbackAction,
  switchBudgetAction: server.switchBudgetAction,
  syncPlaidNowAction: server.syncPlaidNowAction,
  undoBudgetChangeAction: server.undoBudgetChangeAction,
  updateDisplayNameAction: server.updateDisplayNameAction,
  updateMemberRoleAction: server.updateMemberRoleAction,
  updateTransactionAction: server.updateTransactionAction,
};

export type AppActions = typeof serverActions;

type AppContext = {
  actions: AppActions;
  /** Where the app's pages live: "" normally, "/demo" in the demo. */
  base: string;
  isDemo: boolean;
};

const Context = createContext<AppContext>({ actions: serverActions, base: "", isDemo: false });

/** The demo swaps every action for one that only changes this browser tab. */
export function DemoActionsProvider({
  actions,
  children,
}: {
  actions: AppActions;
  children: React.ReactNode;
}) {
  return <Context.Provider value={{ actions, base: "/demo", isDemo: true }}>{children}</Context.Provider>;
}

/** Screens must save through this, never by importing an action directly. */
export const useActions = () => useContext(Context).actions;
export const useAppBase = () => useContext(Context).base;
export const useIsDemo = () => useContext(Context).isDemo;

/** A link to one of the app's own pages, in the real app or the demo. */
export function AppLink({ href, ...props }: { href: string } & Omit<React.ComponentProps<typeof Link>, "href">) {
  return <Link {...props} href={`${useAppBase()}${href}`} />;
}
