import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi
} from 'vitest';

import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor
} from '@testing-library/react';

import { MemoryRouter } from 'react-router-dom';
import OverdueAlertPopup from '../src/components/OverdueAlertPopup.jsx';

const NOW = new Date(2026, 11, 18, 14, 35);

const OVERDUE = {
    id: 'overdue-1',
    type: 'OVERDUE',
    hikeId: 1,
    level: 2,
    destination: 'Rifugio Vittorio Sella',
    expectedReturnTime: new Date(2026, 11, 18, 12, 0).toISOString(),
    hiker: {
        firstName: 'Demo',
        lastName: 'Hiker'
    }
};

const RETURNED = {
    ...OVERDUE,
    id: 'returned-1',
    type: 'RETURNED',
    level: null
};

function renderPopup(
    alert = OVERDUE,
    acknowledge = vi.fn().mockResolvedValue(undefined)
) {
    return render(
        <MemoryRouter>
            <OverdueAlertPopup
                alert={alert}
                acknowledge={acknowledge}
            />
        </MemoryRouter>
    );
}

describe('OverdueAlertPopup (MH-201)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(NOW);
    });

    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    // Overdue notification.

    it('displays the details of an overdue hiker', () => {
        renderPopup();

        expect(screen.getByRole('alert'))
            .toHaveTextContent('Overdue hiker');

        expect(screen.getByText(
            'The expected return time has passed.'
        )).toBeInTheDocument();

        expect(screen.getByText('Demo Hiker'))
            .toBeInTheDocument();

        expect(screen.getByText('Rifugio Vittorio Sella'))
            .toBeInTheDocument();

        expect(screen.getByText('Expected return').parentElement)
            .toHaveTextContent(/18 Dec 2026.*12:00/);

        expect(screen.getByText('2 h 35 min'))
            .toBeInTheDocument();

        expect(screen.getByText('2-hour alert threshold'))
            .toBeInTheDocument();
    });

    // All supported overdue thresholds.

    it.each([2, 3, 4, 5, 6])(
        'displays the %i-hour alert threshold',
        level => {
            renderPopup({
                ...OVERDUE,
                level
            });

            expect(screen.getByText(
                `${level}-hour alert threshold`
            )).toBeInTheDocument();
        }
    );

    // Safe arrival notification.

    it('displays a returned notification without overdue information', () => {
        renderPopup(RETURNED);

        expect(screen.getByRole('status'))
            .toHaveTextContent('Hiker returned');

        expect(screen.getByText(
            'The hike is marked as returned.'
        )).toBeInTheDocument();

        expect(screen.getByText('Demo Hiker'))
            .toBeInTheDocument();

        expect(screen.queryByText('Time overdue'))
            .not.toBeInTheDocument();

        expect(screen.queryByText(/hour alert threshold/))
            .not.toBeInTheDocument();
    });

    // Dynamic overdue duration.

    it('updates the overdue duration every minute', async () => {
        renderPopup();

        expect(screen.getByText('2 h 35 min'))
            .toBeInTheDocument();

        await act(async () => {
            await vi.advanceTimersByTimeAsync(60000);
        });

        expect(screen.getByText('2 h 36 min'))
            .toBeInTheDocument();
    });

    it('does not display a negative overdue duration', () => {
        renderPopup({
            ...OVERDUE,
            expectedReturnTime: new Date(
                NOW.getTime() + 3600000
            ).toISOString()
        });

        expect(screen.getByText('0 h 0 min'))
            .toBeInTheDocument();
    });

    // Missing or invalid data.

    it('displays fallback values when hike details are missing', () => {
        renderPopup({
            ...OVERDUE,
            hiker: null,
            destination: null,
            expectedReturnTime: null,
            level: null
        });

        expect(screen.getByText('Unknown hiker'))
            .toBeInTheDocument();

        expect(screen.getByText('Not provided'))
            .toBeInTheDocument();

        expect(screen.getAllByText('Not available'))
            .toHaveLength(2);

        expect(screen.queryByText(/hour alert threshold/))
            .not.toBeInTheDocument();
    });

    it('uses the alert level when the expected return is missing', () => {
        renderPopup({
            ...OVERDUE,
            expectedReturnTime: null,
            level: 3
        });

        expect(screen.getByText('3 hours'))
            .toBeInTheDocument();

        expect(screen.getByText('Not available'))
            .toBeInTheDocument();
    });

    it('handles an invalid expected return date', () => {
        renderPopup({
            ...OVERDUE,
            expectedReturnTime: 'invalid-date',
            level: 4
        });

        expect(screen.getByText('4 hours'))
            .toBeInTheDocument();

        expect(screen.getByText('Not available'))
            .toBeInTheDocument();
    });

    it.each([
        [{ firstName: 'Demo' }, 'Demo'],
        [{ lastName: 'Hiker' }, 'Hiker'],
        [{}, 'Unknown hiker']
    ])('handles incomplete hiker names (%j)', (hiker, name) => {
        renderPopup({
            ...OVERDUE,
            hiker
        });

        expect(screen.getByText(name, { selector: 'dd' })).toBeInTheDocument();
    });

    // Navigation.

    it('provides a link to the active hikes page', () => {
        renderPopup();

        expect(screen.getByRole('link', {
            name: 'Active hikes'
        })).toHaveAttribute('href', '/staff/hikes/active');
    });

    // Acknowledgement.

    it.each([OVERDUE, RETURNED])(
        'allows acknowledgement of a $type notification',
        async alert => {
            vi.useRealTimers();

            const acknowledge = vi.fn()
                .mockResolvedValue(undefined);

            renderPopup(alert, acknowledge);

            fireEvent.click(screen.getByRole('button', {
                name: 'Acknowledge'
            }));

            await waitFor(() => {
                expect(acknowledge).toHaveBeenCalledTimes(1);

                expect(screen.getByRole('button', {
                    name: 'Acknowledge'
                })).toBeEnabled();
            });
        }
    );

    it('disables acknowledgement while the request is pending', async () => {
        let resolveAcknowledgement;

        const acknowledge = vi.fn(() => new Promise(resolve => {
            resolveAcknowledgement = resolve;
        }));

        renderPopup(OVERDUE, acknowledge);

        fireEvent.click(screen.getByRole('button', {
            name: 'Acknowledge'
        }));

        expect(screen.getByRole('button', {
            name: 'Acknowledging…'
        })).toBeDisabled();

        await act(async () => {
            resolveAcknowledgement();
        });

        expect(screen.getByRole('button', {
            name: 'Acknowledge'
        })).toBeEnabled();
    });

    it('prevents simultaneous acknowledgement requests', async () => {
        let resolveAcknowledgement;

        const acknowledge = vi.fn(() => new Promise(resolve => {
            resolveAcknowledgement = resolve;
        }));

        renderPopup(OVERDUE, acknowledge);

        const button = screen.getByRole('button', {
            name: 'Acknowledge'
        });

        await act(async () => {
            button.click();
            button.click();
        });

        expect(acknowledge).toHaveBeenCalledTimes(1);

        await act(async () => {
            resolveAcknowledgement();
        });
    });

    // Feedback after acknowledgement.

    it('displays feedback when the alert remains open after acknowledgement', async () => {
        vi.useRealTimers();

        renderPopup();

        fireEvent.click(screen.getByRole('button', {
            name: 'Acknowledge'
        }));

        expect(await screen.findByText(
            'If this alert remains open, acknowledgement was not confirmed. Please retry.'
        )).toBeInTheDocument();
    });

    // Failed acknowledgement and retry.

    it('displays an error and allows retrying after a failed acknowledgement', async () => {
        vi.useRealTimers();

        const acknowledge = vi.fn()
            .mockRejectedValueOnce(new Error('Network error'))
            .mockResolvedValueOnce(undefined);

        renderPopup(OVERDUE, acknowledge);

        fireEvent.click(screen.getByRole('button', {
            name: 'Acknowledge'
        }));

        expect(await screen.findByText(
            'Could not acknowledge this alert. Please retry.'
        )).toBeInTheDocument();

        expect(screen.getByRole('button', {
            name: 'Acknowledge'
        })).toBeEnabled();

        fireEvent.click(screen.getByRole('button', {
            name: 'Acknowledge'
        }));

        expect(await screen.findByText(
            'If this alert remains open, acknowledgement was not confirmed. Please retry.'
        )).toBeInTheDocument();

        expect(acknowledge).toHaveBeenCalledTimes(2);

        expect(screen.queryByText(
            'Could not acknowledge this alert. Please retry.'
        )).not.toBeInTheDocument();
    });

    // Component lifecycle.

    it.each([false, true])(
        'handles an acknowledgement completed after unmount (rejected: %s)',
        async shouldReject => {
            let resolveAcknowledgement;
            let rejectAcknowledgement;

            const acknowledge = vi.fn(() => new Promise((resolve, reject) => {
                resolveAcknowledgement = resolve;
                rejectAcknowledgement = reject;
            }));

            const { unmount } = renderPopup(
                OVERDUE,
                acknowledge
            );

            fireEvent.click(screen.getByRole('button', {
                name: 'Acknowledge'
            }));

            unmount();

            await act(async () => {
                if (shouldReject) {
                    rejectAcknowledgement(new Error('Network error'));
                } else {
                    resolveAcknowledgement();
                }
            });

            expect(acknowledge).toHaveBeenCalledTimes(1);
        }
    );

    it('clears the overdue update interval when unmounted', () => {
        const clearIntervalSpy = vi.spyOn(
            globalThis,
            'clearInterval'
        );

        const { unmount } = renderPopup();

        unmount();

        expect(clearIntervalSpy).toHaveBeenCalled();
    });
});