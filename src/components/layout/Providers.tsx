"use client";
/** What every page runs inside: the query client, motion's basic features and the service worker. */
import { QueryClientProvider } from "@tanstack/react-query";
import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import type { ReactNode } from "react";

import { getQueryClient } from "@/lib/query";
import { ServiceWorker } from "./ServiceWorker";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={getQueryClient()}>
      <MotionConfig reducedMotion="user">
        <LazyMotion features={domAnimation} strict>
          <ServiceWorker>{children}</ServiceWorker>
        </LazyMotion>
      </MotionConfig>
    </QueryClientProvider>
  );
}
