import { AxiomProvider } from "@optiaxiom/react";
import type { Metadata } from "next";
import { Roboto, Roboto_Condensed, Roboto_Mono } from "next/font/google";
import "./globals.css";

// Roboto is the brand's sanctioned Google alternative for Die Grotesk (body)
// and VC Nudge (headlines), which are licensed fonts.
const body = Roboto({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  variable: "--font-body",
});
const display = Roboto_Condensed({
  subsets: ["latin"],
  weight: ["700", "800"],
  variable: "--font-display",
});
const mono = Roboto_Mono({
  subsets: ["latin"],
  weight: ["400", "600"],
  variable: "--font-mono",
});

// Same port the launcher (scripts/next-with-env.mjs) starts the server on; Next.js defaults to 3000.
// It is in the tab title so several managers running on different ports can be told apart.
const port = process.env.PORT ?? "3000";

export const metadata: Metadata = {
  title: {
    default: `Demo Mgr (${port})`,
    template: `%s · Demo Mgr (${port})`,
  },
  description:
    "Create, run and clean up customer demo sites from one place, without copying and pasting terminal commands.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${body.variable} ${display.variable} ${mono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <AxiomProvider>{children}</AxiomProvider>
      </body>
    </html>
  );
}
