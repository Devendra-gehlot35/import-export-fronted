"use client";

import React, {
  useState,
  useRef,
  useEffect,
  useCallback,
  ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { MoreHorizontal } from "lucide-react";

export interface TableActionMenuProps {
  isOpen?: boolean;
  onToggle?: () => void;
  onClose?: () => void;
  ariaLabel?: string;
  triggerClassName?: string;
  triggerIcon?: ReactNode;
  menuWidth?: string;
  children: ReactNode | ((close: () => void) => ReactNode);
}

interface MenuCoords {
  top?: number;
  bottom?: number;
  right: number;
  openUpward: boolean;
}

export function TableActionMenu({
  isOpen: controlledIsOpen,
  onToggle,
  onClose,
  ariaLabel = "Actions",
  triggerClassName,
  triggerIcon,
  menuWidth = "w-44",
  children,
}: TableActionMenuProps) {
  const [internalIsOpen, setInternalIsOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [coords, setCoords] = useState<MenuCoords | null>(null);

  const isControlled = typeof controlledIsOpen === "boolean";
  const open = isControlled ? controlledIsOpen : internalIsOpen;

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const closeMenu = useCallback(() => {
    if (isControlled) {
      onClose?.();
    } else {
      setInternalIsOpen(false);
    }
  }, [isControlled, onClose]);

  const updatePosition = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();

    // Check available space below vs above
    const spaceBelow = window.innerHeight - rect.bottom;
    const estimatedHeight = 220;
    const openUpward = spaceBelow < estimatedHeight && rect.top > estimatedHeight;

    const right = Math.max(8, window.innerWidth - rect.right);

    if (openUpward) {
      setCoords({
        bottom: window.innerHeight - rect.top + 6,
        right,
        openUpward: true,
      });
    } else {
      setCoords({
        top: rect.bottom + 6,
        right,
        openUpward: false,
      });
    }
  }, []);

  const handleTriggerClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isControlled) {
      onToggle?.();
    } else {
      setInternalIsOpen((prev) => !prev);
    }
  };

  // Whenever menu opens, calculate fresh coordinates
  useEffect(() => {
    if (open) {
      updatePosition();
    }
  }, [open, updatePosition]);

  // Click outside, escape key, and scroll handling
  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (
        menuRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return;
      }
      closeMenu();
    };

    const handleScroll = () => {
      updatePosition();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closeMenu();
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    window.addEventListener("scroll", handleScroll, true);
    window.addEventListener("resize", updatePosition);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      window.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener("resize", updatePosition);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, closeMenu, updatePosition]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={handleTriggerClick}
        className={
          triggerClassName ||
          "inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] text-[var(--muted)] transition hover:border-[var(--foreground)] hover:bg-white hover:text-[var(--foreground)]"
        }
      >
        {triggerIcon || <MoreHorizontal size={16} />}
      </button>

      {mounted &&
        open &&
        coords &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: "fixed",
              right: `${coords.right}px`,
              ...(coords.bottom !== undefined
                ? { bottom: `${coords.bottom}px` }
                : { top: `${coords.top}px` }),
              zIndex: 9999,
            }}
            className={`${menuWidth} text-xs font-normal text-[var(--foreground)] rounded-xl border border-[var(--border)] bg-white p-1 text-left shadow-xl ring-1 ring-black/5 animate-in fade-in zoom-in-95`}
            onClick={(e) => {
              // Automatically close when an action (link or button) inside the menu is clicked
              const target = (e.target as HTMLElement).closest("a, button");
              if (target) {
                closeMenu();
              }
            }}
          >
            {typeof children === "function" ? children(closeMenu) : children}
          </div>,
          document.body,
        )}
    </>
  );
}

