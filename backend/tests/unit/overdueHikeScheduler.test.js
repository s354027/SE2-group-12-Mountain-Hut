import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { detectOverdueHikes, notifyWardens } = vi.hoisted(() => ({
    detectOverdueHikes: vi.fn(),
    notifyWardens: vi.fn()
}));

vi.mock('../../src/services/overdueDetectionService.js', () => ({
    detectOverdueHikes
}));

vi.mock('../../src/services/hikeNotificationService.js', () => ({
    notifyWardens
}));

import {
    runOverdueHikeCheck,
    startOverdueHikeScheduler
} from '../../src/services/overdueHikeScheduler.js';

const INTERVAL = 60000;

let stop;

describe('overdueHikeScheduler (MH-201)', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        vi.useFakeTimers();
        vi.stubEnv('NODE_ENV', 'development');

        vi.spyOn(console, 'log').mockImplementation(() => {});
        vi.spyOn(console, 'error').mockImplementation(() => {});

        detectOverdueHikes.mockResolvedValue([]);
        notifyWardens.mockResolvedValue(undefined);

        stop = undefined;
    });

    afterEach(() => {
        stop?.();

        vi.clearAllTimers();
        vi.restoreAllMocks();
        vi.useRealTimers();
        vi.unstubAllEnvs();
    });

    // Single monitoring cycle.

    it('runs detection before sending notifications', async () => {
        let finish;

        detectOverdueHikes.mockImplementationOnce(
            () => new Promise(resolve => {
                finish = resolve;
            })
        );

        const check = runOverdueHikeCheck();

        expect(detectOverdueHikes).toHaveBeenCalledTimes(1);
        expect(notifyWardens).not.toHaveBeenCalled();

        finish([]);

        await check;

        expect(notifyWardens).toHaveBeenCalledTimes(1);
    });

    it('does not notify wardens if detection fails', async () => {
        detectOverdueHikes.mockRejectedValueOnce(
            new Error('DB error')
        );

        await expect(runOverdueHikeCheck())
            .rejects.toThrow('DB error');

        expect(notifyWardens).not.toHaveBeenCalled();
    });

    it('propagates notification failures from a single cycle', async () => {
        notifyWardens.mockRejectedValueOnce(
            new Error('Notification error')
        );

        await expect(runOverdueHikeCheck())
            .rejects.toThrow('Notification error');
    });

    // Environment configuration.

    it('is disabled in the test environment', async () => {
        vi.stubEnv('NODE_ENV', 'test');

        stop = startOverdueHikeScheduler();

        await vi.advanceTimersByTimeAsync(3 * INTERVAL);

        expect(detectOverdueHikes).not.toHaveBeenCalled();
        expect(notifyWardens).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);
    });

    // Scheduling and timing.

    it('runs immediately and then every minute after completion', async () => {
        stop = startOverdueHikeScheduler();

        await vi.advanceTimersByTimeAsync(0);

        expect(detectOverdueHikes).toHaveBeenCalledTimes(1);
        expect(notifyWardens).toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(INTERVAL - 1);

        expect(detectOverdueHikes).toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(1);

        expect(detectOverdueHikes).toHaveBeenCalledTimes(2);
        expect(notifyWardens).toHaveBeenCalledTimes(2);

        await vi.advanceTimersByTimeAsync(INTERVAL);

        expect(detectOverdueHikes).toHaveBeenCalledTimes(3);
        expect(notifyWardens).toHaveBeenCalledTimes(3);
    });

    // Recovery after temporary failures.

    it.each([
        'detection',
        'notification'
    ])('continues monitoring after a %s failure', async source => {
        const error = new Error('Temporary error');

        const failingService = source === 'detection'
            ? detectOverdueHikes
            : notifyWardens;

        failingService.mockRejectedValueOnce(error);

        stop = startOverdueHikeScheduler();

        await vi.advanceTimersByTimeAsync(0);

        expect(console.error).toHaveBeenCalledWith(
            'Overdue hike monitoring failed:',
            error
        );

        await vi.advanceTimersByTimeAsync(INTERVAL);

        expect(detectOverdueHikes).toHaveBeenCalledTimes(2);

        expect(notifyWardens).toHaveBeenCalledTimes(
            source === 'detection' ? 1 : 2
        );
    });

    // Prevention of overlapping executions.

    it('does not overlap cycles while a notification is pending', async () => {
        let finish;

        notifyWardens.mockImplementationOnce(
            () => new Promise(resolve => {
                finish = resolve;
            })
        );

        stop = startOverdueHikeScheduler();

        await vi.advanceTimersByTimeAsync(0);

        expect(notifyWardens).toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(3 * INTERVAL);

        expect(detectOverdueHikes).toHaveBeenCalledTimes(1);

        finish();

        await vi.advanceTimersByTimeAsync(0);

        await vi.advanceTimersByTimeAsync(INTERVAL - 1);

        expect(detectOverdueHikes).toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(1);

        expect(detectOverdueHikes).toHaveBeenCalledTimes(2);
    });

    // Scheduler shutdown.

    it('cancels the next scheduled cycle when stopped', async () => {
        stop = startOverdueHikeScheduler();

        await vi.advanceTimersByTimeAsync(0);

        stop();

        await vi.advanceTimersByTimeAsync(3 * INTERVAL);

        expect(detectOverdueHikes).toHaveBeenCalledTimes(1);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('does not schedule another cycle when stopped during an active check', async () => {
        let finish;

        detectOverdueHikes.mockImplementationOnce(
            () => new Promise(resolve => {
                finish = resolve;
            })
        );

        stop = startOverdueHikeScheduler();

        stop();

        finish([]);

        await vi.advanceTimersByTimeAsync(3 * INTERVAL);

        expect(detectOverdueHikes).toHaveBeenCalledTimes(1);
        expect(notifyWardens).toHaveBeenCalledTimes(1);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('ignores a stale scheduled callback after being stopped', async () => {
        const timeoutSpy = vi.spyOn(globalThis, 'setTimeout');

        stop = startOverdueHikeScheduler();

        await vi.advanceTimersByTimeAsync(0);

        const scheduledCall = timeoutSpy.mock.calls.find(
            ([, delay]) => delay === INTERVAL
        );

        expect(scheduledCall).toBeDefined();

        const [callback] = scheduledCall;

        stop();

        // Simulate a callback invoked after cancellation.
        await callback();

        expect(detectOverdueHikes).toHaveBeenCalledTimes(1);
        expect(notifyWardens).toHaveBeenCalledTimes(1);
        expect(vi.getTimerCount()).toBe(0);
    });
});