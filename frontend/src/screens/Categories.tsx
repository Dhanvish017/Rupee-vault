import { useMemo, useState } from "react";
import StatusBar from "../components/StatusBar";
import AvatarMenu from "../components/AvatarMenu";
import BottomNav, { type NavId } from "../components/BottomNav";
import { ChevronLeftIcon, CloseIcon, SearchIcon } from "../components/Icons";
import { CATEGORIES, type Category } from "../data/categories";

interface CategoriesProps {
  onBack: () => void;
  onSelect?: (category: Category) => void;
  onOpenProfile: () => void;
  onNavigate: (id: NavId) => void;
  onScan?: () => void;
  initials?: string;
  userName?: string;
  userEmail?: string;
  onSignOut?: () => void;
  categories?: Category[];
}

/**
 * "Quick Actions - All services".
 * Every service tile shows its matching icon.
 */
const SHOW_ICONS_ON_ALL_TILES = true;

export default function Categories({
  onBack,
  onSelect,
  onOpenProfile,
  onNavigate,
  onScan,
  initials = "JD",
  userName,
  userEmail,
  onSignOut,
  categories = CATEGORIES,
}: CategoriesProps) {
  const [query, setQuery] = useState("");

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? categories.filter((c) => c.label.toLowerCase().includes(q)) : categories;
  }, [query, categories]);

  return (
    <div className="screen screen--categories">
      <header className="cat-header cat-header--wave">
        <StatusBar light />
        <div className="cat-header__inner">
          <button type="button" className="cat-back" onClick={onBack} aria-label="Go back">
            <ChevronLeftIcon size={20} />
          </button>
          <div className="cat-header__titles">
            <h1 className="cat-title">Quick Actions</h1>
            <p className="subs-head-sub">All services</p>
          </div>
          <div className="cat-header__right">
            <AvatarMenu
              initials={initials}
              name={userName}
              email={userEmail}
              onOpenProfile={onOpenProfile}
              profileLabel="Company profile"
              onLogout={() => onSignOut?.()}
              ariaLabel="Account menu"
            />
          </div>
        </div>

        <div className="cat-search-wrap">
          <div className="cat-search" role="search">
            <SearchIcon size={18} className="cat-search__icon" />
            <input
              type="search"
              inputMode="search"
              placeholder="search a service..."
              aria-label="Search a service"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button type="button" className="input__action" aria-label="Clear search" onClick={() => setQuery("")}>
                <CloseIcon size={16} />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="cat-body">
        {results.length > 0 ? (
          <div className="actions actions--all">
            {results.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`action ${c.quick || SHOW_ICONS_ON_ALL_TILES ? "" : "action--text"}`}
                onClick={() => onSelect?.(c)}
              >
                {(c.quick || SHOW_ICONS_ON_ALL_TILES) && c.icon}
                <span>{c.label}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="cat-empty">No services match “{query}”.</p>
        )}
      </main>

      <BottomNav active="home" onNavigate={onNavigate} onScan={onScan} />
    </div>
  );
}
