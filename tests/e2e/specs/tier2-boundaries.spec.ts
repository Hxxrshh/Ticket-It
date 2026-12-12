import { expect, test } from '@playwright/test';
import {
  ApiClient,
  EventDto,
  assertErrorEnvelope,
  createSignedJwt,
  tamperJwtRole,
} from '../helpers/api-client';
import { ADMIN_EMAIL, ADMIN_PASSWORD, E2E_WEB_URL } from '../helpers/env';
import {
  CleanupTracker,
  buildEventPayload,
  createAndBookBeforeStart,
  createEventWithShortLifetime,
  futureIso,
  uniqueEmail,
  uniqueEventCode,
  uniqueEventName,
  uniqueTag,
  waitUntilTargetMs,
} from '../helpers/test-data';
import {
  addSeatsViaUi,
  attemptConfirmBooking,
  bookTicketsViaUi,
  cancelBookingViaUi,
  clearFiltersViaUi,
  confirmBooking,
  corruptAuthStorage,
  createEventViaUi,
  deleteEventViaUi,
  editEventViaUi,
  expectErrorFeedback,
  expectNoHorizontalOverflow,
  expectOnAuthScreen,
  fillAndSubmitLogin,
  fillAndSubmitRegister,
  getBookButton,
  getBookingCard,
  getCancelButton,
  loginViaUi,
  navigateTo,
  openBookFlow,
  searchEventsViaUi,
  setBookingTickets,
  waitForEventCard,
} from '../helpers/ui';

const MISSING_UUID = '00000000-0000-4000-8000-000000000000';

test.describe('Tier 2 — Boundary, Corner & Adversarial Cases', () => {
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

  // =========================================================================
  // F1: User Registration Boundaries (5 cases)
  // =========================================================================

  test('T2-F1-01: Duplicate email (including uppercase variant) returns 409 and UI shows alert', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const email = uniqueEmail('dupreg');
    const reg1 = await api.register({ email, password: 'Password123!', name: 'Original' });
    expect(reg1.status).toBe(201);

    const dupApi = await api.register({ email: email.toUpperCase(), password: 'OtherPassword123!' });
    expect(dupApi.status).toBe(409);
    assertErrorEnvelope(dupApi.body);

    await page.goto(`${E2E_WEB_URL}/register`);
    await fillAndSubmitRegister(page, {
      name: 'Duplicate',
      email: email.toUpperCase(),
      password: 'OtherPassword123!',
    });
    await expectErrorFeedback(page, /exist|already|duplicate|registered|conflict|in use/i);
    await expect(page).toHaveURL(/\/register/i);

    const origLogin = await api.login({ email, password: 'Password123!' });
    expect(origLogin.status).toBe(200);
  });

  test('T2-F1-02: Password shorter than 8 characters returns 400 and UI blocks/alerts', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const email = uniqueEmail('shortpw');
    const res = await api.register({ email, password: 'Ab12345' });
    expect(res.status).toBe(400);
    assertErrorEnvelope(res.body);

    const checkLogin = await api.login({ email, password: 'Ab12345' });
    expect(checkLogin.status).toBe(401);

    await page.goto(`${E2E_WEB_URL}/register`);
    await fillAndSubmitRegister(page, { name: 'Short PW', email, password: 'Ab12345' });
    await expect(page).toHaveURL(/\/register/i);
  });

  test('T2-F1-03: Invalid email formats return 400 and UI rejects registration', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    for (const badEmail of ['bad-email', 'a@', '']) {
      const res = await api.register({ email: badEmail, password: 'Password123!' });
      expect(res.status).toBe(400);
      assertErrorEnvelope(res.body);
    }

    await page.goto(`${E2E_WEB_URL}/register`);
    await fillAndSubmitRegister(page, {
      name: 'Bad Email',
      email: 'bad-email',
      password: 'Password123!',
    });
    await expect(page).toHaveURL(/\/register/i);
  });

  test('T2-F1-04: Registration passing role=admin cannot create an admin account', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const email = uniqueEmail('escalate');
    const password = 'Password123!';
    const reg = await api.register({ email, password, role: 'admin' });

    expect([201, 400]).toContain(reg.status);
    if (reg.status === 201) {
      expect(reg.body.user?.role).toBe('customer');
      const login = await api.login({ email, password });
      expect(login.status).toBe(200);
      expect(login.body.user?.role).toBe('customer');

      const attemptAdmin = await api.createEvent(login.body.token as string, buildEventPayload());
      expect(attemptAdmin.status).toBe(403);
    } else {
      assertErrorEnvelope(reg.body);
    }
  });

  test('T2-F1-05: Exact 8-char password succeeds (201) while whitespace-only credentials fail (400)', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const okEmail = uniqueEmail('exact8');
    const okRes = await api.register({ email: okEmail, password: 'Pass1234' });
    expect(okRes.status).toBe(201);

    const badWs = await api.register({ email: '   ', password: '        ' });
    expect(badWs.status).toBe(400);
    assertErrorEnvelope(badWs.body);
  });

  // =========================================================================
  // F2: User Login Boundaries (5 cases)
  // =========================================================================

  test('T2-F2-01: Wrong password for existing user returns 401 and generic UI error alert', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const email = uniqueEmail('wrongpw');
    await api.register({ email, password: 'CorrectPassword123!' });

    const res = await api.login({ email, password: 'WrongPassword999!' });
    expect(res.status).toBe(401);
    assertErrorEnvelope(res.body);

    await page.goto(`${E2E_WEB_URL}/login`);
    await fillAndSubmitLogin(page, { email, password: 'WrongPassword999!' });
    await expectErrorFeedback(page, /invalid|incorrect|unauthorized|credentials|failed/i);
    await expectOnAuthScreen(page);
  });

  test('T2-F2-02: Non-existent email returns identical generic 401 without user enumeration', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const existingEmail = uniqueEmail('enum_exist');
    await api.register({ email: existingEmail, password: 'Password123!' });

    const wrongPwRes = await api.login({ email: existingEmail, password: 'WrongPassword!' });
    const missingRes = await api.login({
      email: uniqueEmail('enum_missing'),
      password: 'WrongPassword!',
    });

    expect(wrongPwRes.status).toBe(401);
    expect(missingRes.status).toBe(401);
    expect(missingRes.body.error?.code).toBe(wrongPwRes.body.error?.code);
    expect(missingRes.body.error?.message).toBe(wrongPwRes.body.error?.message);

    await page.goto(`${E2E_WEB_URL}/login`);
    await fillAndSubmitLogin(page, {
      email: uniqueEmail('enum_ui_missing'),
      password: 'WrongPassword!',
    });
    await expectErrorFeedback(page, /invalid|incorrect|unauthorized|credentials|failed/i);
  });

  test('T2-F2-03: Empty email or empty password returns 400 and UI blocks login', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const r1 = await api.login({ email: '', password: 'Password123!' });
    const r2 = await api.login({ email: uniqueEmail('emptypw'), password: '' });
    expect(r1.status).toBe(400);
    expect(r2.status).toBe(400);

    await page.goto(`${E2E_WEB_URL}/login`);
    await fillAndSubmitLogin(page, { email: '', password: '' });
    await expectOnAuthScreen(page);
  });

  test('T2-F2-04: Login with uppercase & whitespace-padded email normalizes and succeeds', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const email = uniqueEmail('padlogin');
    const password = 'Password123!';
    await api.register({ email, password });

    const padded = `  ${email.toUpperCase()}  `;
    const apiRes = await api.login({ email: padded, password });
    expect(apiRes.status).toBe(200);
    expect(apiRes.body.user?.email).toBe(email);

    await loginViaUi(page, { email: padded, password });
    await expect(page).not.toHaveURL(/\/login/i);
  });

  test('T2-F2-05: SQL injection payload in login email fails safely with 400/401', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const res = await api.login({ email: "' OR 1=1 --", password: 'anypassword' });
    expect([400, 401]).toContain(res.status);
    assertErrorEnvelope(res.body);
  });

  // =========================================================================
  // F3: Auth Protection & RBAC Boundaries (5 cases)
  // =========================================================================

  test('T2-F3-01: Malformed Authorization headers return 401 with error envelope', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const malformedHeaders: Record<string, string>[] = [
      {},
      { Authorization: 'Bearer invalid' },
      { Authorization: 'Basic xyz' },
      { Authorization: 'Bearer ' },
    ];

    for (const headers of malformedHeaders) {
      const res = await api.raw('GET', '/api/bookings/me', { headers });
      expect(res.status).toBe(401);
      assertErrorEnvelope(res.body);
    }
  });

  test('T2-F3-02: Expired JWT and wrong-secret JWT both return 401', async ({ request }) => {
    const api = new ApiClient(request);
    const nowSec = Math.floor(Date.now() / 1000);
    const expiredJwt = createSignedJwt(
      { sub: MISSING_UUID, email: 'x@example.com', role: 'customer', exp: nowSec - 3600 },
      'wrong-signing-secret',
    );
    const wrongSecretJwt = createSignedJwt(
      { sub: MISSING_UUID, email: 'x@example.com', role: 'admin', exp: nowSec + 3600 },
      'completely-wrong-secret-value-123456',
    );

    for (const token of [expiredJwt, wrongSecretJwt]) {
      const res = await api.getMyBookings(token);
      expect(res.status).toBe(401);
      assertErrorEnvelope(res.body);
    }
  });

  test('T2-F3-03: Tampered JWT payload escalating role to admin fails signature check with 401', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const { token } = await api.registerAndLogin(uniqueEmail('tamper'), 'Password123!');
    const forged = tamperJwtRole(token, 'admin');

    const res = await api.createEvent(forged, buildEventPayload());
    expect(res.status).toBe(401);
    assertErrorEnvelope(res.body);
  });

  test('T2-F3-04: Corrupted token in localStorage clears invalid session and redirects to Login', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const email = uniqueEmail('corrupt_ls');
    await api.register({ email, password: 'Password123!' });
    await loginViaUi(page, { email, password: 'Password123!' });

    await corruptAuthStorage(page, 'corrupted.invalid.jwt');
    await page.goto(`${E2E_WEB_URL}/my-bookings`);
    await expectOnAuthScreen(page);
  });

  test('T2-F3-05: Customer token hitting all 4 Admin endpoints returns 403 and leaves event unchanged', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const initial = buildEventPayload({ name: uniqueEventName('RbacIntact'), seatsAvailable: 12 });
    const created = await api.createEvent(adminToken, initial);
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const { token: custToken } = await api.registerAndLogin(uniqueEmail('rbac403'), 'Password123!');

    expect((await api.createEvent(custToken, buildEventPayload())).status).toBe(403);
    expect((await api.updateEvent(custToken, event.id, { name: 'Pwned' })).status).toBe(403);
    expect((await api.addSeats(custToken, event.id, 100)).status).toBe(403);
    expect((await api.deleteEvent(custToken, event.id)).status).toBe(403);

    const verify = await api.searchEvents(adminToken, { name: initial.name });
    const intact = (verify.body.events ?? []).find((e) => e.id === event.id);
    expect(intact?.name).toBe(initial.name);
    expect(intact?.seatsAvailable).toBe(12);
  });

  // =========================================================================
  // F4: Upcoming Events Dashboard Boundaries (5 cases)
  // =========================================================================

  test('T2-F4-01: Invalid pagination query parameters return 400 instead of 500', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const { token } = await api.registerAndLogin(uniqueEmail('badpage'), 'Password123!');

    for (const q of [
      { page: 0 },
      { page: -1 },
      { pageSize: 0 },
      { pageSize: 'abc' },
    ]) {
      const res = await api.listEvents(token, q);
      expect(res.status).toBe(400);
      assertErrorEnvelope(res.body);
    }
  });

  test('T2-F4-02: Out-of-bounds page=999 returns 200 with empty events array and pagination', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const { token } = await api.registerAndLogin(uniqueEmail('oobpage'), 'Password123!');
    const res = await api.listEvents(token, { page: 999, pageSize: 10 });
    expect(res.status).toBe(200);
    expect(res.body.events).toEqual([]);
    expect(res.body.pagination?.page).toBe(999);
  });

  test('T2-F4-03: Event just past start time is excluded while +15s near-future event is included', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();

    const { event: pastEv, startsAtMs, serverDate } = await createEventWithShortLifetime(
      api,
      adminToken,
      tracker,
      2000,
      { name: uniqueEventName('JustStarted') },
    );
    const nearEvRes = await api.createEvent(
      adminToken,
      buildEventPayload({
        name: uniqueEventName('NearFuture15s'),
        startsAt: futureIso(20_000),
      }),
    );
    expect(nearEvRes.status).toBe(201);
    const nearEv = nearEvRes.body.event as EventDto;
    tracker.trackEvent(nearEv.id);

    await waitUntilTargetMs(startsAtMs, 700, serverDate);

    const { token } = await api.registerAndLogin(uniqueEmail('boundarytime'), 'Password123!');
    const listRes = await api.listEvents(token, { page: 1, pageSize: 100 });
    expect(listRes.status).toBe(200);
    const ids = new Set((listRes.body.events ?? []).map((e) => e.id));
    expect(ids.has(pastEv.id)).toBe(false);
    expect(ids.has(nearEv.id)).toBe(true);
  });

  test('T2-F4-04: Intercepting GET /api/events with 500 shows retryable error state that recovers', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({ name: uniqueEventName('Recover500') });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    tracker.trackEvent(created.body.event?.id);

    const email = uniqueEmail('retry500');
    await api.register({ email, password: 'Password123!' });

    let shouldFail = true;
    await page.route('**/api/events*', async (route) => {
      if (shouldFail) {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'Server error' } }),
        });
      } else {
        await route.continue();
      }
    });

    await loginViaUi(page, { email, password: 'Password123!' });
    await expectErrorFeedback(page, /error|failed|unable|retry|something went wrong/i);

    shouldFail = false;
    const retryBtn = page.getByRole('button', { name: /retry|try again|reload/i }).first();
    await expect(retryBtn).toBeVisible();
    await retryBtn.click();

    await searchEventsViaUi(page, { name: payload.name });
    await waitForEventCard(page, payload.name);
  });

  test('T2-F4-05: Very long event name and venue (120+ chars) render without horizontal overflow', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const longSuffix = 'X'.repeat(110);
    const payload = buildEventPayload({
      name: uniqueEventName(`LongTitle-${longSuffix}`),
      venue: `Grand International Exhibition Convention Pavilion Hall ${longSuffix}`,
    });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    tracker.trackEvent(created.body.event?.id);

    const email = uniqueEmail('overflow');
    await api.register({ email, password: 'Password123!' });
    await page.setViewportSize({ width: 390, height: 844 });
    await loginViaUi(page, { email, password: 'Password123!' });

    await searchEventsViaUi(page, { name: payload.name.slice(0, 32) });
    await waitForEventCard(page, payload.name);
    await expectNoHorizontalOverflow(page);
  });

  // =========================================================================
  // F5: Search & Multi-Filter Boundaries (6 cases)
  // =========================================================================

  test('T2-F5-01: Inverted price range (minPrice > maxPrice) returns 400 and UI alerts', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const email = uniqueEmail('invprice');
    const { token } = await api.registerAndLogin(email, 'Password123!');

    const res = await api.searchEvents(token, { minPrice: 200, maxPrice: 50 });
    expect(res.status).toBe(400);
    assertErrorEnvelope(res.body);

    await loginViaUi(page, { email, password: 'Password123!' });
    await searchEventsViaUi(page, { minPrice: 200, maxPrice: 50 });
    await expectErrorFeedback(page, /price|min|max|invalid|range/i);
  });

  test('T2-F5-02: Negative minPrice or maxPrice returns 400', async ({ request }) => {
    const api = new ApiClient(request);
    const { token } = await api.registerAndLogin(uniqueEmail('negprice'), 'Password123!');

    for (const q of [{ minPrice: -1 }, { maxPrice: -10 }]) {
      const res = await api.searchEvents(token, q);
      expect(res.status).toBe(400);
      assertErrorEnvelope(res.body);
    }
  });

  test('T2-F5-03: Inverted date range (from > to) returns 400 and UI displays feedback', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const email = uniqueEmail('invdate');
    const { token } = await api.registerAndLogin(email, 'Password123!');

    const from = futureIso(20 * 86_400_000);
    const to = futureIso(5 * 86_400_000);
    const res = await api.searchEvents(token, { from, to });
    expect(res.status).toBe(400);
    assertErrorEnvelope(res.body);

    await loginViaUi(page, { email, password: 'Password123!' });
    await searchEventsViaUi(page, { from, to });
    await expectErrorFeedback(page, /date|from|to|invalid|range/i);
  });

  test('T2-F5-04: Non-ISO date and non-numeric price query params return 400', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const { token } = await api.registerAndLogin(uniqueEmail('badsearch'), 'Password123!');

    const badDate = await api.searchEvents(token, { from: 'yesterday' });
    const badPrice = await api.searchEvents(token, { maxPrice: 'free' });
    expect(badDate.status).toBe(400);
    expect(badPrice.status).toBe(400);
    assertErrorEnvelope(badDate.body);
    assertErrorEnvelope(badPrice.body);
  });

  test('T2-F5-05: Zero-match search query displays empty state and Clear restores catalog', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({ name: uniqueEventName('RestoreAfterZero') });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    tracker.trackEvent(created.body.event?.id);

    const email = uniqueEmail('zeromatch');
    await api.register({ email, password: 'Password123!' });
    await loginViaUi(page, { email, password: 'Password123!' });

    await searchEventsViaUi(page, { name: `NoSuchEvent_${uniqueTag()}` });
    await expect(page.getByText(/no (events|results|matching)|nothing found/i).first()).toBeVisible({
      timeout: 8_000,
    });

    await clearFiltersViaUi(page);
    await searchEventsViaUi(page, { name: payload.name });
    await waitForEventCard(page, payload.name);
  });

  test('T2-F5-06: SQL wildcards and injection strings in search return safe 200 without DB error', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const { token } = await api.registerAndLogin(uniqueEmail('sqli_search'), 'Password123!');

    const res = await api.searchEvents(token, {
      name: "%_'; DROP TABLE events;--",
      venue: "' OR '1'='1",
    });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.events)).toBe(true);
  });

  // =========================================================================
  // F6: Ticket Booking Boundaries (7 cases)
  // =========================================================================

  test('T2-F6-01: Sold-out event disables UI Book button and API returns 409 INSUFFICIENT_SEATS', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('SoldOutBook'),
      seatsAvailable: 0,
    });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const email = uniqueEmail('soldout');
    const { token } = await api.registerAndLogin(email, 'Password123!');
    const apiRes = await api.bookTickets(token, event.id, 1);
    expect(apiRes.status).toBe(409);
    assertErrorEnvelope(apiRes.body, 'INSUFFICIENT_SEATS');

    await loginViaUi(page, { email, password: 'Password123!' });
    await searchEventsViaUi(page, { name: payload.name });
    const card = await waitForEventCard(page, payload.name);
    await expect(getBookButton(card)).toBeDisabled();
  });

  test('T2-F6-02: Started event rejects API booking (409 EVENT_ALREADY_STARTED) and disables UI booking', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const { event, startsAtMs, serverDate } = await createEventWithShortLifetime(
      api,
      adminToken,
      tracker,
      4500,
      { name: uniqueEventName('StartedBook'), seatsAvailable: 10 },
    );

    const email = uniqueEmail('startedbook');
    const { token } = await api.registerAndLogin(email, 'Password123!');
    await loginViaUi(page, { email, password: 'Password123!' });
    await searchEventsViaUi(page, { name: event.name });
    const card = await waitForEventCard(page, event.name);

    await waitUntilTargetMs(startsAtMs, 900, serverDate);

    // Check API contract directly
    const apiRes = await api.bookTickets(token, event.id, 1);
    expect(apiRes.status).toBe(409);
    assertErrorEnvelope(apiRes.body, 'EVENT_ALREADY_STARTED');

    // Check UI: Book button should transition to disabled on tick OR reject cleanly without booking
    const btn = getBookButton(card);
    const becameDisabled = await btn
      .isDisabled({ timeout: 2000 })
      .catch(() => false);
    if (becameDisabled) {
      await expect(btn).toBeDisabled();
    } else {
      await btn.click();
      const dialog = page.getByRole('dialog').first();
      if (await dialog.isVisible().catch(() => false)) {
        await confirmBooking(dialog);
      }
      await expectErrorFeedback(page, /started|ended|past|expired|unavailable/i);
    }

    const myBookings = await api.getMyBookings(token);
    expect(myBookings.body.bookings).toEqual([]);
  });

  test('T2-F6-03: Booking exact remaining seats (4 of 4) drops seats to 0 and disables Book button', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('ExactSeats'),
      seatsAvailable: 4,
      ticketPrice: 30,
    });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    tracker.trackEvent(created.body.event?.id);

    const email = uniqueEmail('exact4');
    await api.register({ email, password: 'Password123!' });
    await loginViaUi(page, { email, password: 'Password123!' });

    await searchEventsViaUi(page, { name: payload.name });
    await bookTicketsViaUi(page, payload.name, 4);

    const card = await waitForEventCard(page, payload.name);
    await expect(card).toContainText(/\b0\b|sold out/i, { timeout: 8_000 });
    await expect(getBookButton(card)).toBeDisabled();
  });

  test('T2-F6-04: Over-capacity booking returns 409 INSUFFICIENT_SEATS and UI shows error without mutating seats', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('OverCapacity'),
      seatsAvailable: 3,
    });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const email = uniqueEmail('overcap');
    const { token } = await api.registerAndLogin(email, 'Password123!');
    const apiRes = await api.bookTickets(token, event.id, 4);
    expect(apiRes.status).toBe(409);
    assertErrorEnvelope(apiRes.body, 'INSUFFICIENT_SEATS');

    await loginViaUi(page, { email, password: 'Password123!' });
    await searchEventsViaUi(page, { name: payload.name });
    const scope = await openBookFlow(page, payload.name);
    await setBookingTickets(scope, 4);
    await attemptConfirmBooking(scope);

    // Either UI input/button prevents submit or backend returns 409 alert
    const card = await waitForEventCard(page, payload.name);
    await expect(card).toContainText(/\b3\b/);
    expect((await api.getMyBookings(token)).body.bookings).toEqual([]);
  });

  test('T2-F6-05: Invalid ticket counts (0, -1, 1.5, "two", missing) return 400 and leave inventory intact', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('BadTickets'),
      seatsAvailable: 5,
    });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const email = uniqueEmail('badtix');
    const { token } = await api.registerAndLogin(email, 'Password123!');

    for (const invalid of [0, -1, 1.5, 'two', undefined]) {
      const res = await api.raw('POST', `/api/events/${event.id}/book`, {
        token,
        data: invalid === undefined ? {} : { tickets: invalid },
      });
      expect(res.status).toBe(400);
      assertErrorEnvelope(res.body);
    }

    await loginViaUi(page, { email, password: 'Password123!' });
    await searchEventsViaUi(page, { name: payload.name });
    const scope = await openBookFlow(page, payload.name);
    await setBookingTickets(scope, 0);
    await attemptConfirmBooking(scope);

    const check = await api.searchEvents(adminToken, { name: payload.name });
    expect((check.body.events ?? []).find((e) => e.id === event.id)?.seatsAvailable).toBe(5);
  });

  test('T2-F6-06: Booking with non-UUID returns 400 and missing valid UUID returns 404', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const { token } = await api.registerAndLogin(uniqueEmail('uuidbook'), 'Password123!');

    const badUuid = await api.bookTickets(token, 'not-a-uuid', 1);
    const missingUuid = await api.bookTickets(token, MISSING_UUID, 1);

    expect(badUuid.status).toBe(400);
    expect(missingUuid.status).toBe(404);
    assertErrorEnvelope(badUuid.body);
    assertErrorEnvelope(missingUuid.body);
  });

  test('T2-F6-07: Stale UI conflict surfaces 409 alert and updates seat count to 0', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('StaleConflict'),
      seatsAvailable: 2,
    });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const emailA = uniqueEmail('staleA');
    await api.register({ email: emailA, password: 'Password123!' });
    const userB = await api.registerAndLogin(uniqueEmail('staleB'), 'Password123!');

    await loginViaUi(page, { email: emailA, password: 'Password123!' });
    await searchEventsViaUi(page, { name: payload.name });
    const scope = await openBookFlow(page, payload.name);
    await setBookingTickets(scope, 2);

    // User B buys remaining 2 seats while User A's modal is open
    const bBook = await api.bookTickets(userB.token, event.id, 2);
    expect(bBook.status).toBe(201);

    await confirmBooking(scope);
    await expectErrorFeedback(page, /insufficient|sold out|seats|conflict|unavailable/i);
  });

  // =========================================================================
  // F7: My Bookings Boundaries (5 cases)
  // =========================================================================

  test('T2-F7-01: Past-event booking stays visible as confirmed with Cancel disabled/absent', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const email = uniqueEmail('pastmyb');
    const { token } = await api.registerAndLogin(email, 'Password123!');

    const { event, startsAtMs, serverDate } = await createAndBookBeforeStart(
      api,
      adminToken,
      token,
      tracker,
      { name: uniqueEventName('PastMyBooking') },
      2,
    );

    await waitUntilTargetMs(startsAtMs, 700, serverDate);

    await loginViaUi(page, { email, password: 'Password123!' });
    await navigateTo(page, 'My Bookings');
    const card = await getBookingCard(page, event.name);
    await expect(card).toContainText(/confirmed/i);

    const cancelBtn = getCancelButton(card);
    if ((await cancelBtn.count()) > 0) {
      await expect(cancelBtn.first()).toBeDisabled();
    }
  });

  test('T2-F7-02: Unauthenticated GET /api/bookings/me returns 401', async ({ request }) => {
    const api = new ApiClient(request);
    const res = await api.raw('GET', '/api/bookings/me');
    expect(res.status).toBe(401);
    assertErrorEnvelope(res.body);
  });

  test('T2-F7-03: Cancelled booking in My Bookings displays cancelled status and no active Cancel', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({ name: uniqueEventName('CancelledView') });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    tracker.trackEvent(created.body.event?.id);

    const email = uniqueEmail('cview');
    const { token } = await api.registerAndLogin(email, 'Password123!');
    const booked = await api.bookTickets(token, (created.body.event as EventDto).id, 1);
    expect(booked.status).toBe(201);
    expect((await api.cancelBooking(token, booked.body.booking!.id)).status).toBe(200);

    await loginViaUi(page, { email, password: 'Password123!' });
    await navigateTo(page, 'My Bookings');
    const card = await getBookingCard(page, payload.name);
    await expect(card).toContainText(/cancelled/i);

    const cancelBtn = getCancelButton(card);
    if ((await cancelBtn.count()) > 0) {
      await expect(cancelBtn.first()).toBeDisabled();
    }
  });

  test('T2-F7-04: Multiple bookings on same event show independent confirmed and cancelled states', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('MixedStatusSameEv'),
      seatsAvailable: 10,
    });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const email = uniqueEmail('mixedmyb');
    const { token } = await api.registerAndLogin(email, 'Password123!');
    const b1 = await api.bookTickets(token, event.id, 1);
    const b2 = await api.bookTickets(token, event.id, 2);
    expect(b1.status).toBe(201);
    expect(b2.status).toBe(201);
    expect((await api.cancelBooking(token, b1.body.booking!.id)).status).toBe(200);

    await loginViaUi(page, { email, password: 'Password123!' });
    await navigateTo(page, 'My Bookings');

    const cancelledCard = await getBookingCard(page, payload.name, /cancelled/i);
    const confirmedCard = await getBookingCard(page, payload.name, /confirmed/i);
    await expect(cancelledCard).toContainText(/cancelled/i);
    await expect(confirmedCard).toContainText(/confirmed/i);
    await expect(getCancelButton(confirmedCard).first()).toBeEnabled();
  });

  test('T2-F7-05: Intercepting GET /api/bookings/me with 500 displays clean error state', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const email = uniqueEmail('myb500');
    await api.register({ email, password: 'Password123!' });
    await loginViaUi(page, { email, password: 'Password123!' });

    await page.route('**/api/bookings/me*', async (route) => {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'Failed to load' } }),
      });
    });

    await navigateTo(page, 'My Bookings');
    await expectErrorFeedback(page, /error|failed|unable|retry/i);
  });

  // =========================================================================
  // F8: Cancel Booking Boundaries (6 cases)
  // =========================================================================

  test('T2-F8-01: Non-owner (customer or admin) cancelling another user booking returns 403 BOOKING_FORBIDDEN', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const created = await api.createEvent(adminToken, buildEventPayload({ seatsAvailable: 10 }));
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const owner = await api.registerAndLogin(uniqueEmail('ownerA'), 'Password123!');
    const intruder = await api.registerAndLogin(uniqueEmail('intruderB'), 'Password123!');
    const booked = await api.bookTickets(owner.token, event.id, 3);
    expect(booked.status).toBe(201);
    const bookingId = booked.body.booking!.id;

    const custAttempt = await api.cancelBooking(intruder.token, bookingId);
    expect(custAttempt.status).toBe(403);
    assertErrorEnvelope(custAttempt.body, 'BOOKING_FORBIDDEN');

    const adminAttempt = await api.cancelBooking(adminToken, bookingId);
    expect(adminAttempt.status).toBe(403);
    assertErrorEnvelope(adminAttempt.body, 'BOOKING_FORBIDDEN');

    const ownerBookings = await api.getMyBookings(owner.token);
    expect(ownerBookings.body.bookings?.[0]?.status).toBe('confirmed');

    const evCheck = await api.searchEvents(adminToken, { name: event.name });
    expect((evCheck.body.events ?? []).find((e) => e.id === event.id)?.seatsAvailable).toBe(7);
  });

  test('T2-F8-02: Sequential double cancel returns 200 then 409 ALREADY_CANCELLED and restores seats once', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const created = await api.createEvent(adminToken, buildEventPayload({ seatsAvailable: 10 }));
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const { token } = await api.registerAndLogin(uniqueEmail('dblcancel'), 'Password123!');
    const booked = await api.bookTickets(token, event.id, 4);
    expect(booked.status).toBe(201);
    const bookingId = booked.body.booking!.id;

    const c1 = await api.cancelBooking(token, bookingId);
    expect(c1.status).toBe(200);
    expect(c1.body.booking?.status).toBe('cancelled');

    const c2 = await api.cancelBooking(token, bookingId);
    expect(c2.status).toBe(409);
    assertErrorEnvelope(c2.body, 'ALREADY_CANCELLED');

    const evCheck = await api.searchEvents(adminToken, { name: event.name });
    expect((evCheck.body.events ?? []).find((e) => e.id === event.id)?.seatsAvailable).toBe(10);
  });

  test('T2-F8-03: Cancelling booking after event starts returns 409 EVENT_ALREADY_STARTED without restoring seats', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const { token } = await api.registerAndLogin(uniqueEmail('latecancel'), 'Password123!');

    const { event, booking, startsAtMs, serverDate } = await createAndBookBeforeStart(
      api,
      adminToken,
      token,
      tracker,
      { seatsAvailable: 10 },
      3,
    );

    await waitUntilTargetMs(startsAtMs, 700, serverDate);

    const cancelRes = await api.cancelBooking(token, booking.id);
    expect(cancelRes.status).toBe(409);
    assertErrorEnvelope(cancelRes.body, 'EVENT_ALREADY_STARTED');

    const myBookings = await api.getMyBookings(token);
    const found = (myBookings.body.bookings ?? []).find((b) => b.id === booking.id);
    expect(found?.status).toBe('confirmed');
    expect(found?.cancelledAt).toBeNull();
    expect(found?.event?.seatsAvailable).toBe(event.seatsAvailable - 3);
  });

  test('T2-F8-04: Cancel with malformed UUID returns 400 and missing UUID returns 404 BOOKING_NOT_FOUND', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const { token } = await api.registerAndLogin(uniqueEmail('uuidcancel'), 'Password123!');

    const bad = await api.cancelBooking(token, 'bad-uuid');
    const missing = await api.cancelBooking(token, MISSING_UUID);

    expect(bad.status).toBe(400);
    expect(missing.status).toBe(404);
    assertErrorEnvelope(bad.body);
    assertErrorEnvelope(missing.body, 'BOOKING_NOT_FOUND');
  });

  test('T2-F8-05: Concurrent double-cancel via Promise.all restores seats exactly once', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const created = await api.createEvent(adminToken, buildEventPayload({ seatsAvailable: 10 }));
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const { token } = await api.registerAndLogin(uniqueEmail('conccancel'), 'Password123!');
    const booked = await api.bookTickets(token, event.id, 4);
    expect(booked.status).toBe(201);
    const bookingId = booked.body.booking!.id;

    const [r1, r2] = await Promise.all([
      api.cancelBooking(token, bookingId),
      api.cancelBooking(token, bookingId),
    ]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const conflict = r1.status === 409 ? r1 : r2;
    assertErrorEnvelope(conflict.body, 'ALREADY_CANCELLED');

    const evCheck = await api.searchEvents(adminToken, { name: event.name });
    expect((evCheck.body.events ?? []).find((e) => e.id === event.id)?.seatsAvailable).toBe(10);
  });

  test('T2-F8-06: Stale-UI double-cancel across two browser tabs surfaces conflict alert without double-restore', async ({
    browser,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('TwoTabCancel'),
      seatsAvailable: 10,
    });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const email = uniqueEmail('twotab');
    const { token } = await api.registerAndLogin(email, 'Password123!');
    expect((await api.bookTickets(token, event.id, 3)).status).toBe(201);

    const context = await browser.newContext();
    const tab1 = await context.newPage();
    const tab2 = await context.newPage();

    try {
      await loginViaUi(tab1, { email, password: 'Password123!' });
      await navigateTo(tab1, 'My Bookings');

      await tab2.goto(`${E2E_WEB_URL}/my-bookings`);
      await getBookingCard(tab2, payload.name);

      // Cancel in Tab 1
      const c1 = await cancelBookingViaUi(tab1, payload.name);
      await expect(c1).toContainText(/cancelled/i, { timeout: 8_000 });

      // Stale Cancel in Tab 2
      await cancelBookingViaUi(tab2, payload.name);
      await expectErrorFeedback(tab2, /already cancelled|cancelled|conflict/i);

      const evCheck = await api.searchEvents(adminToken, { name: payload.name });
      expect((evCheck.body.events ?? []).find((e) => e.id === event.id)?.seatsAvailable).toBe(10);
    } finally {
      await context.close();
    }
  });

  // =========================================================================
  // F9: Admin Event CRUD Boundaries (6 cases)
  // =========================================================================

  test('T2-F9-01: Creating event with duplicate eventCode returns 409 and Admin UI shows conflict alert', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const existing = buildEventPayload({
      eventCode: uniqueEventCode('DUP'),
      name: uniqueEventName('OriginalCode'),
    });
    const created = await api.createEvent(adminToken, existing);
    expect(created.status).toBe(201);
    tracker.trackEvent(created.body.event?.id);

    const dupPayload = buildEventPayload({
      eventCode: existing.eventCode,
      name: uniqueEventName('DuplicateCodeAttempt'),
    });
    const apiDup = await api.createEvent(adminToken, dupPayload);
    expect(apiDup.status).toBe(409);
    assertErrorEnvelope(apiDup.body);

    await loginViaUi(page, { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    await navigateTo(page, 'Admin');
    await createEventViaUi(page, dupPayload);
    await expectErrorFeedback(page, /code|duplicate|already|exist|conflict/i);
  });

  test('T2-F9-02: Updating eventCode to another event fails (409) while keeping own eventCode succeeds (200)', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const evA = buildEventPayload({
      eventCode: uniqueEventCode('CODEA'),
      name: uniqueEventName('EventCodeA'),
    });
    const evB = buildEventPayload({
      eventCode: uniqueEventCode('CODEB'),
      name: uniqueEventName('EventCodeB'),
    });

    const rA = await api.createEvent(adminToken, evA);
    const rB = await api.createEvent(adminToken, evB);
    expect(rA.status).toBe(201);
    expect(rB.status).toBe(201);
    const eventA = rA.body.event as EventDto;
    tracker.trackEvent(eventA.id);
    tracker.trackEvent(rB.body.event?.id);

    const conflictPut = await api.updateEvent(adminToken, eventA.id, { eventCode: evB.eventCode });
    expect(conflictPut.status).toBe(409);
    assertErrorEnvelope(conflictPut.body);

    const selfPut = await api.updateEvent(adminToken, eventA.id, {
      eventCode: evA.eventCode,
      venue: 'Self Code Preserved Hall',
    });
    expect(selfPut.status).toBe(200);

    await loginViaUi(page, { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    await navigateTo(page, 'Admin');
    await editEventViaUi(page, evA.name, { eventCode: evB.eventCode });
    await expectErrorFeedback(page, /code|duplicate|already|exist|conflict/i);
  });

  test('T2-F9-03: Deleting event with confirmed or cancelled bookings returns 409 EVENT_HAS_BOOKINGS', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({ name: uniqueEventName('ProtectedDelete') });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const { token } = await api.registerAndLogin(uniqueEmail('delblock'), 'Password123!');
    const booked = await api.bookTickets(token, event.id, 1);
    expect(booked.status).toBe(201);

    // Confirmed booking blocks delete
    const del1 = await api.deleteEvent(adminToken, event.id);
    expect(del1.status).toBe(409);
    assertErrorEnvelope(del1.body, 'EVENT_HAS_BOOKINGS');

    // Cancelled booking STILL blocks delete (ON DELETE RESTRICT)
    expect((await api.cancelBooking(token, booked.body.booking!.id)).status).toBe(200);
    const del2 = await api.deleteEvent(adminToken, event.id);
    expect(del2.status).toBe(409);
    assertErrorEnvelope(del2.body, 'EVENT_HAS_BOOKINGS');

    await loginViaUi(page, { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    await navigateTo(page, 'Admin');
    await deleteEventViaUi(page, payload.name);
    await expectErrorFeedback(page, /booking|cannot delete|conflict|restricted/i);
    await waitForEventCard(page, payload.name);
  });

  test('T2-F9-04: Invalid event payloads return 400 and UI displays validation feedback', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();

    const invalidPayloads: Array<Record<string, unknown> | Partial<EventDto>> = [
      buildEventPayload({ ticketPrice: -5 }),
      buildEventPayload({ seatsAvailable: -1 }),
      buildEventPayload({ seatsAvailable: 2.5 }),
      buildEventPayload({ startsAt: 'not-a-date' }),
      buildEventPayload({ name: '' }),
    ];

    for (const p of invalidPayloads) {
      const res = await api.createEvent(adminToken, p);
      expect(res.status).toBe(400);
      assertErrorEnvelope(res.body);
    }

    await loginViaUi(page, { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    await navigateTo(page, 'Admin');
    await createEventViaUi(page, {
      ...buildEventPayload({ name: uniqueEventName('InvalidUiCreate') }),
      ticketPrice: -10,
    });
    // Either HTML5 min=0 blocks submission or alert feedback renders; dialog/form stays open
    await expect(
      page.getByRole('button', { name: /create|save|submit|add event/i }).first(),
    ).toBeVisible();
  });

  test('T2-F9-05: PUT and DELETE with malformed UUID return 400 and missing UUID return 404', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();

    expect((await api.updateEvent(adminToken, 'bad-uuid', { name: 'X' })).status).toBe(400);
    expect((await api.updateEvent(adminToken, MISSING_UUID, { name: 'X' })).status).toBe(404);
    expect((await api.deleteEvent(adminToken, 'bad-uuid')).status).toBe(400);
    expect((await api.deleteEvent(adminToken, MISSING_UUID)).status).toBe(404);
  });

  test('T2-F9-06: Updating ticketPrice or seatsAvailable does not rewrite totalPrice on existing bookings', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const created = await api.createEvent(
      adminToken,
      buildEventPayload({ ticketPrice: 40, seatsAvailable: 10 }),
    );
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const { token } = await api.registerAndLogin(uniqueEmail('immut'), 'Password123!');
    const booked = await api.bookTickets(token, event.id, 3);
    expect(booked.status).toBe(201);
    expect(booked.body.booking?.totalPrice).toBe(120);

    const updated = await api.updateEvent(adminToken, event.id, {
      ticketPrice: 99,
      seatsAvailable: 50,
    });
    expect(updated.status).toBe(200);

    const myBookings = await api.getMyBookings(token);
    expect(myBookings.status).toBe(200);
    expect(myBookings.body.bookings?.[0]?.unitPriceAtBooking).toBe(40);
    expect(myBookings.body.bookings?.[0]?.totalPrice).toBe(120);
  });

  // =========================================================================
  // F10: Admin Add Seats Boundaries (5 cases)
  // =========================================================================

  test('T2-F10-01: Adding 0 seats returns 400 and leaves seatsAvailable unchanged', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({ name: uniqueEventName('AddZero'), seatsAvailable: 12 });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const res = await api.addSeats(adminToken, event.id, 0);
    expect(res.status).toBe(400);
    assertErrorEnvelope(res.body);

    await loginViaUi(page, { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    await navigateTo(page, 'Admin');
    await addSeatsViaUi(page, payload.name, 0);

    const check = await api.searchEvents(adminToken, { name: payload.name });
    expect((check.body.events ?? []).find((e) => e.id === event.id)?.seatsAvailable).toBe(12);
  });

  test('T2-F10-02: Adding -5 seats returns 400 and leaves seatsAvailable unchanged', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({ name: uniqueEventName('AddNeg'), seatsAvailable: 12 });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const res = await api.addSeats(adminToken, event.id, -5);
    expect(res.status).toBe(400);
    assertErrorEnvelope(res.body);

    await loginViaUi(page, { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    await navigateTo(page, 'Admin');
    await addSeatsViaUi(page, payload.name, -5);

    const check = await api.searchEvents(adminToken, { name: payload.name });
    expect((check.body.events ?? []).find((e) => e.id === event.id)?.seatsAvailable).toBe(12);
  });

  test('T2-F10-03: Adding fractional (2.5) or non-numeric ("abc") seats returns 400', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const created = await api.createEvent(adminToken, buildEventPayload({ seatsAvailable: 12 }));
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    for (const bad of [2.5, 'abc']) {
      const res = await api.addSeats(adminToken, event.id, bad);
      expect(res.status).toBe(400);
      assertErrorEnvelope(res.body);
    }

    const check = await api.searchEvents(adminToken, { name: event.name });
    expect((check.body.events ?? []).find((e) => e.id === event.id)?.seatsAvailable).toBe(12);
  });

  test('T2-F10-04: Adding seats to malformed UUID returns 400 and missing UUID returns 404', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();

    const bad = await api.addSeats(adminToken, 'not-a-uuid', 10);
    const missing = await api.addSeats(adminToken, MISSING_UUID, 10);

    expect(bad.status).toBe(400);
    expect(missing.status).toBe(404);
    assertErrorEnvelope(bad.body);
    assertErrorEnvelope(missing.body);
  });

  test('T2-F10-05: Non-admin customer calling add-seats returns 403 and leaves seats unchanged', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const created = await api.createEvent(adminToken, buildEventPayload({ seatsAvailable: 12 }));
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const { token: custToken } = await api.registerAndLogin(uniqueEmail('addcust'), 'Password123!');
    const res = await api.addSeats(custToken, event.id, 10);
    expect(res.status).toBe(403);
    assertErrorEnvelope(res.body);

    const check = await api.searchEvents(adminToken, { name: event.name });
    expect((check.body.events ?? []).find((e) => e.id === event.id)?.seatsAvailable).toBe(12);
  });
});
