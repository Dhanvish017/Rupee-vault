import type { ReactNode, SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

const Base = ({ size = 20, children, ...rest }: IconProps & { children: ReactNode }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    {...rest}
  >
    {children}
  </svg>
);

export const MailIcon = (p: IconProps) => (
  <Base {...p}>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="m3 7 9 6 9-6" />
  </Base>
);

export const LockIcon = (p: IconProps) => (
  <Base {...p}>
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </Base>
);

export const EyeIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
    <circle cx="12" cy="12" r="3" />
  </Base>
);

export const EyeOffIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M3 3l18 18" />
    <path d="M10.6 6.1A9.8 9.8 0 0 1 12 6c6.4 0 10 6 10 6a17 17 0 0 1-3.2 3.9" />
    <path d="M6.6 6.6A16.6 16.6 0 0 0 2 12s3.6 7 10 7a9.6 9.6 0 0 0 4.4-1.1" />
    <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
  </Base>
);

export const RefreshIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M20 11a8 8 0 0 0-14.9-3M4 5v3.5h3.5" />
    <path d="M4 13a8 8 0 0 0 14.9 3M20 19v-3.5h-3.5" />
  </Base>
);

export const BriefcaseIcon = (p: IconProps) => (
  <Base {...p}>
    <rect x="3" y="7" width="18" height="13" rx="2" />
    <path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 13h18" />
  </Base>
);

export const SearchIcon = (p: IconProps) => (
  <Base {...p}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m16 16 4.500 4.500" />
  </Base>
);

export const CloseIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M6 6l12 12M18 6 6 18" />
  </Base>
);

export const ArrowRightIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M4 12h16M14 6l6 6-6 6" />
  </Base>
);

export const ChevronLeftIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="m15 5-7 7 7 7" />
  </Base>
);

export const ChevronDownIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="m6 9 6 6 6-6" />
  </Base>
);

export const BellIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16Z" />
    <path d="M10 21h4" />
  </Base>
);

export const CheckIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </Base>
);

export const ArrowUpIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M12 19V5M6 11l6-6 6 6" />
  </Base>
);

export const WifiIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M2 9a15 15 0 0 1 20 0M5 12.5a10.5 10.5 0 0 1 14 0M8.5 16a5.5 5.5 0 0 1 7 0" />
    <circle cx="12" cy="19.2" r="0.8" fill="currentColor" />
  </Base>
);

/* Filled, two-tone icons used on the home screen */

export const BoltCircleIcon = ({ size = 28 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
    <circle cx="14" cy="14" r="13" fill="#5B6CF0" />
    <path d="M15.5 6 9 15h4.5L12.5 22 19 13h-4.5l1-7Z" fill="#fff" />
  </svg>
);

export const HamburgerMenuIcon = (p: IconProps) => (
  <svg
    width={p.size ?? 24}
    height={p.size ?? 24}
    viewBox="0 0 24 24"
    fill="none"
    stroke={p.color ?? "currentColor"}
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={p.className}
    aria-hidden="true"
  >
    <line x1="3" y1="6" x2="21" y2="6" />
    <line x1="3" y1="12" x2="21" y2="12" />
    <line x1="3" y1="18" x2="21" y2="18" />
  </svg>
);

export const BarsIcon = ({ size = 26 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
    <rect x="4" y="15" width="4.8" height="9" rx="1.2" fill="#5BC0F0" />
    <rect x="11.6" y="9" width="4.8" height="15" rx="1.2" fill="#5B6CF0" />
    <rect x="19.2" y="3.5" width="4.8" height="20.5" rx="1.2" fill="#5B2A86" />
  </svg>
);

export const BookIcon = ({ size = 26 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
    <path d="M14 7C11.5 5 8 4.8 4 5.5v16c4-.7 7.5-.5 10 1.5V7Z" fill="#5B6CF0" />
    <path d="M14 7c2.5-2 6-2.2 10-1.5v16c-4-.7-7.5-.5-10 1.5V7Z" fill="#8F9CF7" />
  </svg>
);

export const WalletIcon = ({ size = 26 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
    <rect x="3" y="7" width="22" height="16" rx="3" fill="#4A3F8F" />
    <rect x="3" y="5" width="17" height="6" rx="2" fill="#8F9CF7" />
    <circle cx="20" cy="16" r="1.8" fill="#fff" />
  </svg>
);

export const PlugIcon = ({ size = 26 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
    <rect x="8.5" y="3" width="2.8" height="7" rx="1.2" fill="#4A3F8F" />
    <rect x="16.7" y="3" width="2.8" height="7" rx="1.2" fill="#4A3F8F" />
    <path d="M6 10h16v4a8 8 0 0 1-16 0v-4Z" fill="#5B6CF0" />
    <rect x="12.6" y="21" width="2.8" height="5" rx="1.2" fill="#4A3F8F" />
  </svg>
);

export const PieIcon = ({ size = 26 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
    <path d="M13 4a10 10 0 1 0 10 10H13V4Z" fill="#7B6EE0" />
    <path d="M16 3.2A10 10 0 0 1 24.8 12H16V3.2Z" fill="#5BC0F0" />
  </svg>
);

/* Expense category icons (same two-tone style as above) */

export const SoftwareIcon = ({ size = 26 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
    <rect x="3" y="4" width="22" height="16" rx="3" fill="#5B6CF0" />
    <rect x="3" y="4" width="22" height="5" rx="2.5" fill="#4A3F8F" />
    <path d="m11 12.5-3 2.5 3 2.5M17 12.5l3 2.5-3 2.5" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <rect x="11" y="21" width="6" height="2.5" rx="1" fill="#8F9CF7" />
  </svg>
);

export const BuildingIcon = ({ size = 26 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
    <rect x="5" y="4" width="12" height="20" rx="2" fill="#4A3F8F" />
    <rect x="15" y="10" width="8" height="14" rx="2" fill="#8F9CF7" />
    <rect x="8" y="8" width="2.5" height="2.5" rx="0.5" fill="#fff" />
    <rect x="12" y="8" width="2.5" height="2.5" rx="0.5" fill="#fff" />
    <rect x="8" y="13" width="2.5" height="2.5" rx="0.5" fill="#fff" />
    <rect x="12" y="13" width="2.5" height="2.5" rx="0.5" fill="#fff" />
    <rect x="10" y="18" width="3" height="6" rx="0.8" fill="#5B6CF0" />
  </svg>
);

export const WifiFilledIcon = ({ size = 26 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
    <path d="M3 11a15 15 0 0 1 22 0" fill="none" stroke="#8F9CF7" strokeWidth="3" strokeLinecap="round" />
    <path d="M7 15a9.5 9.5 0 0 1 14 0" fill="none" stroke="#5B6CF0" strokeWidth="3" strokeLinecap="round" />
    <path d="M10.8 19a4.2 4.2 0 0 1 6.4 0" fill="none" stroke="#4A3F8F" strokeWidth="3" strokeLinecap="round" />
    <circle cx="14" cy="23" r="2" fill="#4A3F8F" />
  </svg>
);

export const WaterIcon = ({ size = 26 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
    <path d="M14 3C10 9 6 12.5 6 17a8 8 0 0 0 16 0c0-4.500-4-8-8-14Z" fill="#5B6CF0" />
    <path d="M14 3c4 6 8 9.500 8 14a8 8 0 0 1-8 8V3Z" fill="#8F9CF7" />
    <path d="M10 17.500a4 4 0 0 0 3 3.500" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

export const BroomIcon = ({ size = 26 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
    <rect x="13" y="2" width="3" height="11" rx="1.5" transform="rotate(25 14.500 7.500)" fill="#4A3F8F" />
    <path d="M7 14h11l3.500 10H4L7 14Z" fill="#5B6CF0" />
    <path d="M11 17v6M14.500 17v6M18 17v6" stroke="#8F9CF7" strokeWidth="1.600" strokeLinecap="round" />
  </svg>
);

export const CateringIcon = ({ size = 26 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
    <path d="M8 3v8a3 3 0 0 0 3 3v10" fill="none" stroke="#4A3F8F" strokeWidth="2.400" strokeLinecap="round" />
    <path d="M5 3v6a3 3 0 0 0 3 3M11 3v6" fill="none" stroke="#4A3F8F" strokeWidth="2" strokeLinecap="round" />
    <path d="M20 3c-2.500 1.500-3.500 5-3.500 8 0 1.500 1 2.500 3.500 2.500V24" fill="#8F9CF7" stroke="#5B6CF0" strokeWidth="2.400" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const WrenchIcon = ({ size = 26 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
    <path d="M20.500 3.500a6 6 0 0 0-5.700 7.800L4.500 21.600a2.600 2.600 0 0 0 3.700 3.700l10.300-10.300a6 6 0 0 0 7.800-5.700l-3.700 3.700-3.300-.7-.7-3.300 3.700-3.700a6 6 0 0 0-1.800-1.800Z" fill="#5B6CF0" />
    <circle cx="6.800" cy="23" r="1.300" fill="#fff" />
  </svg>
);

export const ShieldSmallIcon = ({ size = 26 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
    <path d="M14 3 5 6.500v7c0 5.500 3.800 9.800 9 11.500 5.200-1.700 9-6 9-11.500v-7L14 3Z" fill="#5B6CF0" />
    <path d="M14 3 5 6.500v7c0 5.500 3.800 9.800 9 11.500V3Z" fill="#4A3F8F" />
    <path d="m9.800 14 3 3 5.400-6" fill="none" stroke="#fff" strokeWidth="2.200" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const CloudIcon = ({ size = 26 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
    <path d="M7.500 22a5.500 5.500 0 0 1-.8-10.900A7.500 7.500 0 0 1 21 9.500a6.200 6.200 0 0 1 .5 12.500H7.500Z" fill="#8F9CF7" />
    <path d="M7.500 22a5.500 5.500 0 0 1-.8-10.900A7.500 7.500 0 0 1 14 5v17H7.500Z" fill="#5B6CF0" />
  </svg>
);

/* Bottom navigation icons */

export const HomeNavIcon = ({ size = 24 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 3 3 10.5V20a1 1 0 0 0 1 1h5v-6h6v6h5a1 1 0 0 0 1-1v-9.5L12 3Z" fill="currentColor" />
  </svg>
);

export const LedgerNavIcon = (p: IconProps) => (
  <Base size={24} {...p}>
    <path d="M6 3h8l4 4v14H6V3Z" />
    <path d="M14 3v4h4M9 12h6M9 16h6" />
  </Base>
);

export const ReportsNavIcon = (p: IconProps) => (
  <Base size={24} {...p}>
    <rect x="4" y="4" width="16" height="16" rx="2" />
    <path d="M9 16v-4M12 16V8M15 16v-6" />
  </Base>
);

export const ProfileNavIcon = (p: IconProps) => (
  <Base size={24} {...p}>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21a8 8 0 0 1 16 0" />
  </Base>
);

export const ScanIcon = (p: IconProps) => (
  <Base size={26} strokeWidth={2} {...p}>
    <path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" />
    <rect x="8" y="8" width="3" height="3" />
    <rect x="13" y="8" width="3" height="3" />
    <rect x="8" y="13" width="3" height="3" />
    <path d="M13 13h3v3" />
  </Base>
);

/* Illustrations */

export const ShieldLogo = ({ size }: { size?: number } = {}) => (
  <svg width={size || 150} height={size ? (size * 100) / 150 : 100} viewBox="0 0 150 100" aria-hidden="true">
    <defs>
      <linearGradient id="shield-logo-main" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#5B2A86" />
        <stop offset="0.52" stopColor="#7468E0" />
        <stop offset="1" stopColor="#5BC0F0" />
      </linearGradient>
      <linearGradient id="shield-logo-highlight" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#7468E0" />
        <stop offset="1" stopColor="#5BC0F0" />
      </linearGradient>
      <linearGradient id="shield-logo-check" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#5B2A86" />
        <stop offset="1" stopColor="#7468E0" />
      </linearGradient>
    </defs>
    <ellipse cx="72" cy="52" rx="62" ry="40" fill="none" stroke="#7468E0" strokeWidth="2.5" strokeDasharray="6 6" />
    <path d="M112 62h28a10 10 0 0 0 0-20 14 14 0 0 0-26-3 11 11 0 0 0-2 23Z" fill="#9FBCE8" opacity="0.8" />
    <path d="M72 8 42 20v26c0 20 13 36 30 44 17-8 30-24 30-44V20L72 8Z" fill="url(#shield-logo-main)" />
    <path d="M72 8 42 20v26c0 20 13 36 30 44V8Z" fill="url(#shield-logo-highlight)" />
    <circle cx="72" cy="46" r="17" fill="url(#shield-logo-check)" />
    <path d="m63 46 7 7 12-14" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const EmailIllustration = () => (
  <svg width="260" height="170" viewBox="0 0 260 170" aria-hidden="true">
    <defs>
      <linearGradient id="env" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#5BC0F0" />
        <stop offset="0.55" stopColor="#7B7BE8" />
        <stop offset="1" stopColor="#5B2A86" />
      </linearGradient>
      <linearGradient id="badge" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#5B6CF0" />
        <stop offset="1" stopColor="#6A3FA8" />
      </linearGradient>
    </defs>
    <ellipse cx="130" cy="152" rx="112" ry="7" fill="#C4D6EE" opacity="0.85" />
    {/* cloud: soft outline layer, then fill layer */}
    <g fill="#C9DBF3">
      <circle cx="62" cy="104" r="40" />
      <circle cx="104" cy="68" r="47" />
      <circle cx="162" cy="62" r="42" />
      <circle cx="204" cy="100" r="40" />
      <rect x="62" y="96" width="142" height="52" rx="26" />
    </g>
    <g fill="#DBE9FC">
      <circle cx="62" cy="104" r="37" />
      <circle cx="104" cy="68" r="44" />
      <circle cx="162" cy="62" r="39" />
      <circle cx="204" cy="100" r="37" />
      <rect x="62" y="99" width="142" height="46" rx="23" />
    </g>
    {/* envelope */}
    <path d="M78 84 130 52l52 32Z" fill="#5BC0F0" />
    <path d="M90 66h80v36l-40 22-40-22Z" fill="#fff" />
    <rect x="100" y="76" width="46" height="5" rx="2.5" fill="#CFE0FB" />
    <rect x="100" y="86" width="32" height="5" rx="2.5" fill="#CFE0FB" />
    <path d="M78 92l52 32 52-32v44a8 8 0 0 1-8 8H86a8 8 0 0 1-8-8V92Z" fill="url(#env)" />
    <path d="m80 140 36-24M180 140l-36-24" stroke="#fff" strokeOpacity="0.35" strokeWidth="1.4" />
    {/* check badge */}
    <circle cx="172" cy="70" r="21" fill="url(#badge)" stroke="#5BC0F0" strokeWidth="3.5" />
    <path d="m162 70 7 7 12-14" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const EditIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z" />
    <path d="m13.5 6.5 4 4" />
  </Base>
);

export const CopyIcon = (p: IconProps) => (
  <Base {...p}>
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M5 15V6a2 2 0 0 1 2-2h9" />
  </Base>
);

export const DownloadIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M12 4v11M7 11l5 5 5-5M5 20h14" />
  </Base>
);

export const QrIcon = (p: IconProps) => (
  <Base {...p}>
    <rect x="3" y="3" width="7" height="7" rx="1" />
    <rect x="14" y="3" width="7" height="7" rx="1" />
    <rect x="3" y="14" width="7" height="7" rx="1" />
    <path d="M14 14h3v3h-3zM20 14v.01M14 20h3M20 17v4" />
  </Base>
);

export const RepeatIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M17 3l3 3-3 3M4 11V9a3 3 0 0 1 3-3h13" />
    <path d="M7 21l-3-3 3-3M20 13v2a3 3 0 0 1-3 3H4" />
  </Base>
);

export const CardIcon = (p: IconProps) => (
  <Base {...p}>
    <rect x="3" y="5" width="18" height="14" rx="2.5" />
    <path d="M3 10h18M7 15h4" />
  </Base>
);

export const BankIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M3 9.5 12 4l9 5.5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18" />
  </Base>
);

export const ChevronRightIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="m9 5 7 7-7 7" />
  </Base>
);

export const UpiIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M7 4 4 20M13 4l-3 16M8 12h10l-2 5M16 7h4" />
  </Base>
);

export const GearIcon = (p: IconProps) => (
  <Base {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h0a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5h0a1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v0a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
  </Base>
);

export const HelpIcon = (p: IconProps) => (
  <Base {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 1-1 1.7" />
    <path d="M12 17h.01" />
  </Base>
);

export const PhoneIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z" />
  </Base>
);

export const KeyIcon = (p: IconProps) => (
  <Base {...p}>
    <circle cx="8" cy="15" r="4" />
    <path d="m11 12 9-9" />
    <path d="m16 7 3 3" />
  </Base>
);

export const CheckCircleIcon = (p: IconProps) => (
  <Base {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="m8.5 12.5 2.5 2.5 4.5-5" />
  </Base>
);

export const CameraIcon = (p: IconProps) => <ScanIcon {...p} />;
export const HistoryNavIcon = (p: IconProps) => <LedgerNavIcon {...p} />;
export const ChartIcon = (p: IconProps) => <PieIcon size={p.size || 24} />;
export const LogoutIcon = (p: IconProps) => (
  <svg width={p.size || 20} height={p.size || 20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <polyline points="16 17 21 12 16 7" />
    <line x1="21" y1="12" x2="9" y2="12" />
  </svg>
);
export const AlertCircleIcon = (p: IconProps) => (
  <svg width={p.size || 20} height={p.size || 20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10" />
    <line x1="12" y1="8" x2="12" y2="12" />
    <line x1="12" y1="16" x2="12.01" y2="16" />
  </svg>
);
export const ClockIcon = (p: IconProps) => (
  <svg width={p.size || 20} height={p.size || 20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10" />
    <polyline points="12 6 12 12 16 14" />
  </svg>
);
