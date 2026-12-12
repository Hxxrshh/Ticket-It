import { expect, test } from '@playwright/test';
import { ApiClient, EventDto, assertErrorEnvelope } from '../helpers/api-client';
import { ADMIN_EMAIL, ADMIN_PASSWORD, E2E_WEB_URL } from '../helpers/env';
import {
  CleanupTracker,
  buildEventPayload,
  createAndBookBeforeStart,
  futureIso,
  uniqueEmail,
  uniqueEventCode,
  uniqueEventName,
  uniqueTag,
  waitUntilTargetMs,
} from '../helpers/test-data';
import {
  addSeatsViaUi,
  bookTicketsViaUi,
  cancelBookingViaUi,
  createEventViaUi,
  deleteEventViaUi,
  editEventViaUi,
  expectAuthenticatedShell,
  expectErrorFeedback,
  fillAndSubmitLogin,
  fillAndSubmitRegister,
  getBookButton,
  getBookingCard,
  getCancelButton,
  loginViaUi,
  navigateTo,
  searchEventsViaUi,
  waitForEventCard,
} from '../helpers/ui';

test.describe('Tier 3 — Cross-Feature Pairwise Combinations', () => {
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

  test('T3-01: Register -> Login -> Search -> Book 2 -> Verify My Bookings & Seats -> Cancel -> Re-book 1', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('T3Journey'),
      ticketPrice: 40,
      seatsAvailable: 10,
    });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    tracker.trackEvent(created.body.event?.id);

    const email = uniqueEmail('t301');
    const password = 'Password123!';

    await page.goto(`${E2E_WEB_URL}/register`);
    await fillAndSubmitRegister(page, { name: 'Journey User', email, password });
    await expect(page).not.toHaveURL(/\/register/i, { timeout: 10_000 });

    if (/\/login/i.test(page.url())) {
      await fillAndSubmitLogin(page, { email, password });
    }
    await expectAuthenticatedShell(page);

    await searchEventsViaUi(page, { name: payload.name });
    await bookTicketsViaUi(page, payload.name, 2);

    const cardAfterBook = await waitForEventCard(page, payload.name);
    await expect(cardAfterBook).toContainText(/\b8\b/, { timeout: 8_000 });

    await navigateTo(page, 'My Bookings');
    const bookedCard = await getBookingCard(page, payload.name, /confirmed/i);
    await expect(bookedCard).toContainText(/\b2\b/);
    await expect(bookedCard).toContainText(/80/);

    const cancelledCard = await cancelBookingViaUi(page, payload.name, /confirmed/i);
    await expect(cancelledCard).toContainText(/cancelled/i, { timeout: 8_000 });

    await navigateTo(page, 'Events');
    await searchEventsViaUi(page, { name: payload.name });
    const cardAfterCancel = await waitForEventCard(page, payload.name);
    await expect(cardAfterCancel).toContainText(/\b10\b/);

    await bookTicketsViaUi(page, payload.name, 1);
    const cardAfterRebook = await waitForEventCard(page, payload.name);
    await expect(cardAfterRebook).toContainText(/\b9\b/, { timeout: 8_000 });
  });

  test('T3-02: Admin creates ($45, 5 seats) -> Customer books 2 -> Admin updates price ($75) & adds 10 seats -> Snapshot preserved & customer books 4 at $75', async ({
    browser,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('SnapshotAddSeats'),
      ticketPrice: 45,
      seatsAvailable: 5,
    });

    const custEmail = uniqueEmail('t302_cust');
    await api.register({ email: custEmail, password: 'Password123!' });

    const adminCtx = await browser.newContext();
    const custCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    const custPage = await custCtx.newPage();

    try {
      await loginViaUi(adminPage, { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
      await navigateTo(adminPage, 'Admin');
      await createEventViaUi(adminPage, payload);
      await expect(adminPage.getByText(payload.name).first()).toBeVisible({ timeout: 8_000 });

      const findRes = await api.searchEvents(adminToken, { name: payload.name });
      const created = (findRes.body.events ?? []).find((e) => e.eventCode === payload.eventCode);
      expect(created).toBeTruthy();
      tracker.trackEvent(created?.id);

      await loginViaUi(custPage, { email: custEmail, password: 'Password123!' });
      await searchEventsViaUi(custPage, { name: payload.name });
      await bookTicketsViaUi(custPage, payload.name, 2);

      // Admin updates price to $75 and adds 10 seats (3 -> 13)
      await editEventViaUi(adminPage, payload.name, { ticketPrice: 75 });
      await expect(await waitForEventCard(adminPage, payload.name)).toContainText(/75/, {
        timeout: 8_000,
      });
      await addSeatsViaUi(adminPage, payload.name, 10);
      await expect(await waitForEventCard(adminPage, payload.name)).toContainText(/\b13\b/, {
        timeout: 8_000,
      });

      // Customer checks snapshot $90 in My Bookings
      await navigateTo(custPage, 'My Bookings');
      const oldBooking = await getBookingCard(custPage, payload.name);
      await expect(oldBooking).toContainText(/90/);

      // Customer sees $75 and 13 seats on Dashboard and books 4 ($300)
      await navigateTo(custPage, 'Events');
      await searchEventsViaUi(custPage, { name: payload.name });
      const card = await waitForEventCard(custPage, payload.name);
      await expect(card).toContainText(/75/);
      await expect(card).toContainText(/\b13\b/);

      await bookTicketsViaUi(custPage, payload.name, 4);
      await navigateTo(custPage, 'My Bookings');
      const secondBooking = await getBookingCard(custPage, payload.name, /300/);
      await expect(secondBooking).toContainText(/300/);
    } finally {
      await adminCtx.close();
      await custCtx.close();
    }
  });

  test('T3-03: Delete blocked by confirmed booking AND remains blocked after cancellation (ON DELETE RESTRICT)', async ({
    browser,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('DeleteRestrict'),
      seatsAvailable: 5,
    });
    const custEmail = uniqueEmail('t303_cust');
    await api.register({ email: custEmail, password: 'Password123!' });

    const adminCtx = await browser.newContext();
    const custCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    const custPage = await custCtx.newPage();

    try {
      await loginViaUi(adminPage, { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
      await navigateTo(adminPage, 'Admin');
      await createEventViaUi(adminPage, payload);
      await expect(adminPage.getByText(payload.name).first()).toBeVisible({ timeout: 8_000 });

      const findRes = await api.searchEvents(adminToken, { name: payload.name });
      tracker.trackEvent((findRes.body.events ?? [])[0]?.id);

      await loginViaUi(custPage, { email: custEmail, password: 'Password123!' });
      await searchEventsViaUi(custPage, { name: payload.name });
      await bookTicketsViaUi(custPage, payload.name, 1);

      // Admin tries Delete while confirmed booking exists
      await deleteEventViaUi(adminPage, payload.name);
      await expectErrorFeedback(adminPage, /booking|cannot delete|conflict|restricted/i);
      await waitForEventCard(adminPage, payload.name);

      // Customer cancels booking
      await navigateTo(custPage, 'My Bookings');
      const cancelled = await cancelBookingViaUi(custPage, payload.name);
      await expect(cancelled).toContainText(/cancelled/i, { timeout: 8_000 });

      // Admin retries Delete -> still blocked because audit record remains
      await deleteEventViaUi(adminPage, payload.name);
      await expectErrorFeedback(adminPage, /booking|cannot delete|conflict|restricted/i);
      await waitForEventCard(adminPage, payload.name);
    } finally {
      await adminCtx.close();
      await custCtx.close();
    }
  });

  test('T3-04: Admin edits event price above maxPrice filter -> event drops out of customer filtered view', async ({
    browser,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const tag = uniqueTag();
    const target = buildEventPayload({
      name: `E2E FilterDrop [${tag}]`,
      category: 'Music',
      ticketPrice: 40,
    });
    const other = buildEventPayload({
      name: `E2E FilterKeep [${tag}]`,
      category: 'Music',
      ticketPrice: 30,
    });
    const r1 = await api.createEvent(adminToken, target);
    const r2 = await api.createEvent(adminToken, other);
    expect(r1.status).toBe(201);
    expect(r2.status).toBe(201);
    tracker.trackEvent(r1.body.event?.id);
    tracker.trackEvent(r2.body.event?.id);

    const custEmail = uniqueEmail('t304');
    await api.register({ email: custEmail, password: 'Password123!' });

    const adminCtx = await browser.newContext();
    const custCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    const custPage = await custCtx.newPage();

    try {
      await loginViaUi(custPage, { email: custEmail, password: 'Password123!' });
      await searchEventsViaUi(custPage, { name: `[${tag}]`, category: 'Music', maxPrice: 50 });
      await waitForEventCard(custPage, target.name);
      await waitForEventCard(custPage, other.name);

      await loginViaUi(adminPage, { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
      await navigateTo(adminPage, 'Admin');
      await editEventViaUi(adminPage, target.name, { ticketPrice: 120 });
      await expect(await waitForEventCard(adminPage, target.name)).toContainText(/120/, {
        timeout: 8_000,
      });

      await custPage.reload();
      await searchEventsViaUi(custPage, { name: `[${tag}]`, category: 'Music', maxPrice: 50 });
      await waitForEventCard(custPage, other.name);
      await expect(custPage.getByText(target.name)).toHaveCount(0);
    } finally {
      await adminCtx.close();
      await custCtx.close();
    }
  });

  test('T3-05: Sold-out event revived via Admin Add Seats enables Customer B to book', async ({
    browser,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('SoldOutToRevived'),
      seatsAvailable: 2,
    });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    tracker.trackEvent(created.body.event?.id);

    const custA = await api.registerAndLogin(uniqueEmail('t305A'), 'Password123!');
    const emailB = uniqueEmail('t305B');
    await api.register({ email: emailB, password: 'Password123!' });

    expect((await api.bookTickets(custA.token, (created.body.event as EventDto).id, 2)).status).toBe(
      201,
    );

    const custCtx = await browser.newContext();
    const adminCtx = await browser.newContext();
    const custPage = await custCtx.newPage();
    const adminPage = await adminCtx.newPage();

    try {
      await loginViaUi(custPage, { email: emailB, password: 'Password123!' });
      await searchEventsViaUi(custPage, { name: payload.name });
      const soldCard = await waitForEventCard(custPage, payload.name);
      await expect(getBookButton(soldCard)).toBeDisabled();

      await loginViaUi(adminPage, { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
      await navigateTo(adminPage, 'Admin');
      await addSeatsViaUi(adminPage, payload.name, 5);
      await expect(await waitForEventCard(adminPage, payload.name)).toContainText(/\b5\b/, {
        timeout: 8_000,
      });

      await custPage.reload();
      await searchEventsViaUi(custPage, { name: payload.name });
      const revivedCard = await waitForEventCard(custPage, payload.name);
      await expect(revivedCard).toContainText(/\b5\b/);
      await expect(getBookButton(revivedCard)).toBeEnabled();

      await bookTicketsViaUi(custPage, payload.name, 3);
      await expect(await waitForEventCard(custPage, payload.name)).toContainText(/\b2\b/, {
        timeout: 8_000,
      });
    } finally {
      await custCtx.close();
      await adminCtx.close();
    }
  });

  test('T3-06: Customer A cancels sold-out booking freeing seats for Customer B to book', async ({
    browser,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('CancelFreesForB'),
      seatsAvailable: 2,
    });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    tracker.trackEvent(created.body.event?.id);

    const emailA = uniqueEmail('t306A');
    const custA = await api.registerAndLogin(emailA, 'Password123!');
    const emailB = uniqueEmail('t306B');
    await api.register({ email: emailB, password: 'Password123!' });

    expect((await api.bookTickets(custA.token, (created.body.event as EventDto).id, 2)).status).toBe(
      201,
    );

    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();

    try {
      await loginViaUi(pageB, { email: emailB, password: 'Password123!' });
      await searchEventsViaUi(pageB, { name: payload.name });
      await expect(getBookButton(await waitForEventCard(pageB, payload.name))).toBeDisabled();

      await loginViaUi(pageA, { email: emailA, password: 'Password123!' });
      await navigateTo(pageA, 'My Bookings');
      const cancelled = await cancelBookingViaUi(pageA, payload.name);
      await expect(cancelled).toContainText(/cancelled/i, { timeout: 8_000 });

      await pageB.reload();
      await searchEventsViaUi(pageB, { name: payload.name });
      const freedCard = await waitForEventCard(pageB, payload.name);
      await expect(freedCard).toContainText(/\b2\b/);
      await bookTicketsViaUi(pageB, payload.name, 2);
      await expect(getBookButton(await waitForEventCard(pageB, payload.name))).toBeDisabled({
        timeout: 8_000,
      });
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });

  test('T3-07: Cross-user booking isolation and ownership enforcement (403) before owner cancels', async ({
    browser,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('OwnerOnlyT307'),
      seatsAvailable: 6,
    });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const emailA = uniqueEmail('t307A');
    const custA = await api.registerAndLogin(emailA, 'Password123!');
    const emailB = uniqueEmail('t307B');
    const custB = await api.registerAndLogin(emailB, 'Password123!');

    const booked = await api.bookTickets(custA.token, event.id, 2);
    expect(booked.status).toBe(201);
    const bookingId = booked.body.booking!.id;

    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();

    try {
      await loginViaUi(pageB, { email: emailB, password: 'Password123!' });
      await navigateTo(pageB, 'My Bookings');
      await expect(pageB.getByText(payload.name)).toHaveCount(0);

      const badCancel = await api.cancelBooking(custB.token, bookingId);
      expect(badCancel.status).toBe(403);
      assertErrorEnvelope(badCancel.body, 'BOOKING_FORBIDDEN');

      await loginViaUi(pageA, { email: emailA, password: 'Password123!' });
      await navigateTo(pageA, 'My Bookings');
      const cancelled = await cancelBookingViaUi(pageA, payload.name);
      await expect(cancelled).toContainText(/cancelled/i, { timeout: 8_000 });
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });

  test('T3-08: Pre-start booking transitions across startsAt boundary (upcoming -> expired/non-cancellable)', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const email = uniqueEmail('t308');
    const { token } = await api.registerAndLogin(email, 'Password123!');

    const { event, booking, startsAtMs, serverDate } = await createAndBookBeforeStart(
      api,
      adminToken,
      token,
      tracker,
      { name: uniqueEventName('ExpiryTransition'), seatsAvailable: 5 },
      1,
    );

    await waitUntilTargetMs(startsAtMs, 700, serverDate);

    // Excluded from upcoming list
    const listRes = await api.listEvents(token, { page: 1, pageSize: 100 });
    expect((listRes.body.events ?? []).some((e) => e.id === event.id)).toBe(false);

    // New booking rejected
    const rebookRes = await api.bookTickets(token, event.id, 1);
    expect(rebookRes.status).toBe(409);
    assertErrorEnvelope(rebookRes.body, 'EVENT_ALREADY_STARTED');

    // Cancel rejected
    const cancelRes = await api.cancelBooking(token, booking.id);
    expect(cancelRes.status).toBe(409);
    assertErrorEnvelope(cancelRes.body, 'EVENT_ALREADY_STARTED');

    // My Bookings shows confirmed with Cancel disabled/hidden
    await loginViaUi(page, { email, password: 'Password123!' });
    await navigateTo(page, 'My Bookings');
    const card = await getBookingCard(page, event.name);
    await expect(card).toContainText(/confirmed/i);
    const btn = getCancelButton(card);
    if ((await btn.count()) > 0) {
      await expect(btn.first()).toBeDisabled();
    }
  });

  test('T3-09: Admin code conflict recovery and renamed event search sync', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const evA = buildEventPayload({
      eventCode: uniqueEventCode('T309A'),
      name: uniqueEventName('OldNameT309'),
    });
    const evB = buildEventPayload({
      eventCode: uniqueEventCode('T309B'),
      name: uniqueEventName('OtherT309'),
    });

    const rA = await api.createEvent(adminToken, evA);
    const rB = await api.createEvent(adminToken, evB);
    expect(rA.status).toBe(201);
    expect(rB.status).toBe(201);
    tracker.trackEvent(rA.body.event?.id);
    tracker.trackEvent(rB.body.event?.id);

    const newCode = uniqueEventCode('T309NEW');
    const newName = uniqueEventName('RenamedT309');

    await loginViaUi(page, { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    await navigateTo(page, 'Admin');
    await editEventViaUi(page, evA.name, { eventCode: evB.eventCode });
    await expectErrorFeedback(page, /code|duplicate|already|exist|conflict/i);

    // Recover by updating to unique code and new name
    await page.reload();
    await editEventViaUi(page, evA.name, { eventCode: newCode, name: newName });
    await expect(page.getByText(newName).first()).toBeVisible({ timeout: 8_000 });

    await navigateTo(page, 'Events');
    await searchEventsViaUi(page, { name: evA.name });
    await expect(page.getByText(evA.name)).toHaveCount(0);

    await searchEventsViaUi(page, { name: newName });
    await waitForEventCard(page, newName);
  });

  test('T3-10: Customer RBAC denial + parallel Admin creation + Customer immediate discovery & booking', async ({
    browser,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('ParallelAdminCust'),
      seatsAvailable: 8,
    });

    const custEmail = uniqueEmail('t310');
    const custPassword = 'Password123!';

    const custCtx = await browser.newContext();
    const adminCtx = await browser.newContext();
    const custPage = await custCtx.newPage();
    const adminPage = await adminCtx.newPage();

    try {
      await custPage.goto(`${E2E_WEB_URL}/register`);
      await fillAndSubmitRegister(custPage, {
        name: 'T310 Customer',
        email: custEmail,
        password: custPassword,
      });
      await expect(custPage).not.toHaveURL(/\/register/i, { timeout: 10_000 });
      if (/\/login/i.test(custPage.url())) {
        await fillAndSubmitLogin(custPage, { email: custEmail, password: custPassword });
      }
      await expectAuthenticatedShell(custPage);

      await custPage.goto(`${E2E_WEB_URL}/admin`);
      await expect(
        custPage.getByRole('button', { name: /create event|new event|add event/i }),
      ).toHaveCount(0);

      await loginViaUi(adminPage, { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
      await navigateTo(adminPage, 'Admin');
      await createEventViaUi(adminPage, payload);
      await expect(adminPage.getByText(payload.name).first()).toBeVisible({ timeout: 8_000 });

      const findRes = await api.searchEvents(adminToken, { name: payload.name });
      tracker.trackEvent((findRes.body.events ?? [])[0]?.id);

      await navigateTo(custPage, 'Events');
      await searchEventsViaUi(custPage, { name: payload.name });
      await bookTicketsViaUi(custPage, payload.name, 1);
      await expect(await waitForEventCard(custPage, payload.name)).toContainText(/\b7\b/, {
        timeout: 8_000,
      });
    } finally {
      await custCtx.close();
      await adminCtx.close();
    }
  });

  test('T3-11: Multi-category 15-event catalog -> filter by category & price -> book 2 -> seats update', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const tag = uniqueTag();
    const categories = ['Music', 'Technology', 'Sports'];
    let targetEventName = '';

    for (let i = 0; i < 15; i += 1) {
      const cat = categories[i % categories.length];
      const price = 20 + (i % 5) * 25;
      const p = buildEventPayload({
        name: `E2E Catalog${i} [${tag}]`,
        category: cat,
        ticketPrice: price,
        seatsAvailable: 12,
        startsAt: futureIso((i + 1) * 86_400_000),
      });
      if (cat === 'Technology' && price === 45 && !targetEventName) {
        targetEventName = p.name;
      }
      const res = await api.createEvent(adminToken, p);
      expect(res.status).toBe(201);
      tracker.trackEvent(res.body.event?.id);
    }

    expect(targetEventName).not.toBe('');

    const email = uniqueEmail('t311');
    await api.register({ email, password: 'Password123!' });
    await loginViaUi(page, { email, password: 'Password123!' });

    await searchEventsViaUi(page, {
      name: `[${tag}]`,
      category: 'Technology',
      minPrice: 40,
      maxPrice: 50,
    });
    await waitForEventCard(page, targetEventName);
    await bookTicketsViaUi(page, targetEventName, 2);

    const updated = await waitForEventCard(page, targetEventName);
    await expect(updated).toContainText(/\b10\b/, { timeout: 8_000 });
  });

  test('T3-12: Full booking and cancellation persistence across hard browser reloads', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('ReloadPersistence'),
      seatsAvailable: 9,
      ticketPrice: 35,
    });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    tracker.trackEvent(created.body.event?.id);

    const email = uniqueEmail('t312');
    await api.register({ email, password: 'Password123!' });
    await loginViaUi(page, { email, password: 'Password123!' });

    await searchEventsViaUi(page, { name: payload.name });
    await bookTicketsViaUi(page, payload.name, 2);
    await expect(await waitForEventCard(page, payload.name)).toContainText(/\b7\b/, {
      timeout: 8_000,
    });

    await page.reload();
    await navigateTo(page, 'My Bookings');
    const cancelled = await cancelBookingViaUi(page, payload.name);
    await expect(cancelled).toContainText(/cancelled/i, { timeout: 8_000 });

    await page.reload();
    await expect(await getBookingCard(page, payload.name)).toContainText(/cancelled/i);

    await navigateTo(page, 'Events');
    await searchEventsViaUi(page, { name: payload.name });
    await expect(await waitForEventCard(page, payload.name)).toContainText(/\b9\b/);
  });
});
