/** The entry of the world's workers: src/worker/api.ts behind comlink. */
import { expose } from "comlink";

import { worldWorker } from "./api";

expose(worldWorker);
