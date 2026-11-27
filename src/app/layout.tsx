import type { Metadata } from "next";
import { ConvexAuthNextjsServerProvider } from "@convex-dev/auth/nextjs/server";
import { ConvexClientProvider } from "@/components/providers/convex-client-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

export const metadata: Metadata = {
  title: "KLB JewelPro | Jewellery Management SaaS",
  description: "KLB JewelPro - Premium Jewellery Management SaaS Platform by KalaburagiTech",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "KLB JewelPro" },
};

export const viewport = {
  themeColor: "#171717",
};

// Runs before paint so the selected theme never flashes light on load.
const THEME_INIT_SCRIPT = `
  try {
    var stored = localStorage.getItem("nrk-theme");
    document.documentElement.classList.toggle("dark", stored === "dark");
    var colorTheme = localStorage.getItem("nrk-color-theme");
    document.documentElement.dataset.colorTheme = ["gold", "rose", "green", "plum"].includes(colorTheme) ? colorTheme : "gold";
    document.documentElement.dataset.readingSize = localStorage.getItem("nrk-reading-size") || "standard";
    var viewScale = Number(localStorage.getItem("nrk-view-scale"));
    if (viewScale >= 70 && viewScale <= 130) document.documentElement.style.setProperty("--nrk-view-scale", String(viewScale / 100));
  } catch (e) {}
`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <ConvexAuthNextjsServerProvider>
      <html
        lang="en"
        className="h-full antialiased"
        suppressHydrationWarning
      >
        <head>
          <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        </head>
        <body className="min-h-full flex flex-col bg-background text-foreground font-sans">
          <ConvexClientProvider>
            <TooltipProvider delayDuration={200}>{children}</TooltipProvider>
          </ConvexClientProvider>
        </body>
      </html>
    </ConvexAuthNextjsServerProvider>
  );
}
