"use client";

import { cn } from "@/lib/utils";

export type JewelleryMotif =
  | "toe-ring"
  | "ring"
  | "bracelet"
  | "kada"
  | "pendant"
  | "chain"
  | "earring"
  | "anklet"
  | "general";

/**
 * Infers the best jewellery illustration motif from a box's name/label and category.
 */
export function inferJewelleryMotif(label?: string, category?: string): JewelleryMotif {
  const text = `${label ?? ""} ${category ?? ""}`.toLowerCase();

  if (/toe\s*ring|bichhiya|bichiya|metti/.test(text)) return "toe-ring";
  if (/kada|kangan|cuff/.test(text)) return "kada";
  if (/bracelet|bangle|chudi/.test(text)) return "bracelet";
  if (/lingad|pendant|locket|charm|mangalsutra|taweez/.test(text)) return "pendant";
  if (/chain|necklace|haar|choker|mala/.test(text)) return "chain";
  if (/earring|jhumka|stud|tops|bali|kan/.test(text)) return "earring";
  if (/anklet|payal|pajeb|jhanjhar/.test(text)) return "anklet";
  if (/ring|panig|anguthi|challa/.test(text)) return "ring";

  return "general";
}

function MotifSvg({ motif, className }: { motif: JewelleryMotif; className?: string }) {
  const common = {
    viewBox: "0 0 48 48",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.75,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    className: cn("h-9 w-9", className),
    "aria-hidden": true,
  };

  switch (motif) {
    case "toe-ring":
      return (
        <svg {...common}>
          {/* Left ring */}
          <circle cx="18" cy="27" r="9.5" />
          <circle cx="18" cy="27" r="6.5" />
          <polygon points="18,12 21,15 18,18 15,15" fill="currentColor" fillOpacity="0.16" />
          {/* Right overlapping ring */}
          <circle cx="30" cy="27" r="9.5" />
          <circle cx="30" cy="27" r="6.5" />
          <polygon points="30,12 33,15 30,18 27,15" fill="currentColor" fillOpacity="0.16" />
        </svg>
      );

    case "ring":
      return (
        <svg {...common}>
          <circle cx="24" cy="28" r="11" />
          <circle cx="24" cy="28" r="7.5" />
          <path d="M19.5 16.5L21.5 11.5H26.5L28.5 16.5L24 19L19.5 16.5Z" fill="currentColor" fillOpacity="0.16" />
          <path d="M21 14H27" />
        </svg>
      );

    case "bracelet":
      return (
        <svg {...common}>
          <ellipse cx="24" cy="22" rx="14" ry="8.5" />
          <path d="M10 22V27C10 31.7 16.3 35.5 24 35.5C31.7 35.5 38 31.7 38 27V22" />
          <circle cx="24" cy="30.5" r="2.2" fill="currentColor" fillOpacity="0.2" />
          <circle cx="16.5" cy="29" r="1.1" fill="currentColor" />
          <circle cx="31.5" cy="29" r="1.1" fill="currentColor" />
        </svg>
      );

    case "kada":
      return (
        <svg {...common}>
          <path d="M17.5 15.5C12.8 17 10 19.6 10 22.5C10 26.9 16.3 30.5 24 30.5C31.7 30.5 38 26.9 38 22.5C38 19.6 35.2 17 30.5 15.5" />
          <path d="M10 22.5V27.5C10 31.9 16.3 35.5 24 35.5C31.7 35.5 38 31.9 38 27.5V22.5" />
          <path d="M17.5 15.5V20.5C14.8 21.3 13 22.6 13 24" />
          <path d="M30.5 15.5V20.5C33.2 21.3 35 22.6 35 24" />
        </svg>
      );

    case "pendant":
      return (
        <svg {...common}>
          <circle cx="24" cy="11.5" r="3" />
          <path d="M24 14.5V17" />
          <circle cx="24" cy="28" r="11" fill="currentColor" fillOpacity="0.08" />
          <path d="M13.5 28H34.5" />
          <path d="M24 17V39" />
          <ellipse cx="24" cy="28" rx="5.5" ry="11" />
          <circle cx="24" cy="28" r="2" fill="currentColor" />
        </svg>
      );

    case "chain":
      return (
        <svg {...common}>
          <path d="M12 12C12 24 17.5 31 24 31C30.5 31 36 24 36 12" />
          <path d="M15.5 12C15.5 21.5 19.2 27 24 27C28.8 27 32.5 21.5 32.5 12" />
          <polygon points="24,31 27.5,35.5 24,40 20.5,35.5" fill="currentColor" fillOpacity="0.18" />
        </svg>
      );

    case "earring":
      return (
        <svg {...common}>
          {/* Left jhumka */}
          <circle cx="16.5" cy="14" r="2.5" />
          <path d="M16.5 16.5V19" />
          <path d="M11 27C11 22.5 13.5 19 16.5 19C19.5 19 22 22.5 22 27H11Z" fill="currentColor" fillOpacity="0.14" />
          <path d="M12.5 27V30M16.5 27V31M20.5 27V30" />
          {/* Right jhumka */}
          <circle cx="31.5" cy="14" r="2.5" />
          <path d="M31.5 16.5V19" />
          <path d="M26 27C26 22.5 28.5 19 31.5 19C34.5 19 37 22.5 37 27H26Z" fill="currentColor" fillOpacity="0.14" />
          <path d="M27.5 27V30M31.5 27V31M35.5 27V30" />
        </svg>
      );

    case "anklet":
      return (
        <svg {...common}>
          <ellipse cx="24" cy="23" rx="14" ry="7" />
          <circle cx="15" cy="31" r="1.7" fill="currentColor" fillOpacity="0.2" />
          <circle cx="24" cy="33" r="1.9" fill="currentColor" fillOpacity="0.2" />
          <circle cx="33" cy="31" r="1.7" fill="currentColor" fillOpacity="0.2" />
          <path d="M15 28.5V29.3M24 30V31.1M33 28.5V29.3" />
        </svg>
      );

    case "general":
    default:
      return (
        <svg {...common}>
          <polygon points="15,15 33,15 39,23 24,38 9,23" fill="currentColor" fillOpacity="0.1" />
          <path d="M9 23H39" />
          <path d="M15 15L19 23L24 38L29 23L33 15" />
        </svg>
      );
  }
}

export function BoxVisualIcon({
  metal,
  label,
  category,
  size = "lg",
}: {
  metal?: "gold" | "silver";
  label?: string;
  category?: string;
  size?: "sm" | "lg";
}) {
  const motif = inferJewelleryMotif(label, category);

  const surfaceClass =
    metal === "gold"
      ? "border-[#D4AE48]/70 bg-gradient-to-br from-[#FBF1D0] via-[#EFCE76] to-[#DCAC42] text-[#6B4E0E] dark:border-amber-500/40 dark:from-amber-900/60 dark:via-amber-800/45 dark:to-amber-950/75 dark:text-amber-200"
      : metal === "silver"
        ? "border-[#C4C9D0]/80 bg-gradient-to-br from-[#F3F4F6] via-[#DCDEE2] to-[#C8CCD2] text-[#78682B] dark:border-slate-600/60 dark:from-slate-700/80 dark:via-slate-800/80 dark:to-slate-900/80 dark:text-amber-300"
        : "border-stone-300/80 bg-gradient-to-br from-stone-100 via-stone-200 to-stone-300/80 text-stone-600 dark:border-stone-700 dark:from-stone-800 dark:to-stone-900 dark:text-stone-300";

  return (
    <div
      className={cn(
        "relative flex shrink-0 items-center justify-center border shadow-xs",
        size === "lg" ? "h-16 w-16 rounded-xl" : "h-10 w-10 rounded-lg",
        surfaceClass,
      )}
    >
      <div className="pointer-events-none absolute inset-0 rounded-[inherit] bg-gradient-to-tr from-transparent via-white/25 to-white/40 dark:via-white/5 dark:to-white/10" />
      <MotifSvg motif={motif} className={size === "sm" ? "h-6 w-6" : "h-10 w-10"} />
    </div>
  );
}
