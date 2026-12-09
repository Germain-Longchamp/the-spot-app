"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ReactNode, useEffect, useState } from "react";
import { ADMIN_NAV } from "@/components/admin/nav";
import { CalendarIcon, CloseIcon, MenuIcon } from "@/components/ui/icons";
import { Logo } from "@/components/ui/logo";

const ICONS: Record<string, ReactNode> = {
  "/evenements": <CalendarIcon size={18} />,
};

/**
 * The admin's frame (SCRUM-74): the side menu with the logo, the account at
 * the top. Below 1024 px the menu folds behind a button.
 */
export function AdminShell({
  base,
  email,
  onSignOut,
  children,
}: {
  base: string;
  email: string;
  onSignOut: () => void;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);

  // A page opened from the menu closes it.
  useEffect(() => setMenuOpen(false), [pathname]);

  const nav = (
    <nav aria-label="Menu de l'admin">
      <ul className="flex flex-col gap-1">
        {ADMIN_NAV.map((entry) => {
          const href = `${base}${entry.path}`;
          const current = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <li key={entry.path}>
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                className={`flex min-h-10 items-center gap-2.5 rounded-lg px-3 text-sm font-semibold transition-colors ${
                  current ? "bg-accent-soft text-accent" : "text-foreground hover:bg-background"
                }`}
              >
                {ICONS[entry.path]}
                {entry.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );

  return (
    <div className="min-h-[100dvh] bg-background lg:grid lg:grid-cols-[15rem_1fr]">
      <aside className="hidden border-r border-border bg-surface lg:flex lg:flex-col lg:gap-6 lg:px-4 lg:py-5">
        <Logo variant="short" width={150} />
        {nav}
      </aside>

      {menuOpen && (
        <div className="fixed inset-0 z-30 lg:hidden">
          <button
            type="button"
            aria-hidden="true"
            tabIndex={-1}
            className="absolute inset-0 bg-foreground/30"
            onClick={() => setMenuOpen(false)}
          />
          <div className="absolute inset-y-0 left-0 flex w-64 flex-col gap-6 bg-surface px-4 py-5 shadow-lift">
            <div className="flex items-center justify-between">
              <Logo variant="short" width={140} />
              <button
                type="button"
                aria-label="Fermer le menu"
                onClick={() => setMenuOpen(false)}
                className="flex size-10 items-center justify-center rounded-lg hover:bg-background"
              >
                <CloseIcon size={20} />
              </button>
            </div>
            {nav}
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-20 flex min-h-14 items-center justify-between gap-3 border-b border-border bg-surface/95 px-4 backdrop-blur sm:px-6">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Ouvrir le menu"
            aria-expanded={menuOpen}
            className="-ml-2 flex size-10 items-center justify-center rounded-lg hover:bg-background lg:hidden"
          >
            <MenuIcon size={22} />
          </button>
          <span className="hidden text-sm font-semibold text-muted lg:inline">Espace admin</span>
          <div className="flex min-w-0 items-center gap-3 text-sm">
            <span data-testid="admin-email" className="truncate text-muted">
              {email}
            </span>
            <button type="button" onClick={onSignOut} className="min-h-10 shrink-0 font-semibold underline underline-offset-4">
              Se déconnecter
            </button>
          </div>
        </header>
        <main className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6">{children}</main>
      </div>
    </div>
  );
}
