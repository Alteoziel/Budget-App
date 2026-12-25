import { redirect } from "next/navigation";

/** Import lives with the budget settings. */
export default function ImportPage() {
  redirect("/settings/budget");
}
