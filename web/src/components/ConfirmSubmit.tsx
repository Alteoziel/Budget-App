"use client";

import { PendingSubmitButton } from "@/components/PendingSubmitButton";

/** A submit button that asks first. */
export function ConfirmSubmit({
  message,
  ...button
}: { message: string } & React.ComponentProps<typeof PendingSubmitButton>) {
  return (
    <PendingSubmitButton
      {...button}
      onClick={(event) => {
        if (!confirm(message)) event.preventDefault();
      }}
    />
  );
}
