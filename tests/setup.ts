import "@testing-library/jest-dom/vitest";

import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => {
  cleanup();
  // The server's tests run in Node.
  if (typeof window !== "undefined") window.localStorage.clear();
});
