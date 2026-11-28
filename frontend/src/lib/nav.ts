/** Lets deep screens (e.g. the payment screen) jump to a top-level page without prop-drilling. */
export type TopPage = "settings" | "support" | "contact" | "history" | "approval" | "audit";
export const goTo = (page: TopPage) => window.dispatchEvent(new CustomEvent("eruppee:nav", { detail: page }));
