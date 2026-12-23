import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";

/**
 * Vercel Web Analytics (visits, no cookies) and Speed Insights (Core Web Vitals of real visits). Only in
 * the builds Vercel makes (VERCEL=1 while building): anywhere else their scripts (`/_vercel/…`) do not
 * exist, so neither local builds nor the CI load them.
 */
export function VercelTelemetry() {
  if (!process.env.VERCEL) return null;
  return (
    <>
      <Analytics />
      <SpeedInsights />
    </>
  );
}
