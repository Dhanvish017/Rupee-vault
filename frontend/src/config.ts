/** Contact details shown on the Support and Contact pages. Set them in .env (see .env.example). */
const env = import.meta.env as Record<string, string | undefined>;
export const SUPPORT_EMAIL = env.VITE_SUPPORT_EMAIL?.trim() ?? "";
export const SUPPORT_PHONE = env.VITE_SUPPORT_PHONE?.trim() ?? "";
export const SUPPORT_HOURS = env.VITE_SUPPORT_HOURS?.trim() ?? "";
