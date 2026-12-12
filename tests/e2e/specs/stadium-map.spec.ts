import { expect, test } from '@playwright/test';
import { ApiClient } from '../helpers/api-client';
import { E2E_WEB_URL } from '../helpers/env';
import { CleanupTracker, buildEventPayload, uniqueEmail, uniqueEventName } from '../helpers/test-data';
import { loginViaUi } from '../helpers/ui';

test.describe('Interactive Stadium Map E2E', () => {
  let tracker: CleanupTracker;

  test.beforeEach(async ({ request }) => {
    tracker = new CleanupTracker();
    await new ApiClient(request).ensureReady();
  });

  test.afterEach(async ({ request }) => {
    await tracker.cleanup(new ApiClient(request));
  });

  test('SM-01: Customer browses stadium map, zooms into section, selects multiple seats, creates hold, and verifies mobile layout', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();

    // Create stadium venue + 2 stands + seats
    const vRes = await api.raw('POST', '/api/admin/venues', {
      token: adminToken,
      data: {
        name: `E2E Stadium ${Date.now()}`,
        address: '100 Stadium Way',
        city: 'Mumbai',
        venueType: 'stadium',
        layoutConfig: {
          viewBoxWidth: 1200,
          viewBoxHeight: 840,
          fieldLabel: 'CENTER PITCH',
          fieldShape: 'oval',
          gates: [{ label: 'Gate A (North)', x: 600, y: 12 }],
        },
      },
    });
    expect(vRes.status).toBe(201);
    const venueId = (vRes.body.venue as { id: string }).id;

    const northRes = await api.raw('POST', `/api/admin/venues/${venueId}/sections`, {
      token: adminToken,
      data: {
        name: 'North Lower',
        standName: 'North Stand',
        tier: 'lower',
        category: 'premium',
        colorHex: '#2563EB',
        geometryConfig: { x: 260, y: 120, width: 680, height: 110, standPosition: 'north' },
      },
    });
    const northId = (northRes.body.section as { id: string }).id;

    const southVipRes = await api.raw('POST', `/api/admin/venues/${venueId}/sections`, {
      token: adminToken,
      data: {
        name: 'South VIP Pavilion',
        standName: 'South Stand',
        tier: 'vip',
        category: 'vip',
        colorHex: '#D97706',
        geometryConfig: { x: 260, y: 610, width: 440, height: 110, standPosition: 'south' },
      },
    });
    const southVipId = (southVipRes.body.section as { id: string }).id;

    await api.raw('POST', `/api/admin/venues/${venueId}/seats/bulk`, {
      token: adminToken,
      data: { sectionId: northId, rows: ['NL1'], seatsPerRow: 5, seatType: 'premium' },
    });
    await api.raw('POST', `/api/admin/venues/${venueId}/seats/bulk`, {
      token: adminToken,
      data: { sectionId: southVipId, rows: ['VIP1'], seatsPerRow: 4, seatType: 'vip' },
    });

    const evPayload = buildEventPayload({
      name: uniqueEventName('StadiumMatch'),
      category: 'Sports',
      ticketPrice: 1500,
      seatsAvailable: 9,
    });
    const evRes = await api.createEvent(adminToken, evPayload);
    const eventId = (evRes.body.event as { id: string }).id;
    tracker.trackEvent(eventId);

    const allocRes = await api.raw('POST', `/api/admin/events/${eventId}/allocate-seats`, {
      token: adminToken,
      data: {
        venueId,
        currency: 'INR',
        sectionPrices: [
          { sectionId: northId, price: 1500 },
          { sectionId: southVipId, price: 3000 },
        ],
      },
    });
    expect(allocRes.status).toBe(200);

    const custEmail = uniqueEmail('stadium_fan');
    await api.register({ email: custEmail, password: 'Password123!', name: 'Stadium Fan' });
    await loginViaUi(page, { email: custEmail, password: 'Password123!' });

    await page.goto(`${E2E_WEB_URL}/events/${eventId}`);
    await expect(page.getByTestId('stadium-map')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('CENTER PITCH')).toBeVisible();

    // Select 1 North Lower seat + 1 South VIP seat (total 4500)
    await page.getByRole('button', { name: /North Lower Row NL1 Seat 1/i }).click();
    await page.getByRole('button', { name: /South VIP Pavilion Row VIP1 Seat 1/i }).click();
    await expect(page.getByText(/Subtotal:.*4,500\.00/)).toBeVisible();

    // Capture screenshot of interactive stadium map
    await page.screenshot({
      path: '../../docs/screenshots/06-stadium-map.png',
      fullPage: false,
    });

    // Zoom in & reset
    await page.getByRole('button', { name: /zoom in stadium map/i }).click();
    await expect(page.getByText(/120%/)).toBeVisible();
    await page.getByRole('button', { name: /reset stadium map view/i }).click();

    // Hold selected seats (5 min server hold)
    await page.getByRole('button', { name: /Hold 2 Seats \(5 min\)/i }).click();
    await expect(page.getByTestId('hold-countdown')).toBeVisible({ timeout: 8_000 });

    // Mobile viewport check (no horizontal overflow)
    await page.setViewportSize({ width: 375, height: 812 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
  });
});
