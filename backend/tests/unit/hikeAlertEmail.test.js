import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { sendMail } = vi.hoisted(() => ({
    sendMail: vi.fn()
}));

vi.mock('nodemailer', () => ({
    default: {
        createTransport: vi.fn(() => ({
            sendMail,
            on: vi.fn()
        }))
    }
}));

import {
    sendOverdueHikeEmail,
    sendHikerReturnedEmail
} from '../../src/services/emailService.js';

const BASE = [
    'warden@example.com',
    'Demo Warden',
    42,
    'Demo Hiker',
    'Rifugio Vittorio Sella',
    new Date('2030-01-15T12:00:00Z')
];

describe('Hike alert email templates (MH-201)', () => {
    beforeEach(() => {
        vi.resetAllMocks();

        vi.spyOn(console, 'log').mockImplementation(() => {});
        vi.spyOn(console, 'error').mockImplementation(() => {});

        sendMail.mockResolvedValue({
            messageId: 'message-42'
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    // Overdue email templates.

    it.each([
        2, 3, 4, 5, 6
    ])('builds the missing-hiker email for level %i', async level => {
        await expect(
            sendOverdueHikeEmail(...BASE, level)
        ).resolves.toBe(true);

        expect(sendMail).toHaveBeenCalledTimes(1);

        const [mail] = sendMail.mock.calls[0];

        expect(mail.to).toBe(BASE[0]);

        expect(mail.subject).toBe(
            `Missing hiker alert #42 - ${level}h overdue`
        );

        const expectedContent = [
            'Dear Demo Warden,',
            'Demo Hiker',
            'Rifugio Vittorio Sella',
            'Expected return',
            '15 Jan 2030',
            '13:00',
            'Alert threshold',
            `${level} hours overdue`,
            'appropriate safety procedure',
            'This is an automated hiking safety notification.'
        ];

        for (const text of expectedContent) {
            expect(mail.html).toContain(text);
        }
    });

    // Resolution email template.

    it('builds the safe-arrival resolution email without an overdue threshold', async () => {
        await expect(
            sendHikerReturnedEmail(...BASE)
        ).resolves.toBe(true);

        expect(sendMail).toHaveBeenCalledTimes(1);

        const [mail] = sendMail.mock.calls[0];

        expect(mail.to).toBe(BASE[0]);

        expect(mail.subject).toBe(
            'Hiker returned safely #42'
        );

        const expectedContent = [
            'Dear Demo Warden,',
            'Demo Hiker',
            'Rifugio Vittorio Sella',
            'Expected return',
            '15 Jan 2030',
            '13:00',
            'Safe arrival confirmed',
            'has been stopped',
            'This is an automated hiking safety notification.'
        ];

        for (const text of expectedContent) {
            expect(mail.html).toContain(text);
        }

        expect(mail.html).not.toContain('Alert threshold');
        expect(mail.html).not.toContain('hours overdue');
    });

    // HTML escaping.

    it.each([
        ['overdue', sendOverdueHikeEmail, [2]],
        ['returned', sendHikerReturnedEmail, []]
    ])('escapes user-supplied HTML in the %s email', async (
        _name,
        builder,
        extra
    ) => {
        await builder(
            BASE[0],
            'Warden & Co',
            42,
            '<b>Hiker</b>',
            `Hut "A" 'B'`,
            BASE[5],
            ...extra
        );

        const html = sendMail.mock.calls[0][0].html;

        expect(html).toContain('Warden &amp; Co');
        expect(html).toContain('&lt;b&gt;Hiker&lt;/b&gt;');
        expect(html).toContain('Hut &quot;A&quot; &#39;B&#39;');

        expect(html).not.toContain('<b>Hiker</b>');
    });

    // Date and timezone formatting.

    it('formats the return time using summer time in Europe/Rome', async () => {
        const summer = new Date('2030-07-15T12:00:00Z');

        await sendOverdueHikeEmail(
            ...BASE.slice(0, 5),
            summer,
            2
        );

        const html = sendMail.mock.calls[0][0].html;

        expect(html).toContain('15 Jul 2030');
        expect(html).toContain('14:00');
    });

    // SMTP failure handling.

    it.each([
        ['overdue', sendOverdueHikeEmail, [2]],
        ['returned', sendHikerReturnedEmail, []]
    ])('returns false when sending the %s email fails', async (
        _name,
        builder,
        extra
    ) => {
        const error = new Error('SMTP unavailable');

        sendMail.mockRejectedValueOnce(error);

        await expect(
            builder(...BASE, ...extra)
        ).resolves.toBe(false);

        expect(sendMail).toHaveBeenCalledTimes(1);

        expect(console.error).toHaveBeenCalledWith(error);
    });
});