import { BrowserContext, expect, Page, test } from '@playwright/test';
import { ApiClient, EventDto } from '../helpers/api-client';
import { ADMIN_EMAIL, ADMIN_PASSWORD } from '../helpers/env';
import {
  CleanupTracker,
  buildEventPayload,
  futureIso,
  uniqueEmail,
  uniqueEventName,
  uniqueTag,
} from '../helpers/test-data';
import {
  addSeatsViaUi,
  bookTicketsViaUi,
  cancelBookingViaUi,
  clearFiltersViaUi,
  confirmBooking,
  createEventViaUi,
  deleteEventViaUi,
  editEventViaUi,
  expectErrorFeedback,
  expectNoHorizontalOverflow,
  getBookButton,
  getBookingCard,
  loginViaUi,
  navigateTo,
  openBookFlow,
  searchEventsViaUi,
  setBookingTickets,
  waitForEventCard,
} from '../helpers/ui';

test.describe('Tier 4 — Real-World Application Workloads', () => {
  let tracker: CleanupTracker;

  test.beforeEach(async ({ request }) => {
    tracker = new CleanupTracker();
    const api = new ApiClient(request);
    await api.ensureReady();
  });

  test.afterEach(async ({ request }) => {
    const api = new ApiClient(request);
    await tracker.cleanup(api);
  });

  test('T4-01: Flash-sale concurrent rush (4 browser buyers + 6 API buyers on 5 seats) achieves zero oversell', async ({
    browser,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('FlashSale5'),
      ticketPrice: 60,
      seatsAvailable: 5,
    });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    // Prepare 4 browser contexts + 6 API buyers + 1 final 1-seat buyer
    const browserUsers = await Promise.all(
      Array.from({ length: 4 }, (_, i) =>
        api.registerAndLogin(uniqueEmail(`flash_ui_${i}`), 'Password123!'),
      ),
    );
    const apiUsers = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        api.registerAndLogin(uniqueEmail(`flash_api_${i}`), 'Password123!'),
      ),
    );
    const lastBuyer = await api.registerAndLogin(uniqueEmail('flash_last'), 'Password123!');

    const contexts: BrowserContext[] = [];
    const pages: Page[] = [];
    try {
      for (const u of browserUsers) {
        const ctx = await browser.newContext();
        contexts.push(ctx);
        const p = await ctx.newPage();
        pages.push(p);
        await loginViaUi(p, { email: u.user.email, password: 'Password123!' });
        await searchEventsViaUi(p, { name: payload.name });
        const scope = await openBookFlow(p, payload.name);
        await setBookingTickets(scope, 2);
      }

      // Trigger all 4 browser confirms + 6 API book(2) calls simultaneously
      const [uiResults, apiResults] = await Promise.all([
        Promise.all(
          pages.map(async (p) => {
            const dialog = p.getByRole('dialog').first();
            const scope = (await dialog.isVisible().catch(() => false))
              ? dialog
              : await waitForEventCard(p, payload.name);
            const [resp] = await Promise.all([
              p.waitForResponse(
                (r) => r.url().includes(`/events/${event.id}/book`) && r.request().method() === 'POST',
                { timeout: 15_000 },
              ),
              confirmBooking(scope),
            ]);
            return resp.status();
          }),
        ),
        Promise.all(apiUsers.map((u) => api.bookTickets(u.token, event.id, 2))),
      ]);

      const allStatuses = [...uiResults, ...apiResults.map((r) => r.status)];
      // Zero 500s allowed
      for (const st of allStatuses) {
        expect([201, 409]).toContain(st);
      }

      const wins = allStatuses.filter((s) => s === 201).length;
      expect(wins).toBe(2); // 2 * 2 = 4 seats booked out of 5

      // Check invariant: sum(confirmed tickets) + remaining === 5
      const allBuyerTokens = [...browserUsers, ...apiUsers].map((u) => u.token);
      const bookingsLists = await Promise.all(allBuyerTokens.map((t) => api.getMyBookings(t)));
      const confirmedTickets = bookingsLists
        .flatMap((res) => res.body.bookings ?? [])
        .filter((b) => b.eventId === event.id && b.status === 'confirmed')
        .reduce((sum, b) => sum + b.tickets, 0);
      expect(confirmedTickets).toBe(4);

      const evCheck = await api.searchEvents(adminToken, { name: payload.name });
      const currentSeats = (evCheck.body.events ?? []).find((e) => e.id === event.id)?.seatsAvailable;
      expect(currentSeats).toBe(1);
      expect(confirmedTickets + (currentSeats ?? 0)).toBe(5);

      // Final buyer claims last remaining seat
      const finalBook = await api.bookTickets(lastBuyer.token, event.id, 1);
      expect(finalBook.status).toBe(201);

      const afterLast = await api.searchEvents(adminToken, { name: payload.name });
      expect((afterLast.body.events ?? []).find((e) => e.id === event.id)?.seatsAvailable).toBe(0);
    } finally {
      await Promise.all(contexts.map((c) => c.close()));
    }
  });

  test('T4-02: Responsive mobile (390x844) & desktop (1440x900) end-to-end customer journeys with zero overflow', async ({
    browser,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();

    for (const viewport of [
      { label: 'mobile', width: 390, height: 844 },
      { label: 'desktop', width: 1440, height: 900 },
    ]) {
      const payload = buildEventPayload({
        name: uniqueEventName(`Responsive-${viewport.label}`),
        ticketPrice: 35,
        seatsAvailable: 10,
      });
      const created = await api.createEvent(adminToken, payload);
      expect(created.status).toBe(201);
      tracker.trackEvent(created.body.event?.id);

      const email = uniqueEmail(`resp_${viewport.label}`);
      await api.register({ email, password: 'Password123!' });

      const ctx = await browser.newContext({
        viewport: { width: viewport.width, height: viewport.height },
      });
      const page = await ctx.newPage();

      try {
        await loginViaUi(page, { email, password: 'Password123!' });
        await expectNoHorizontalOverflow(page);

        await searchEventsViaUi(page, { name: payload.name });
        await expectNoHorizontalOverflow(page);

        await bookTicketsViaUi(page, payload.name, 2);
        await expect(await waitForEventCard(page, payload.name)).toContainText(/\b8\b/, {
          timeout: 8_000,
        });
        await expectNoHorizontalOverflow(page);

        await navigateTo(page, 'My Bookings');
        await expect(await getBookingCard(page, payload.name)).toBeVisible();
        await expectNoHorizontalOverflow(page);

        const cancelled = await cancelBookingViaUi(page, payload.name);
        await expect(cancelled).toContainText(/cancelled/i, { timeout: 8_000 });
        await expectNoHorizontalOverflow(page);
      } finally {
        await ctx.close();
      }
    }
  });

  test('T4-03: Full Admin catalog lifecycle (create 3 -> edit -> add 25 seats -> delete unbooked -> blocked deleting booked)', async ({
    browser,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const tag = uniqueTag();

    const flagship = buildEventPayload({
      name: `E2E Flagship Concert [${tag}]`,
      category: 'Music',
      venue: 'Typo Arena',
      ticketPrice: 80,
      seatsAvailable: 15,
    });
    const techConf = buildEventPayload({
      name: `E2E Tech Conf [${tag}]`,
      category: 'Technology',
      ticketPrice: 120,
      seatsAvailable: 20,
    });
    const draftSports = buildEventPayload({
      name: `E2E Draft Sports [${tag}]`,
      category: 'Sports',
      ticketPrice: 25,
      seatsAvailable: 30,
    });

    const custEmail = uniqueEmail('t403_cust');
    const cust = await api.registerAndLogin(custEmail, 'Password123!');

    const adminCtx = await browser.newContext();
    const custCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    const custPage = await custCtx.newPage();

    try {
      await loginViaUi(adminPage, { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
      await navigateTo(adminPage, 'Admin');

      for (const p of [flagship, techConf, draftSports]) {
        await createEventViaUi(adminPage, p);
        await expect(adminPage.getByText(p.name).first()).toBeVisible({ timeout: 8_000 });
      }

      // Track all 3 for cleanup
      const found = await api.searchEvents(adminToken, { name: `[${tag}]` });
      for (const ev of found.body.events ?? []) {
        tracker.trackEvent(ev.id);
      }

      // Edit flagship typo & price
      await editEventViaUi(adminPage, flagship.name, { venue: 'Symphony Arena', ticketPrice: 90 });
      await expect(await waitForEventCard(adminPage, flagship.name)).toContainText('Symphony Arena', {
        timeout: 8_000,
      });

      // Add 25 seats to flagship (15 -> 40)
      await addSeatsViaUi(adminPage, flagship.name, 25);
      await expect(await waitForEventCard(adminPage, flagship.name)).toContainText(/\b40\b/, {
        timeout: 8_000,
      });

      // Delete unbooked draftSports
      await deleteEventViaUi(adminPage, draftSports.name);
      await expect(adminPage.getByText(draftSports.name)).toHaveCount(0, { timeout: 8_000 });

      // Customer books techConf -> Admin delete blocked (409)
      const techEv = (found.body.events ?? []).find((e) => e.eventCode === techConf.eventCode)!;
      expect((await api.bookTickets(cust.token, techEv.id, 1)).status).toBe(201);

      await deleteEventViaUi(adminPage, techConf.name);
      await expectErrorFeedback(adminPage, /booking|cannot delete|conflict|restricted/i);
      await waitForEventCard(adminPage, techConf.name);

      // Customer verifies final public catalog
      await loginViaUi(custPage, { email: custEmail, password: 'Password123!' });
      await searchEventsViaUi(custPage, { name: `[${tag}]` });
      await expect(await waitForEventCard(custPage, flagship.name)).toContainText('Symphony Arena');
      await expect(await waitForEventCard(custPage, techConf.name)).toContainText(/\b19\b/);
      await expect(custPage.getByText(draftSports.name)).toHaveCount(0);
    } finally {
      await adminCtx.close();
      await custCtx.close();
    }
  });

  test('T4-04: Multi-buyer conference simulation across 3 tracks, cancellation recovery, seat top-up, and ledger audit', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const tag = uniqueTag();

    const keynoteRes = await api.createEvent(
      adminToken,
      buildEventPayload({
        name: `E2E Conf Keynote [${tag}]`,
        venue: `Main Auditorium-${tag}`,
        category: 'Technology',
        startsAt: futureIso(5 * 86_400_000),
        ticketPrice: 50,
        seatsAvailable: 10,
      }),
    );
    const workshopRes = await api.createEvent(
      adminToken,
      buildEventPayload({
        name: `E2E Conf Workshop [${tag}]`,
        venue: `Lab Room B-${tag}`,
        category: 'Technology',
        startsAt: futureIso(6 * 86_400_000),
        ticketPrice: 80,
        seatsAvailable: 3,
      }),
    );
    const vipRes = await api.createEvent(
      adminToken,
      buildEventPayload({
        name: `E2E Conf VIP Dinner [${tag}]`,
        venue: `Sky Lounge-${tag}`,
        category: 'Networking',
        startsAt: futureIso(7 * 86_400_000),
        ticketPrice: 150,
        seatsAvailable: 2,
      }),
    );
    expect(keynoteRes.status).toBe(201);
    expect(workshopRes.status).toBe(201);
    expect(vipRes.status).toBe(201);

    const keynote = keynoteRes.body.event as EventDto;
    const workshop = workshopRes.body.event as EventDto;
    const vip = vipRes.body.event as EventDto;
    tracker.trackEvent(keynote.id);
    tracker.trackEvent(workshop.id);
    tracker.trackEvent(vip.id);

    const buyers = await Promise.all(
      [1, 2, 3, 4].map((n) => api.registerAndLogin(uniqueEmail(`conf_b${n}`), 'Password123!')),
    );

    // Buyers filter by venue/price/date
    const searchRes = await api.searchEvents(buyers[0].token, {
      venue: `Lab Room B-${tag}`,
      maxPrice: 100,
    });
    expect((searchRes.body.events ?? []).map((e) => e.id)).toEqual([workshop.id]);

    // Bookings across tracks
    const b0Key = await api.bookTickets(buyers[0].token, keynote.id, 4);
    const b1Work = await api.bookTickets(buyers[1].token, workshop.id, 3); // Workshop sold out
    const b2Vip = await api.bookTickets(buyers[2].token, vip.id, 2); // VIP sold out
    expect(b0Key.status).toBe(201);
    expect(b1Work.status).toBe(201);
    expect(b2Vip.status).toBe(201);

    // Buyer 3 fails on sold-out Workshop & VIP
    expect((await api.bookTickets(buyers[3].token, workshop.id, 1)).status).toBe(409);
    expect((await api.bookTickets(buyers[3].token, vip.id, 1)).status).toBe(409);

    // Buyer 1 cancels Workshop -> frees 3 seats; Buyer 3 books 2 Workshop seats
    expect((await api.cancelBooking(buyers[1].token, b1Work.body.booking!.id)).status).toBe(200);
    const b3Work = await api.bookTickets(buyers[3].token, workshop.id, 2);
    expect(b3Work.status).toBe(201);

    // Admin raises Keynote price (snapshot check) and adds 2 seats to VIP Dinner
    expect((await api.updateEvent(adminToken, keynote.id, { ticketPrice: 95 })).status).toBe(200);
    expect((await api.addSeats(adminToken, vip.id, 2)).status).toBe(200);

    // Buyer 3 books newly added 2 VIP seats
    const b3Vip = await api.bookTickets(buyers[3].token, vip.id, 2);
    expect(b3Vip.status).toBe(201);

    // Final ledger reconciliation
    const b0Ledger = await api.getMyBookings(buyers[0].token);
    expect(b0Ledger.body.bookings?.[0]?.totalPrice).toBe(200); // 4 * $50 snapshot

    const b3Ledger = await api.getMyBookings(buyers[3].token);
    expect(b3Ledger.body.bookings?.length).toBe(2);
    const b3Total = (b3Ledger.body.bookings ?? []).reduce((s, b) => s + b.totalPrice, 0);
    expect(b3Total).toBe(2 * 80 + 2 * 150);

    const finalCatalog = await api.searchEvents(adminToken, { name: `[${tag}]` });
    const byId = new Map((finalCatalog.body.events ?? []).map((e) => [e.id, e]));
    expect(byId.get(keynote.id)?.seatsAvailable).toBe(6);
    expect(byId.get(workshop.id)?.seatsAvailable).toBe(1);
    expect(byId.get(vip.id)?.seatsAvailable).toBe(0);
  });

  test('T4-05: Bargain hunter filters <= $50, books 3, cancels, re-filters, and re-books 2', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const tag = uniqueTag();

    const bargain = buildEventPayload({
      name: `E2E BargainDeal [${tag}]`,
      ticketPrice: 40,
      seatsAvailable: 10,
    });
    const pricey = buildEventPayload({
      name: `E2E LuxuryPass [${tag}]`,
      ticketPrice: 120,
      seatsAvailable: 10,
    });
    const r1 = await api.createEvent(adminToken, bargain);
    const r2 = await api.createEvent(adminToken, pricey);
    expect(r1.status).toBe(201);
    expect(r2.status).toBe(201);
    tracker.trackEvent(r1.body.event?.id);
    tracker.trackEvent(r2.body.event?.id);

    const email = uniqueEmail('bargain');
    await api.register({ email, password: 'Password123!' });
    await loginViaUi(page, { email, password: 'Password123!' });

    await searchEventsViaUi(page, { name: `[${tag}]`, maxPrice: 50 });
    await waitForEventCard(page, bargain.name);
    await expect(page.getByText(pricey.name)).toHaveCount(0);

    await bookTicketsViaUi(page, bargain.name, 3);
    await expect(await waitForEventCard(page, bargain.name)).toContainText(/\b7\b/, {
      timeout: 8_000,
    });

    await navigateTo(page, 'My Bookings');
    const cancelled = await cancelBookingViaUi(page, bargain.name);
    await expect(cancelled).toContainText(/cancelled/i, { timeout: 8_000 });

    await navigateTo(page, 'Events');
    await clearFiltersViaUi(page);
    await searchEventsViaUi(page, { name: `[${tag}]`, maxPrice: 50 });
    await expect(await waitForEventCard(page, bargain.name)).toContainText(/\b10\b/);

    await bookTicketsViaUi(page, bargain.name, 2);
    await navigateTo(page, 'My Bookings');

    const cancelledCard = await getBookingCard(page, bargain.name, /cancelled/i);
    const confirmedCard = await getBookingCard(page, bargain.name, /confirmed/i);
    await expect(cancelledCard).toContainText(/\b3\b/);
    await expect(confirmedCard).toContainText(/\b2\b/);
  });

  test('T4-06: Transient 503 network recovery -> book -> session reload recovery -> cancel cleanly', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('Transient503'),
      ticketPrice: 45,
      seatsAvailable: 8,
    });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    tracker.trackEvent(created.body.event?.id);

    const email = uniqueEmail('t406');
    await api.register({ email, password: 'Password123!' });

    let transientFail = true;
    await page.route('**/api/events*', async (route) => {
      if (transientFail && route.request().method() === 'GET') {
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            error: { code: 'SERVICE_UNAVAILABLE', message: 'Database unavailable' },
          }),
        });
      } else {
        await route.continue();
      }
    });

    await loginViaUi(page, { email, password: 'Password123!' });
    await expectErrorFeedback(page, /unavailable|error|failed|retry/i);

    transientFail = false;
    const retryBtn = page.getByRole('button', { name: /retry|try again|reload/i }).first();
    await expect(retryBtn).toBeVisible();
    await retryBtn.click();

    await searchEventsViaUi(page, { name: payload.name });
    await bookTicketsViaUi(page, payload.name, 2);
    await expect(await waitForEventCard(page, payload.name)).toContainText(/\b6\b/, {
      timeout: 8_000,
    });

    await page.reload();
    await navigateTo(page, 'My Bookings');
    const cancelled = await cancelBookingViaUi(page, payload.name);
    await expect(cancelled).toContainText(/cancelled/i, { timeout: 8_000 });

    await navigateTo(page, 'Events');
    await searchEventsViaUi(page, { name: payload.name });
    await expect(await waitForEventCard(page, payload.name)).toContainText(/\b8\b/);
    await expect(getBookButton(await waitForEventCard(page, payload.name))).toBeEnabled();
  });
});
