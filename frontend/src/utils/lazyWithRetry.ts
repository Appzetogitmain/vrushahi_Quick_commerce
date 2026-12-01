import { lazy, ComponentType } from "react";
import { isChunkLoadError, reloadForNewVersion } from "./chunkReload";

/**
 * Drop-in replacement for React.lazy that tolerates transient failures when
 * loading a page's code chunk.
 *
 * Why: lazy page chunks are fetched on demand. A flaky network, or a stale
 * hashed filename after a new deploy, makes the import throw — which the app's
 * ErrorBoundary then shows as "Something went wrong", and the user has to
 * reload manually. Here we retry the import a couple of times first; if it is
 * a genuine stale-chunk error we reload once to pick up the new index.html.
 * Only when all of that fails does the error reach the boundary.
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  retries = 2,
  baseDelayMs = 500
) {
  return lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await factory();
      } catch (err) {
        lastError = err;
        if (attempt < retries) {
          // Back off a little before retrying the import.
          await new Promise((resolve) =>
            setTimeout(resolve, baseDelayMs * (attempt + 1))
          );
        }
      }
    }
    // Still failing after retries. If it looks like a stale chunk from a new
    // deploy, reload once (guarded by its own cooldown) to fetch fresh assets.
    if (isChunkLoadError(lastError)) {
      reloadForNewVersion();
    }
    throw lastError;
  });
}
