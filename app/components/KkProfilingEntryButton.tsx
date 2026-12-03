"use client";

import type { ReactNode } from "react";
import { useKkProfilingEntry } from "@/app/components/useKkProfilingEntry";

type Props = {
  children: ReactNode;
  className: string;
};

export default function KkProfilingEntryButton({ children, className }: Props) {
  const { handleEntry, statusModal, errorMessage } = useKkProfilingEntry();

  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => void handleEntry()}
      >
        {children}
      </button>
      {statusModal}
      {errorMessage ? (
        <p role="alert" className="mt-2 text-sm text-rose-700">
          {errorMessage}
        </p>
      ) : null}
    </>
  );
}
