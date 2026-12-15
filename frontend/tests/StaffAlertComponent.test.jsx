import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const { useAlerts, acknowledgeAlert } = vi.hoisted(() => ({
    useAlerts: vi.fn(),
    acknowledgeAlert: vi.fn()
}));

vi.mock('../src/alerts/AlertsContext.jsx', () => ({
    useAlerts
}));

import StaffAlertComponent from '../src/components/StaffAlertComponent.jsx';

const OVERDUE = {
    id: 'overdue-1',
    type: 'OVERDUE',
    level: 2,
    hikeId: 1
};

const RETURNED = {
    id: 'returned-1',
    type: 'RETURNED',
    level: null,
    hikeId: 1
};

// Simulates the renderer provided to the alert component.
function renderAlert({ alert, acknowledge }) {
    return (
        <div role="alert">
            <span>{alert.type}</span>
            <button type="button" onClick={acknowledge}>
                Dismiss
            </button>
        </div>
    );
}

// Configures the mocked alert context.
function setAlerts(alerts) {
    useAlerts.mockReturnValue({
        alerts,
        acknowledgeAlert
    });
}

describe('StaffAlertComponent (MH-201)', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        setAlerts([]);
    });

    // Empty notification queue.

    it('renders nothing when no alerts are available', () => {
        const renderer = vi.fn(renderAlert);

        const { container } = render(
            <StaffAlertComponent renderAlert={renderer} />
        );

        expect(container).toBeEmptyDOMElement();
        expect(renderer).not.toHaveBeenCalled();
    });

    // Invalid or missing renderer.

    it.each([
        undefined,
        null,
        'invalid'
    ])('renders nothing without a valid render function (%s)', renderer => {
        setAlerts([OVERDUE]);

        const { container } = render(
            <StaffAlertComponent renderAlert={renderer} />
        );

        expect(container).toBeEmptyDOMElement();
    });

    // Both notification types and acknowledgement.

    it.each([
        OVERDUE,
        RETURNED
    ])('renders and acknowledges a $type notification', alert => {
        setAlerts([alert]);

        const renderer = vi.fn(renderAlert);

        render(
            <StaffAlertComponent renderAlert={renderer} />
        );

        expect(renderer).toHaveBeenCalledWith({
            alert,
            acknowledge: expect.any(Function)
        });

        expect(screen.getByRole('alert'))
            .toHaveTextContent(alert.type);

        fireEvent.click(
            screen.getByRole('button', { name: 'Dismiss' })
        );

        expect(acknowledgeAlert).toHaveBeenCalledTimes(1);

        expect(acknowledgeAlert)
            .toHaveBeenCalledWith(alert.id);
    });

    // Multiple pending notifications.

    it('renders only the first queued alert', () => {
        setAlerts([OVERDUE, RETURNED]);

        const renderer = vi.fn(renderAlert);

        render(
            <StaffAlertComponent renderAlert={renderer} />
        );

        expect(renderer).toHaveBeenCalledWith({
            alert: OVERDUE,
            acknowledge: expect.any(Function)
        });

        expect(screen.getAllByRole('alert')).toHaveLength(1);

        expect(screen.getByRole('alert'))
            .toHaveTextContent('OVERDUE');
    });

    // Sequential acknowledgement.

    it('renders the next alert after the current alert is dismissed', () => {
        setAlerts([OVERDUE, RETURNED]);

        const { rerender } = render(
            <StaffAlertComponent renderAlert={renderAlert} />
        );

        expect(screen.getByRole('alert'))
            .toHaveTextContent('OVERDUE');

        fireEvent.click(
            screen.getByRole('button', { name: 'Dismiss' })
        );

        // Simulate the context removing the acknowledged alert.
        setAlerts([RETURNED]);

        rerender(
            <StaffAlertComponent renderAlert={renderAlert} />
        );

        expect(screen.getByRole('alert'))
            .toHaveTextContent('RETURNED');

        fireEvent.click(
            screen.getByRole('button', { name: 'Dismiss' })
        );

        expect(acknowledgeAlert.mock.calls).toEqual([
            [OVERDUE.id],
            [RETURNED.id]
        ]);

        // No pending notifications remain.
        setAlerts([]);

        rerender(
            <StaffAlertComponent renderAlert={renderAlert} />
        );

        expect(screen.queryByRole('alert'))
            .not.toBeInTheDocument();
    });
});