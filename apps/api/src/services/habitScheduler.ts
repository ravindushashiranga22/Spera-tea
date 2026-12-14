import { HABIT_RULES } from '@spera-tea/shared';
import type { Logger } from '../lib/logger.js';
import { runHabitNudgeCheck } from './habits.js';

/**
 * Runs the habit check every few minutes with a plain timer: no scheduling library is needed for one job.
 * It runs inside the API process, so it needs the API to be awake (on Render's free plan the UptimeRobot
 * ping keeps it awake; see docs/deploy-vercel-render.md). A run is skipped if the previous one is still busy,
 * and errors are logged, never thrown. Returns a function that stops the timer.
 */
export function startHabitScheduler(logger: Logger, intervalMs = HABIT_RULES.checkIntervalMinutes * 60_000): () => void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runHabitNudgeCheck(new Date(), logger);
    } catch (err) {
      logger.error('habit check failed', { error: err instanceof Error ? err.message : String(err) });
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), intervalMs);
  // The timer alone must not keep the process alive (tests, shutdown).
  timer.unref();
  logger.info('habit check scheduled', { everyMinutes: Math.round(intervalMs / 60_000) });
  return () => clearInterval(timer);
}
