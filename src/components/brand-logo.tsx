import React from "react";
import Image from "next/image";

interface BrandLogoProps {
  customLogoUrl?: string | null;
  collapsed?: boolean;
  className?: string;
  size?: "sm" | "md" | "lg";
}

export function BrandLogo({
  customLogoUrl,
  collapsed = false,
  className = "",
  size = "md",
}: BrandLogoProps) {
  if (customLogoUrl) {
    return (
      <div className={`flex items-center gap-3 ${className}`}>
        <div
          className={`relative shrink-0 overflow-hidden rounded-xl bg-white p-1.5 shadow-sm border border-black/5 dark:border-white/10 ${
            size === "sm" ? "h-8 w-8" : size === "lg" ? "h-14 w-14" : "h-10 w-10"
          }`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={customLogoUrl}
            alt="Jewellery Shop Logo"
            className="h-full w-full object-contain"
          />
        </div>
        {!collapsed && (
          <div className="min-w-0">
            <p className="text-sm font-bold tracking-tight text-sidebar-foreground truncate">
              KLB JewelPro
            </p>
            <p className="text-[11px] font-medium text-amber-500/90 tracking-wider uppercase truncate">
              KalaburagiTech
            </p>
          </div>
        )}
      </div>
    );
  }

  const iconSizes = {
    sm: "w-8 h-8",
    md: "w-10 h-10",
    lg: "w-12 h-12",
  };

  return (
    <div className={`flex items-center gap-3 ${className}`}>
      {/* Premium Jewel Icon with Gold Gradient */}
      <div
        className={`relative shrink-0 flex items-center justify-center rounded-xl bg-gradient-to-br from-[#1F1F1F] via-[#2A2A2A] to-[#141414] border border-[#D4AF37]/35 shadow-md shadow-black/30 group-hover:border-[#D4AF37]/60 transition-colors ${iconSizes[size]}`}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-5/6 h-5/6 p-1 text-[#D4AF37]"
        >
          <defs>
            <linearGradient id="gold-grad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#F5E0A3" />
              <stop offset="45%" stopColor="#D4AF37" />
              <stop offset="100%" stopColor="#AA820A" />
            </linearGradient>
            <linearGradient id="gold-grad-light" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#D4AF37" stopOpacity="0.2" />
              <stop offset="100%" stopColor="#F5E0A3" stopOpacity="0.8" />
            </linearGradient>
          </defs>
          {/* Crown & Diamond Facets */}
          <path
            d="M4.5 9L9 3.5L15 3.5L19.5 9L12 20.5L4.5 9Z"
            stroke="url(#gold-grad)"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M4.5 9H19.5"
            stroke="url(#gold-grad)"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
          <path
            d="M9 3.5L7.5 9L12 20.5L16.5 9L15 3.5"
            stroke="url(#gold-grad)"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <path
            d="M9 3.5L12 9L15 3.5"
            stroke="url(#gold-grad)"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          {/* Central brilliance sparkle */}
          <circle cx="12" cy="11.5" r="1.2" fill="url(#gold-grad)" />
        </svg>
      </div>

      {!collapsed && (
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[15px] font-extrabold tracking-tight text-white leading-none">
              KLB
            </span>
            <span className="text-[15px] font-bold tracking-tight bg-gradient-to-r from-[#F5E0A3] via-[#D4AF37] to-[#C99E25] bg-clip-text text-transparent leading-none">
              JewelPro
            </span>
          </div>
          <p className="mt-1 text-[10px] font-semibold tracking-[0.14em] text-white/55 uppercase leading-none truncate">
            By KalaburagiTech
          </p>
        </div>
      )}
    </div>
  );
}
