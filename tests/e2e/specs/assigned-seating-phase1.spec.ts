import { expect, test } from '@playwright/test';
import { ApiClient } from '../helpers/api-client';
import { ADMIN_EMAIL, ADMIN_PASSWORD, E2E_API_URL, E2E_WEB_URL } from '../helpers/env';
import {
  CleanupTracker,
  buildEventPayload,
  uniqueEmail,
  uniqueEventName,
} from '../helpers/test-data';
import { loginViaUi } from '../helpers/ui';

test.describe('Phase 1 — Public Discovery & Assigned Seating E2E', () => {
  const tracker = new CleanupTracker();

  test.afterEach(async ({ request }) => {
    const api = new ApiClient(request);
    await tracker.cleanup(api);
  });

  test('P1-01: Logged-out visitor browses public events and inspects assigned seat map', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();

    const venueRes = await api.raw('POST', '/api/admin/venues', {
      token: adminToken,
      data: {
        name: `E2E Public Hall ${Date.now()}`,
        address: '100 Main St',
        city: 'Mumbai',
        state: 'MH',
        country: 'India',
        timezone: 'Asia/Kolkata',
      },
    });
    expect(venueRes.status).toBe(201);
    const venueId = (venueRes.body.venue as { id: string }).id;

    const secRes = await api.raw('POST', `/api/admin/venues/${venueId}/sections`, {
      token: adminToken,
      data: { name: 'Balcony', sortOrder: 1 },
    });
    const sectionId = (secRes.body.section as { id: string }).id;

    await api.raw('POST', `/api/admin/venues/${venueId}/seats/bulk`, {
      token: adminToken,
      data: { sectionId, rows: ['A'], seatsPerRow: 2 },
    });

    const evPayload = buildEventPayload({
      name: uniqueEventName('PublicAssigned'),
      ticketPrice: 900,
      seatsAvailable: 2,
    });
    const evRes = await api.createEvent(adminToken, evPayload);
    expect(evRes.status).toBe(201);
    const eventId = (evRes.body.event as { id: string }).id;
    tracker.trackEvent(eventId);

    const allocRes = await api.raw('POST', `/api/admin/events/${eventId}/allocate-seats`, {
      token: adminToken,
      data: { venueId, currency: 'INR', sectionPrices: [{ sectionId, price: 900 }] },
    });
    expect(allocRes.status).toBe(200);

    await page.goto(`${E2E_WEB_URL}/events`);
    await expect(page).toHaveURL(/\/events/);
    await page.getByLabel(/search event name/i).fill(evPayload.name);
    await page.getByRole('button', { name: /^search$/i }).click();
    await expect(page.getByText(evPayload.name).first()).toBeVisible({ timeout: 10_000 });

    await page.getByRole('link', { name: evPayload.name }).first().click();
    await expect(page).toHaveURL(new RegExp(`/events/${eventId}`));
    await expect(page.getByText(/choose your seats/i)).toBeVisible();
    await expect(page.getByRole('link', { name: /sign in to hold seats/i })).toBeVisible();
  });

  test('P1-02: Admin creates venue, generates seats, allocates to event; Customer holds & releases seat', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();

    // 1. Admin creates venue, section, and bulk seats via API
    const venueRes = await api.raw('POST', '/api/admin/venues', {
      token: adminToken,
      data: {
        name: `E2E Opera ${Date.now()}`,
        address: '100 Symphony Way',
        city: 'Mumbai',
        state: 'MH',
        country: 'India',
        timezone: 'Asia/Kolkata',
      },
    });
    expect(venueRes.status).toBe(201);
    const venueId = (venueRes.body.venue as { id: string }).id;

    const secRes = await api.raw('POST', `/api/admin/venues/${venueId}/sections`, {
      token: adminToken,
      data: { name: 'VIP', description: 'Front rows', sortOrder: 1 },
    });
    expect(secRes.status).toBe(201);
    const sectionId = (secRes.body.section as { id: string }).id;

    const bulkRes = await api.raw('POST', `/api/admin/venues/${venueId}/seats/bulk`, {
      token: adminToken,
      data: {
        sectionId,
        rows: ['A'],
        seatsPerRow: 4,
        seatType: 'vip',
        accessibleRows: ['A'],
      },
    });
    expect(bulkRes.status).toBe(201);

    // 2. Admin creates event & allocates seats
    const evPayload = buildEventPayload({
      name: uniqueEventName('AssignedShow'),
      ticketPrice: 2000,
      seatsAvailable: 4,
    });
    const evRes = await api.createEvent(adminToken, evPayload);
    expect(evRes.status).toBe(201);
    const eventId = (evRes.body.event as { id: string }).id;
    tracker.trackEvent(eventId);

    const allocRes = await api.raw('POST', `/api/admin/events/${eventId}/allocate-seats`, {
      token: adminToken,
      data: {
        venueId,
        currency: 'INR',
        sectionPrices: [{ sectionId, price: 2000 }],
      },
    });
    expect(allocRes.status).toBe(200);

    // 3. Customer signs in via UI and navigates to dedicated event detail page
    const custEmail = uniqueEmail('seat_buyer');
    await api.register({ email: custEmail, password: 'Password123!', name: 'Seat Buyer' });
    await loginViaUi(page, { email: custEmail, password: 'Password123!' });

    await page.goto(`${E2E_WEB_URL}/events/${eventId}`);
    await expect(page.getByRole('heading', { name: evPayload.name })).toBeVisible();

    // Select Seat A-1 and create 5-minute server hold
    const seatA1 = page.getByRole('button', { name: /VIP Row A Seat 1/i });
    await seatA1.click();
    await page.getByRole('button', { name: /Hold 1 Seat \(5 min\)/i }).click();

    await expect(page.getByTestId('hold-countdown')).toBeVisible({ timeout: 8_000 });
    await expect(page.getByText(/live payment checkout will be enabled in phase 2/i)).toBeVisible();

    // 4. Another customer trying to hold the same seat via API gets 409 Conflict
    const seatsFetch = await request.get(`${E2E_API_URL}/api/events/${eventId}/seats`);
    const seatsJson = (await seatsFetch.json()) as {
      seats: Array<{ id: string; seatLabel: string; status: string }>;
    };
    const a1 = seatsJson.seats.find((s) => s.seatLabel === 'A-1');
    expect(a1?.status).toBe('held');

    const { token: rivalToken } = await api.registerAndLogin(
      uniqueEmail('rival_buyer'),
      'Password123!',
    );
    const conflictRes = await api.raw('POST', '/api/bookings/holds', {
      token: rivalToken,
      data: {
        eventId,
        seatIds: [a1!.id],
        idempotencyKey: `rival-${Date.now()}`,
      },
    });
    expect(conflictRes.status).toBe(409);

    // 5. Customer goes to My Bookings, sees VIP · A-1, and releases hold
    await page.getByRole('link', { name: /review in my bookings/i }).click();
    await expect(page).toHaveURL(/\/my-bookings/);
    await expect(page.getByText(/VIP · A-1/i)).toBeVisible();

    await page.getByRole('button', { name: /release hold/i }).click();
    await expect(page.getByRole('button', { name: /release hold/i })).toHaveCount(0, {
      timeout: 8_000,
    });
    await expect(page.locator('article').filter({ hasText: /VIP · A-1/i })).toContainText(
      /cancelled/i,
    );

    // Confirm seat A-1 is available again in PostgreSQL
    const afterFetch = await request.get(`${E2E_API_URL}/api/events/${eventId}/seats`);
    const afterJson = (await afterFetch.json()) as {
      seats: Array<{ seatLabel: string; status: string }>;
    };
    expect(afterJson.seats.find((s) => s.seatLabel === 'A-1')?.status).toBe('available');
  });

  test('P1-03: Admin sees Venues & Seat Maps tab in Admin Console', async ({ page }) => {
    await loginViaUi(page, { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    await page.goto(`${E2E_WEB_URL}/admin`);
    await page.getByRole('button', { name: /venues & seat maps/i }).click();
    await expect(page.getByText(/grand lyric theater/i)).toBeVisible({ timeout: 8_000 });
  });
});
