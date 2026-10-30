import { useEffect } from "react";

/** Flash notices/errors clear themselves after this many milliseconds. */
export const NOTICE_MS = 3000;

export function useAutoDismiss(value: string, setValue: (next: string) => void, ms = NOTICE_MS) {
  useEffect(() => {
    if (!value) return;
    const timer = window.setTimeout(() => setValue(""), ms);
    return () => window.clearTimeout(timer);
  }, [value, setValue, ms]);
}
