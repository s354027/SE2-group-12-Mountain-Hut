import { detectOverdueHikes } from './overdueDetectionService.js';

import { notifyWardens } from './hikeNotificationService.js';

const CHECK_INTERVAL_MS = 60 * 1000;

/**
 * Executes one complete overdue notification cycle.
 */
export async function runOverdueHikeCheck() {
    await detectOverdueHikes();
    await notifyWardens();
}

/**
 * Starts the periodic overdue hike monitoring job (MH-193).
 *
 * Uses recursive setTimeout to prevent overlapping executions.
 * Disabled automatically in the test environment.
 *
 * @returns {Function} Stops future scheduled executions.
 */
export function startOverdueHikeScheduler() {
    if (process.env.NODE_ENV === 'test') {
        return () => {};
    }

    let stopped = false;
    let timeoutId;

    async function run() {
        if (stopped) {
            return;
        }

        try {
            await runOverdueHikeCheck();
        } catch (error) {
            console.error(
                'Overdue hike monitoring failed:',
                error
            );
        } finally {
            // Continue monitoring even if the current cycle fails.
            if (!stopped) {
                timeoutId = setTimeout(
                    run,
                    CHECK_INTERVAL_MS
                );
            }
        }
    }

    console.log('Overdue hike monitoring started.');

    // Check immediately instead of waiting for the first interval.
    void run();

    return () => {
        stopped = true;
        clearTimeout(timeoutId);
    };
}