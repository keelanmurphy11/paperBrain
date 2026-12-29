"use client";

import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { MouseEvent, ReactNode } from "react";
import { useUiStore } from "@/store/ui";
import { cn } from "@/lib/utils";

type SidebarNavItemProps = {
  href: string;
  label: string;
  /** Shown only in looks that use sidebar icons (themes.css). */
  icon?: LucideIcon;
  iconTone?: "review" | "inbox";
  count?: number;
  active?: boolean;
  /** Indent for nested folders (0 = root). */
  depth?: number;
  onNavigate?: (event: MouseEvent<HTMLAnchorElement>) => void;
  /** Lets notes be dropped onto this row, to move them to this folder. */
  dropFolderId?: string;
  trailing?: ReactNode;
  leading?: ReactNode;
  onContextMenu?: (event: MouseEvent) => void;
  className?: string;
};

/**
 * Quiet Apple Notes–style sidebar row: name + count, real route link.
 */
export function SidebarNavItem({
  href,
  label,
  icon: Icon,
  iconTone,
  count,
  active,
  depth = 0,
  onNavigate,
  dropFolderId,
  trailing,
  leading,
  onContextMenu,
  className,
}: SidebarNavItemProps) {
  const pathname = usePathname();

  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    // Keep in-app back stack aligned with Next.js Link navigations
    if (href !== pathname) {
      useUiStore.getState().pushInAppHistory();
    }
    onNavigate?.(event);
  }

  return (
    <div
      className={cn(
        "ui-nav-item group relative flex min-h-9 items-center rounded-md transition-colors duration-fast ease-out",
        active ? "bg-accent-subtle" : "hover:bg-hover",
        className
      )}
      data-active={active || undefined}
      data-drop-folder={dropFolderId}
      style={{ paddingLeft: 8 + depth * 12 }}
      onContextMenu={onContextMenu}
    >
      {leading}
      <Link
        href={href}
        draggable={false}
        onClick={handleClick}
        aria-current={active ? "page" : undefined}
        className={cn(
          "ui-nav-link flex min-w-0 flex-1 items-center gap-2 py-1.5 pr-1 text-left text-sm transition-colors duration-fast ease-out",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/30",
          active ? "font-medium text-accent" : "text-foreground",
          !leading && "pl-2"
        )}
      >
        {Icon ? (
          <span className="ui-nav-icon" data-tone={iconTone} aria-hidden>
            <Icon className="size-4" strokeWidth={1.75} />
          </span>
        ) : null}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {typeof count === "number" ? (
          <span className="ui-nav-count shrink-0 tabular-nums text-[11px] text-muted-subtle">
            {count}
          </span>
        ) : null}
      </Link>
      {trailing}
    </div>
  );
}
