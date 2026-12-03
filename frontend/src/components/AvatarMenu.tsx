import { useEffect, useRef, useState } from "react";

export interface AvatarMenuProps {
  initials: string;
  email?: string | null;
  name?: string | null;
  roleLabel?: string;
  onOpenProfile?: () => void;
  profileLabel?: string;
  onLogout: () => void;
  ariaLabel?: string;
}

export default function AvatarMenu({
  initials,
  email,
  name,
  roleLabel,
  onOpenProfile,
  profileLabel = "Profile",
  onLogout,
  ariaLabel = "Account menu",
}: AvatarMenuProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div
      ref={wrapRef}
      className={`avatar-menu-wrap ${open ? "avatar-menu-wrap--open" : ""}`}
    >
      <button
        type="button"
        className="avatar"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((v) => !v)}
      >
        {initials}
      </button>

      {open && (
        <div className="avatar-popover" role="menu" aria-label="User account">
          <div className="avatar-popover__head">
            <span className="avatar-popover__badge">{initials}</span>
            <div className="avatar-popover__identity">
              {(name || roleLabel) && (
                <div className="avatar-popover__name">
                  {name || roleLabel}
                  {name && roleLabel && (
                    <span className="avatar-popover__role">{roleLabel}</span>
                  )}
                </div>
              )}
              <div className="avatar-popover__email">
                {email || "Signed in"}
              </div>
            </div>
          </div>

          <div className="avatar-popover__divider" />

          {onOpenProfile && (
            <button
              type="button"
              role="menuitem"
              className="avatar-popover__item"
              onClick={() => {
                setOpen(false);
                onOpenProfile();
              }}
            >
              {profileLabel}
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            className="avatar-popover__item avatar-popover__item--danger"
            onClick={() => {
              setOpen(false);
              onLogout();
            }}
          >
            Logout
          </button>
        </div>
      )}
    </div>
  );
}
