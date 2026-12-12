import { expect, test } from '@playwright/test';
import {
  ApiClient,
  EventDto,
  assertErrorEnvelope,
  decodeJwtPayload,
} from '../helpers/api-client';
import { ADMIN_EMAIL, ADMIN_PASSWORD, E2E_WEB_URL } from '../helpers/env';
import {
  CleanupTracker,
  buildEventPayload,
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
  bookTicketsViaUi,
  cancelBookingViaUi,
  clearFiltersViaUi,
  confirmBooking,
  createEventViaUi,
  deleteEventViaUi,
  editEventViaUi,
  expectAuthenticatedShell,
  expectOnAuthScreen,
  fillAndSubmitRegister,
  getBookButton,
  getBookingCard,
  getCancelButton,
  loginViaUi,
  logoutViaUi,
  navigateTo,
  openBookFlow,
  openMobileMenuIfPresent,
  searchEventsViaUi,
  setBookingTickets,
  waitForEventCard,
} from '../helpers/ui';

test.describe('Tier 1 — Feature Coverage (Happy Paths, Progressive Testability)', () => {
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
  // F1: User Registration (5 cases)
  // =========================================================================

  test('T1-F1-01: Register customer with name, unique email, and valid password via UI', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const email = uniqueEmail('reg');
    const password = 'ValidPassword123!';

    await page.goto(`${E2E_WEB_URL}/register`);
    await fillAndSubmitRegister(page, { name: 'Alice Customer', email, password });

    await expect(page).not.toHaveURL(/\/register/i, { timeout: 10_000 });

    const loginRes = await api.login({ email, password });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user?.email).toBe(email);
    expect(loginRes.body.user?.role).toBe('customer');
    expect((loginRes.body.user as unknown as Record<string, unknown>).password).toBeUndefined();
    expect((loginRes.body.user as unknown as Record<string, unknown>).passwordHash).toBeUndefined();
  });

  test('T1-F1-02: Register customer without optional name field via UI', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const email = uniqueEmail('noname');
    const password = 'ValidPassword123!';

    await page.goto(`${E2E_WEB_URL}/register`);
    await fillAndSubmitRegister(page, { email, password });

    await expect(page).not.toHaveURL(/\/register/i, { timeout: 10_000 });

    const loginRes = await api.login({ email, password });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user?.email).toBe(email);
    expect(loginRes.body.user?.role).toBe('customer');
  });

  test('T1-F1-03: Register with padded mixed-case email normalizes to lowercase', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const baseEmail = uniqueEmail('mixcase');
    const mixedEmail = `  ${baseEmail.toUpperCase()}  `;
    const password = 'ValidPassword123!';

    await page.goto(`${E2E_WEB_URL}/register`);
    await fillAndSubmitRegister(page, { name: 'Mixed Case', email: mixedEmail, password });

    await expect(page).not.toHaveURL(/\/register/i, { timeout: 10_000 });

    const loginRes = await api.login({ email: baseEmail.toLowerCase(), password });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user?.email).toBe(baseEmail.toLowerCase());
  });

  test('T1-F1-04: POST /api/auth/register returns 201 with safe customer user object', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const email = uniqueEmail('apireg');
    const res = await api.register({
      email,
      password: 'StrongPassword9!',
      name: 'API User',
    });

    expect(res.status).toBe(201);
    expect(res.body.user).toBeTruthy();
    expect(res.body.user?.id).toBeTruthy();
    expect(res.body.user?.email).toBe(email);
    expect(res.body.user?.name).toBe('API User');
    expect(res.body.user?.role).toBe('customer');
    expect(typeof res.body.user?.createdAt).toBe('string');

    const rawUser = res.body.user as unknown as Record<string, unknown>;
    expect(rawUser.password).toBeUndefined();
    expect(rawUser.passwordHash).toBeUndefined();
    expect(rawUser.password_hash).toBeUndefined();
  });

  test('T1-F1-05: Newly registered customer logs in and calls GET /api/events -> 200 OK', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const { token } = await api.registerAndLogin(uniqueEmail('regflow'), 'Password123!', 'Flow');
    const eventsRes = await api.listEvents(token);
    expect(eventsRes.status).toBe(200);
    expect(Array.isArray(eventsRes.body.events)).toBe(true);
    expect(eventsRes.body.pagination).toBeTruthy();
  });

  // =========================================================================
  // F2: User Login & Session Persistence (5 cases)
  // =========================================================================

  test('T1-F2-01: Customer logs in via UI and sees authenticated shell', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const email = uniqueEmail('loginui');
    const password = 'Password123!';
    await api.register({ email, password, name: 'Login UI User' });

    await loginViaUi(page, { email, password });
    await expect(page).not.toHaveURL(/\/login/i);
  });

  test('T1-F2-02: Admin logs in via UI and Admin navigation link becomes visible', async ({
    page,
  }) => {
    await loginViaUi(page, { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    const adminLink = page
      .getByRole('link', { name: /admin/i })
      .or(page.getByRole('button', { name: /admin/i }))
      .first();

    if (!(await adminLink.isVisible().catch(() => false))) {
      await openMobileMenuIfPresent(page);
    }
    await expect(adminLink).toBeVisible();
  });

  test('T1-F2-03: Customer login session persists across page.reload()', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const email = uniqueEmail('persist');
    const password = 'Password123!';
    await api.register({ email, password, name: 'Persist User' });

    await loginViaUi(page, { email, password });
    await page.reload();
    await expectAuthenticatedShell(page);
    await expect(page).not.toHaveURL(/\/login/i);
  });

  test('T1-F2-04: Logout clears auth state and blocks protected routes', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const email = uniqueEmail('logout');
    const password = 'Password123!';
    await api.register({ email, password, name: 'Logout User' });

    await loginViaUi(page, { email, password });
    await logoutViaUi(page);
    await expectOnAuthScreen(page);

    await page.goto(`${E2E_WEB_URL}/my-bookings`);
    await expectOnAuthScreen(page);
  });

  test('T1-F2-05: POST /api/auth/login returns 200 with signed JWT claims and safe user', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const email = uniqueEmail('apilogin');
    const password = 'Password123!';
    const reg = await api.register({ email, password, name: 'JWT User' });
    expect(reg.status).toBe(201);

    const res = await api.login({ email, password });
    expect(res.status).toBe(200);
    expect(typeof res.body.token).toBe('string');
    const claims = decodeJwtPayload(res.body.token as string);
    expect(claims.sub).toBe(reg.body.user?.id);
    expect(claims.email).toBe(email);
    expect(claims.role).toBe('customer');

    const rawUser = res.body.user as unknown as Record<string, unknown>;
    expect(rawUser.password).toBeUndefined();
    expect(rawUser.passwordHash).toBeUndefined();
  });

  // =========================================================================
  // F3: Auth Protection & Admin RBAC (5 cases)
  // =========================================================================

  test('T1-F3-01: Unauthenticated visits to protected UI routes redirect to Auth view', async ({
    page,
  }) => {
    for (const route of ['/my-bookings', '/admin']) {
      await page.goto(`${E2E_WEB_URL}${route}`);
      await expectOnAuthScreen(page);
      await expect(
        page.getByRole('button', { name: /create event|new event|add event/i }),
      ).toHaveCount(0);
    }

    await page.goto(`${E2E_WEB_URL}/events`);
    await expect(page).toHaveURL(/\/events/);
  });

  test('T1-F3-02: Logged-in customer cannot access Admin controls or /admin route', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const email = uniqueEmail('rbac_cust');
    const password = 'Password123!';
    await api.register({ email, password, name: 'Regular Customer' });

    await loginViaUi(page, { email, password });
    const adminNav = page
      .getByRole('link', { name: /admin/i })
      .or(page.getByRole('button', { name: /admin/i }));
    await expect(adminNav).toHaveCount(0);

    await page.goto(`${E2E_WEB_URL}/admin`);
    await expect(
      page.getByRole('button', { name: /create event|new event|add event/i }),
    ).toHaveCount(0);
  });

  test('T1-F3-03: Logged-in admin navigating to /admin sees Admin Dashboard and Create Event', async ({
    page,
  }) => {
    await loginViaUi(page, { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    await navigateTo(page, 'Admin');
    await expect(
      page.getByRole('button', { name: /create event|new event|add event/i }).first(),
    ).toBeVisible();
  });

  test('T1-F3-04: Unauthenticated API calls to protected endpoints return 401', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const created = await api.createEvent(adminToken, buildEventPayload());
    expect(created.status).toBe(201);
    const eventId = (created.body.event as EventDto).id;
    tracker.trackEvent(eventId);

    const publicChecks = [
      await api.raw('GET', '/api/events'),
      await api.raw('GET', '/api/events/search', { params: { name: 'E2E' } }),
      await api.raw('GET', `/api/events/${eventId}`),
      await api.raw('GET', `/api/events/${eventId}/seats`),
    ];
    for (const res of publicChecks) {
      expect(res.status).toBe(200);
    }

    const checks = [
      await api.raw('GET', '/api/bookings/me'),
      await api.raw('POST', `/api/events/${eventId}/book`, { data: { tickets: 1 } }),
      await api.raw('POST', `/api/bookings/${eventId}/cancel`),
      await api.raw('POST', '/api/bookings/holds', {
        data: { eventId, seatIds: [eventId], idempotencyKey: 'e2e-unauth-hold' },
      }),
      await api.raw('GET', '/api/admin/venues'),
    ];

    for (const res of checks) {
      expect(res.status).toBe(401);
      assertErrorEnvelope(res.body);
    }
  });

  test('T1-F3-05: Customer JWT calling Admin API endpoints returns 403 Forbidden', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const created = await api.createEvent(adminToken, buildEventPayload());
    expect(created.status).toBe(201);
    const eventId = (created.body.event as EventDto).id;
    tracker.trackEvent(eventId);

    const { token: custToken } = await api.registerAndLogin(
      uniqueEmail('nonadmin'),
      'Password123!',
    );

    const postRes = await api.createEvent(custToken, buildEventPayload());
    const putRes = await api.updateEvent(custToken, eventId, { name: 'Hacked' });
    const delRes = await api.deleteEvent(custToken, eventId);
    const addRes = await api.addSeats(custToken, eventId, 10);

    for (const res of [postRes, putRes, delRes, addRes]) {
      expect(res.status).toBe(403);
      assertErrorEnvelope(res.body);
    }
  });

  // =========================================================================
  // F4: Upcoming Events Dashboard (5 cases)
  // =========================================================================

  test('T1-F4-01: Customer dashboard renders seeded event details accurately', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('Jazz Night'),
      venue: 'Blue Note Hall',
      category: 'Music',
      ticketPrice: 65,
      seatsAvailable: 14,
    });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    tracker.trackEvent(created.body.event?.id);

    const custEmail = uniqueEmail('dash1');
    await api.register({ email: custEmail, password: 'Password123!' });
    await loginViaUi(page, { email: custEmail, password: 'Password123!' });

    await searchEventsViaUi(page, { name: payload.name });
    const card = await waitForEventCard(page, payload.name);
    await expect(card).toContainText('Blue Note Hall');
    await expect(card).toContainText('Music');
    await expect(card).toContainText(/65/);
    await expect(card).toContainText(/\b14\b/);
  });

  test('T1-F4-02: GET /api/events and Dashboard order upcoming events chronologically (startsAt ASC)', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const tag = uniqueTag();

    const ev10 = buildEventPayload({
      name: `E2E Order Late [${tag}]`,
      startsAt: futureIso(10 * 86_400_000),
    });
    const ev2 = buildEventPayload({
      name: `E2E Order Soon [${tag}]`,
      startsAt: futureIso(2 * 86_400_000),
    });
    const ev5 = buildEventPayload({
      name: `E2E Order Mid [${tag}]`,
      startsAt: futureIso(5 * 86_400_000),
    });

    for (const p of [ev10, ev2, ev5]) {
      const res = await api.createEvent(adminToken, p);
      expect(res.status).toBe(201);
      tracker.trackEvent(res.body.event?.id);
    }

    const { token: custToken } = await api.registerAndLogin(uniqueEmail('order'), 'Password123!');
    const listRes = await api.listEvents(custToken, { page: 1, pageSize: 50 });
    expect(listRes.status).toBe(200);
    const events = listRes.body.events ?? [];
    for (let i = 1; i < events.length; i += 1) {
      expect(Date.parse(events[i - 1].startsAt)).toBeLessThanOrEqual(Date.parse(events[i].startsAt));
    }

    const tagged = events.filter((e) => e.name.includes(`[${tag}]`));
    if (tagged.length === 3) {
      expect(tagged.map((e) => e.name)).toEqual([ev2.name, ev5.name, ev10.name]);
    }

    const uiEmail = uniqueEmail('orderui');
    await api.register({ email: uiEmail, password: 'Password123!' });
    await loginViaUi(page, { email: uiEmail, password: 'Password123!' });
    await searchEventsViaUi(page, { name: `[${tag}]` });
    await expect(page.getByText(ev2.name)).toBeVisible();
    await expect(page.getByText(ev5.name)).toBeVisible();
    await expect(page.getByText(ev10.name)).toBeVisible();
  });

  test('T1-F4-03: Past/started events are excluded from GET /api/events and Dashboard', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const { event: shortEv, startsAtMs, serverDate } = await createEventWithShortLifetime(
      api,
      adminToken,
      tracker,
      2500,
      { name: uniqueEventName('Expiring Soon') },
    );

    const futurePayload = buildEventPayload({
      name: uniqueEventName('Upcoming Future'),
      startsAt: futureIso(3 * 86_400_000),
    });
    const futureRes = await api.createEvent(adminToken, futurePayload);
    expect(futureRes.status).toBe(201);
    tracker.trackEvent(futureRes.body.event?.id);

    await waitUntilTargetMs(startsAtMs, 700, serverDate);

    const custEmail = uniqueEmail('exclpast');
    const { token: custToken } = await api.registerAndLogin(custEmail, 'Password123!');
    const searchRes = await api.searchEvents(custToken, { name: shortEv.name });
    expect(searchRes.status).toBe(200);
    // Upcoming GET /api/events must exclude started event
    const listRes = await api.listEvents(custToken, { page: 1, pageSize: 100 });
    expect(listRes.status).toBe(200);
    expect((listRes.body.events ?? []).some((e) => e.id === shortEv.id)).toBe(false);

    await loginViaUi(page, { email: custEmail, password: 'Password123!' });
    await expect(page.getByText(shortEv.name)).toHaveCount(0);
    await searchEventsViaUi(page, { name: futurePayload.name });
    await waitForEventCard(page, futurePayload.name);
  });

  test('T1-F4-04: Bounded pagination returns distinct pages and accurate metadata', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();

    for (let i = 0; i < 12; i += 1) {
      const res = await api.createEvent(
        adminToken,
        buildEventPayload({
          name: uniqueEventName(`PageItem ${i + 1}`),
          startsAt: futureIso((i + 1) * 86_400_000),
        }),
      );
      expect(res.status).toBe(201);
      tracker.trackEvent(res.body.event?.id);
    }

    const custEmail = uniqueEmail('paginate');
    const { token: custToken } = await api.registerAndLogin(custEmail, 'Password123!');

    const p1 = await api.listEvents(custToken, { page: 1, pageSize: 5 });
    const p2 = await api.listEvents(custToken, { page: 2, pageSize: 5 });
    expect(p1.status).toBe(200);
    expect(p2.status).toBe(200);
    expect(p1.body.events?.length).toBe(5);
    expect(p2.body.events?.length).toBe(5);
    expect(p1.body.pagination?.page).toBe(1);
    expect(p1.body.pagination?.pageSize).toBe(5);
    expect(p1.body.pagination?.total).toBeGreaterThanOrEqual(12);
    expect(p1.body.pagination?.totalPages).toBeGreaterThanOrEqual(3);

    const p1Ids = new Set((p1.body.events ?? []).map((e) => e.id));
    for (const ev of p2.body.events ?? []) {
      expect(p1Ids.has(ev.id)).toBe(false);
    }

    await loginViaUi(page, { email: custEmail, password: 'Password123!' });
    const nextBtn = page.getByRole('button', { name: /next/i }).first();
    if ((await nextBtn.count()) > 0 && (await nextBtn.isEnabled().catch(() => false))) {
      await nextBtn.click();
      await expect(page.getByRole('button', { name: /prev/i }).first()).toBeEnabled();
    }
  });

  test('T1-F4-05: Dashboard displays clean empty state when zero upcoming events exist', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const email = uniqueEmail('empty');
    await api.register({ email, password: 'Password123!' });

    await page.route('**/api/events*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          events: [],
          pagination: { page: 1, pageSize: 12, total: 0, totalPages: 0 },
        }),
      });
    });

    await loginViaUi(page, { email, password: 'Password123!' });
    await expect(page.getByText(/no (upcoming )?events|no results|nothing found/i).first()).toBeVisible({
      timeout: 8_000,
    });
  });

  // =========================================================================
  // F5: Search & Multi-Filter Controls (6 cases)
  // =========================================================================

  test('T1-F5-01: Partial case-insensitive name search filters events accurately', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const tag = uniqueTag();

    const target = buildEventPayload({ name: `E2E Symphony Gala [${tag}]` });
    const other1 = buildEventPayload({ name: `E2E Tech Summit [${tag}]` });
    const other2 = buildEventPayload({ name: `E2E Derby Match [${tag}]` });

    for (const p of [target, other1, other2]) {
      const r = await api.createEvent(adminToken, p);
      expect(r.status).toBe(201);
      tracker.trackEvent(r.body.event?.id);
    }

    const email = uniqueEmail('searchname');
    await api.register({ email, password: 'Password123!' });
    await loginViaUi(page, { email, password: 'Password123!' });

    await searchEventsViaUi(page, { name: `symphony gala [${tag}]` });
    await waitForEventCard(page, target.name);
    await expect(page.getByText(other1.name)).toHaveCount(0);
    await expect(page.getByText(other2.name)).toHaveCount(0);
  });

  test('T1-F5-02: Partial case-insensitive venue search filters events accurately', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const tag = uniqueTag();

    const target = buildEventPayload({
      name: `E2E VenueMatch [${tag}]`,
      venue: `Madison Square-${tag}`,
    });
    const other = buildEventPayload({
      name: `E2E VenueOther [${tag}]`,
      venue: `Wembley-${tag}`,
    });

    for (const p of [target, other]) {
      const r = await api.createEvent(adminToken, p);
      expect(r.status).toBe(201);
      tracker.trackEvent(r.body.event?.id);
    }

    const email = uniqueEmail('searchvenue');
    await api.register({ email, password: 'Password123!' });
    await loginViaUi(page, { email, password: 'Password123!' });

    await searchEventsViaUi(page, { venue: `madison square-${tag}` });
    await waitForEventCard(page, target.name);
    await expect(page.getByText(other.name)).toHaveCount(0);
  });

  test('T1-F5-03: Category filter isolates matching category events', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const tag = uniqueTag();

    const musicEv = buildEventPayload({
      name: `E2E CatMusic [${tag}]`,
      category: 'Music',
    });
    const sportsEv = buildEventPayload({
      name: `E2E CatSports [${tag}]`,
      category: 'Sports',
    });

    for (const p of [musicEv, sportsEv]) {
      const r = await api.createEvent(adminToken, p);
      expect(r.status).toBe(201);
      tracker.trackEvent(r.body.event?.id);
    }

    const email = uniqueEmail('searchcat');
    await api.register({ email, password: 'Password123!' });
    await loginViaUi(page, { email, password: 'Password123!' });

    await searchEventsViaUi(page, { name: `[${tag}]`, category: 'Music' });
    await waitForEventCard(page, musicEv.name);
    await expect(page.getByText(sportsEv.name)).toHaveCount(0);
  });

  test('T1-F5-04: Price range filter includes boundary prices (20, 50) and excludes 100', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const tag = uniqueTag();

    const p20 = buildEventPayload({ name: `E2E Price20 [${tag}]`, ticketPrice: 20 });
    const p50 = buildEventPayload({ name: `E2E Price50 [${tag}]`, ticketPrice: 50 });
    const p100 = buildEventPayload({ name: `E2E Price100 [${tag}]`, ticketPrice: 100 });

    for (const p of [p20, p50, p100]) {
      const r = await api.createEvent(adminToken, p);
      expect(r.status).toBe(201);
      tracker.trackEvent(r.body.event?.id);
    }

    const email = uniqueEmail('price');
    const { token } = await api.registerAndLogin(email, 'Password123!');
    const apiRes = await api.searchEvents(token, {
      name: `[${tag}]`,
      minPrice: 20,
      maxPrice: 50,
    });
    expect(apiRes.status).toBe(200);
    const names = (apiRes.body.events ?? []).map((e) => e.name);
    expect(names).toContain(p20.name);
    expect(names).toContain(p50.name);
    expect(names).not.toContain(p100.name);

    await loginViaUi(page, { email, password: 'Password123!' });
    await searchEventsViaUi(page, { name: `[${tag}]`, minPrice: 20, maxPrice: 50 });
    await waitForEventCard(page, p20.name);
    await waitForEventCard(page, p50.name);
    await expect(page.getByText(p100.name)).toHaveCount(0);
  });

  test('T1-F5-05: Date range (from/to) filter includes target window and excludes out-of-range events', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const tag = uniqueTag();

    const d3 = buildEventPayload({ name: `E2E Day3 [${tag}]`, startsAt: futureIso(3 * 86_400_000) });
    const d10 = buildEventPayload({
      name: `E2E Day10 [${tag}]`,
      startsAt: futureIso(10 * 86_400_000),
    });
    const d30 = buildEventPayload({
      name: `E2E Day30 [${tag}]`,
      startsAt: futureIso(30 * 86_400_000),
    });

    for (const p of [d3, d10, d30]) {
      const r = await api.createEvent(adminToken, p);
      expect(r.status).toBe(201);
      tracker.trackEvent(r.body.event?.id);
    }

    const fromIso = futureIso(7 * 86_400_000);
    const toIso = futureIso(15 * 86_400_000);

    const email = uniqueEmail('daterange');
    const { token } = await api.registerAndLogin(email, 'Password123!');
    const apiRes = await api.searchEvents(token, {
      name: `[${tag}]`,
      from: fromIso,
      to: toIso,
    });
    expect(apiRes.status).toBe(200);
    const names = (apiRes.body.events ?? []).map((e) => e.name);
    expect(names).toContain(d10.name);
    expect(names).not.toContain(d3.name);
    expect(names).not.toContain(d30.name);

    await loginViaUi(page, { email, password: 'Password123!' });
    await searchEventsViaUi(page, { name: `[${tag}]`, from: fromIso, to: toIso });
    await waitForEventCard(page, d10.name);
    await expect(page.getByText(d3.name)).toHaveCount(0);
    await expect(page.getByText(d30.name)).toHaveCount(0);
  });

  test('T1-F5-06: Combined filters narrow results and Clear/Reset restores catalog', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const tag = uniqueTag();

    const cheapMusic = buildEventPayload({
      name: `E2E CheapMusic [${tag}]`,
      category: 'Music',
      ticketPrice: 25,
    });
    const vipMusic = buildEventPayload({
      name: `E2E VipMusic [${tag}]`,
      category: 'Music',
      ticketPrice: 150,
    });

    for (const p of [cheapMusic, vipMusic]) {
      const r = await api.createEvent(adminToken, p);
      expect(r.status).toBe(201);
      tracker.trackEvent(r.body.event?.id);
    }

    const email = uniqueEmail('combofilter');
    await api.register({ email, password: 'Password123!' });
    await loginViaUi(page, { email, password: 'Password123!' });

    await searchEventsViaUi(page, { name: `[${tag}]`, category: 'Music', maxPrice: 50 });
    await waitForEventCard(page, cheapMusic.name);
    await expect(page.getByText(vipMusic.name)).toHaveCount(0);

    await clearFiltersViaUi(page);
    await searchEventsViaUi(page, { name: `[${tag}]` });
    await waitForEventCard(page, cheapMusic.name);
    await waitForEventCard(page, vipMusic.name);
  });

  // =========================================================================
  // F6: Ticket Booking (UI & Concurrency) (6 cases)
  // =========================================================================

  test('T1-F6-01: Book 1 ticket via UI shows live total and decrements seats', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('BookOne'),
      ticketPrice: 40,
      seatsAvailable: 10,
    });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    tracker.trackEvent(created.body.event?.id);

    const email = uniqueEmail('book1');
    await api.register({ email, password: 'Password123!' });
    await loginViaUi(page, { email, password: 'Password123!' });

    await searchEventsViaUi(page, { name: payload.name });
    const scope = await openBookFlow(page, payload.name);
    await setBookingTickets(scope, 1);
    await expect(scope).toContainText(/40/);
    await confirmBooking(scope);

    const card = await waitForEventCard(page, payload.name);
    await expect(card).toContainText(/\b9\b/);
  });

  test('T1-F6-02: Book 3 tickets via UI calculates live total and persists across reload', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('BookThree'),
      ticketPrice: 25.5,
      seatsAvailable: 10,
    });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    tracker.trackEvent(created.body.event?.id);

    const email = uniqueEmail('book3');
    await api.register({ email, password: 'Password123!' });
    await loginViaUi(page, { email, password: 'Password123!' });

    await searchEventsViaUi(page, { name: payload.name });
    const scope = await openBookFlow(page, payload.name);
    await setBookingTickets(scope, 3);
    await expect(scope).toContainText(/76\.50|76\.5/);
    await confirmBooking(scope);

    await page.reload();
    await searchEventsViaUi(page, { name: payload.name });
    const card = await waitForEventCard(page, payload.name);
    await expect(card).toContainText(/\b7\b/);
  });

  test('T1-F6-03: POST /api/events/:id/book returns 201 with price snapshot and confirmed status', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const created = await api.createEvent(
      adminToken,
      buildEventPayload({ ticketPrice: 30, seatsAvailable: 5 }),
    );
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const { token, user } = await api.registerAndLogin(uniqueEmail('bookapi'), 'Password123!');
    const bookRes = await api.bookTickets(token, event.id, 2);

    expect(bookRes.status).toBe(201);
    const booking = bookRes.body.booking!;
    expect(booking.userId).toBe(user.id);
    expect(booking.eventId).toBe(event.id);
    expect(booking.tickets).toBe(2);
    expect(booking.unitPriceAtBooking).toBe(30);
    expect(booking.totalPrice).toBe(60);
    expect(booking.status).toBe('confirmed');
    expect(booking.cancelledAt).toBeNull();
    expect(Date.parse(booking.bookedAt)).not.toBeNaN();
  });

  test('T1-F6-04: Same customer makes two separate bookings and seats accumulate downward', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('DoubleBuy'),
      seatsAvailable: 10,
      ticketPrice: 20,
    });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const email = uniqueEmail('doublebuy');
    const { token } = await api.registerAndLogin(email, 'Password123!');
    const b1 = await api.bookTickets(token, event.id, 2);
    expect(b1.status).toBe(201);

    await loginViaUi(page, { email, password: 'Password123!' });
    await searchEventsViaUi(page, { name: payload.name });
    await bookTicketsViaUi(page, payload.name, 1);

    const card = await waitForEventCard(page, payload.name);
    await expect(card).toContainText(/\b7\b/);

    const my = await api.getMyBookings(token);
    expect(my.status).toBe(200);
    expect(my.body.bookings?.length).toBe(2);
  });

  test('T1-F6-05: Booking tickets on a free event (ticketPrice: 0) succeeds with totalPrice 0', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('FreeEvent'),
      ticketPrice: 0,
      seatsAvailable: 5,
    });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const email = uniqueEmail('freebook');
    const { token } = await api.registerAndLogin(email, 'Password123!');
    const res = await api.bookTickets(token, event.id, 2);
    expect(res.status).toBe(201);
    expect(res.body.booking?.totalPrice).toBe(0);
    expect(res.body.booking?.unitPriceAtBooking).toBe(0);

    await loginViaUi(page, { email, password: 'Password123!' });
    await searchEventsViaUi(page, { name: payload.name });
    const card = await waitForEventCard(page, payload.name);
    await expect(card).toContainText(/\b3\b/);
  });

  test('T1-F6-06: 5 concurrent bookings for 1 ticket on 3-seat event produce zero oversell', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const created = await api.createEvent(
      adminToken,
      buildEventPayload({ seatsAvailable: 3, ticketPrice: 40 }),
    );
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const tokens = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        api.registerAndLogin(uniqueEmail(`conc${idx}`), 'Password123!').then((u) => u.token),
      ),
    );

    const results = await Promise.all(tokens.map((t) => api.bookTickets(t, event.id, 1)));
    const successes = results.filter((r) => r.status === 201);
    const conflicts = results.filter((r) => r.status === 409);

    expect(successes.length).toBe(3);
    expect(conflicts.length).toBe(2);
    for (const c of conflicts) {
      assertErrorEnvelope(c.body, 'INSUFFICIENT_SEATS');
    }

    const verify = await api.searchEvents(adminToken, { name: event.name });
    const updated = (verify.body.events ?? []).find((e) => e.id === event.id);
    expect(updated?.seatsAvailable).toBe(0);
  });

  // =========================================================================
  // F7: My Bookings View & Price Snapshots (5 cases)
  // =========================================================================

  test('T1-F7-01: My Bookings UI displays event summary, ticket count, totalPrice, and confirmed status', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('MyBookingSingle'),
      venue: 'Symphony Center',
      ticketPrice: 45,
      seatsAvailable: 10,
    });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    tracker.trackEvent(created.body.event?.id);

    const email = uniqueEmail('myb1');
    const { token } = await api.registerAndLogin(email, 'Password123!');
    const booked = await api.bookTickets(token, (created.body.event as EventDto).id, 2);
    expect(booked.status).toBe(201);

    await loginViaUi(page, { email, password: 'Password123!' });
    await navigateTo(page, 'My Bookings');

    const card = await getBookingCard(page, payload.name);
    await expect(card).toBeVisible();
    await expect(card).toContainText('Symphony Center');
    await expect(card).toContainText(/\b2\b/);
    await expect(card).toContainText(/90/);
    await expect(card).toContainText(/confirmed/i);
  });

  test('T1-F7-02: My Bookings UI renders multiple bookings across distinct events', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();

    const p1 = buildEventPayload({ name: uniqueEventName('MultiA'), ticketPrice: 30 });
    const p2 = buildEventPayload({ name: uniqueEventName('MultiB'), ticketPrice: 55 });
    const e1 = await api.createEvent(adminToken, p1);
    const e2 = await api.createEvent(adminToken, p2);
    expect(e1.status).toBe(201);
    expect(e2.status).toBe(201);
    tracker.trackEvent(e1.body.event?.id);
    tracker.trackEvent(e2.body.event?.id);

    const email = uniqueEmail('myb2');
    const { token } = await api.registerAndLogin(email, 'Password123!');
    expect((await api.bookTickets(token, (e1.body.event as EventDto).id, 2)).status).toBe(201);
    expect((await api.bookTickets(token, (e2.body.event as EventDto).id, 3)).status).toBe(201);

    await loginViaUi(page, { email, password: 'Password123!' });
    await navigateTo(page, 'My Bookings');

    const c1 = await getBookingCard(page, p1.name);
    const c2 = await getBookingCard(page, p2.name);
    await expect(c1).toContainText(/60/);
    await expect(c2).toContainText(/165/);
  });

  test('T1-F7-03: My Bookings isolates caller-owned bookings from other users', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({ name: uniqueEventName('IsolationEvent') });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    tracker.trackEvent(created.body.event?.id);

    const userA = await api.registerAndLogin(uniqueEmail('userA'), 'Password123!');
    const emailB = uniqueEmail('userB');
    const userB = await api.registerAndLogin(emailB, 'Password123!');

    expect(
      (await api.bookTickets(userA.token, (created.body.event as EventDto).id, 2)).status,
    ).toBe(201);

    const resB = await api.getMyBookings(userB.token);
    expect(resB.status).toBe(200);
    expect(resB.body.bookings).toEqual([]);

    await loginViaUi(page, { email: emailB, password: 'Password123!' });
    await navigateTo(page, 'My Bookings');
    await expect(page.getByText(payload.name)).toHaveCount(0);
  });

  test('T1-F7-04: My Bookings preserves totalPrice snapshot after admin updates event ticketPrice', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('PriceSnapshot'),
      ticketPrice: 50,
      seatsAvailable: 10,
    });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const email = uniqueEmail('snap');
    const { token } = await api.registerAndLogin(email, 'Password123!');
    expect((await api.bookTickets(token, event.id, 2)).status).toBe(201);

    const updated = await api.updateEvent(adminToken, event.id, { ticketPrice: 90 });
    expect(updated.status).toBe(200);

    const myRes = await api.getMyBookings(token);
    expect(myRes.status).toBe(200);
    expect(myRes.body.bookings?.[0]?.unitPriceAtBooking).toBe(50);
    expect(myRes.body.bookings?.[0]?.totalPrice).toBe(100);
    expect(myRes.body.bookings?.[0]?.event?.ticketPrice).toBe(90);

    await loginViaUi(page, { email, password: 'Password123!' });
    await navigateTo(page, 'My Bookings');
    const card = await getBookingCard(page, payload.name);
    await expect(card).toContainText(/100/);
    await expect(card).not.toContainText(/180/);
  });

  test('T1-F7-05: Fresh customer sees clean empty state on My Bookings', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const email = uniqueEmail('emptybookings');
    await api.register({ email, password: 'Password123!' });

    await loginViaUi(page, { email, password: 'Password123!' });
    await navigateTo(page, 'My Bookings');
    await expect(page.getByText(/no bookings|haven't booked|empty/i).first()).toBeVisible({
      timeout: 8_000,
    });
  });

  // =========================================================================
  // F8: Cancel Booking (5 cases)
  // =========================================================================

  test('T1-F8-01: Customer cancels confirmed booking via UI and Cancel control is disabled/hidden', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({ name: uniqueEventName('CancelUi'), seatsAvailable: 10 });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    tracker.trackEvent(created.body.event?.id);

    const email = uniqueEmail('cancel1');
    const { token } = await api.registerAndLogin(email, 'Password123!');
    expect(
      (await api.bookTickets(token, (created.body.event as EventDto).id, 2)).status,
    ).toBe(201);

    await loginViaUi(page, { email, password: 'Password123!' });
    await navigateTo(page, 'My Bookings');

    const card = await cancelBookingViaUi(page, payload.name);
    await expect(card).toContainText(/cancelled/i, { timeout: 8_000 });
    const cancelBtn = getCancelButton(card);
    if ((await cancelBtn.count()) > 0) {
      await expect(cancelBtn.first()).toBeDisabled();
    }
  });

  test('T1-F8-02: Cancelling 3-ticket booking via UI restores 3 seats on Events Dashboard', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({ name: uniqueEventName('RestoreSeats'), seatsAvailable: 10 });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    tracker.trackEvent(created.body.event?.id);

    const email = uniqueEmail('restoreui');
    const { token } = await api.registerAndLogin(email, 'Password123!');
    expect(
      (await api.bookTickets(token, (created.body.event as EventDto).id, 3)).status,
    ).toBe(201);

    await loginViaUi(page, { email, password: 'Password123!' });
    await navigateTo(page, 'My Bookings');
    const bCard = await cancelBookingViaUi(page, payload.name);
    await expect(bCard).toContainText(/cancelled/i, { timeout: 8_000 });

    await navigateTo(page, 'Events');
    await searchEventsViaUi(page, { name: payload.name });
    const evCard = await waitForEventCard(page, payload.name);
    await expect(evCard).toContainText(/\b10\b/);
  });

  test('T1-F8-03: POST /api/bookings/:id/cancel returns 200 with cancelled status and cancelledAt', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const created = await api.createEvent(adminToken, buildEventPayload({ seatsAvailable: 10 }));
    expect(created.status).toBe(201);
    tracker.trackEvent(created.body.event?.id);

    const { token } = await api.registerAndLogin(uniqueEmail('cancelapi'), 'Password123!');
    const booked = await api.bookTickets(token, (created.body.event as EventDto).id, 2);
    expect(booked.status).toBe(201);

    const cancelRes = await api.cancelBooking(token, booked.body.booking!.id);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.booking?.status).toBe('cancelled');
    expect(cancelRes.body.booking?.cancelledAt).not.toBeNull();
    expect(Date.parse(cancelRes.body.booking?.cancelledAt as string)).not.toBeNaN();
  });

  test('T1-F8-04: Cancelled booking persists across page.reload() in My Bookings history', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({ name: uniqueEventName('CancelReload') });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    tracker.trackEvent(created.body.event?.id);

    const email = uniqueEmail('creload');
    const { token } = await api.registerAndLogin(email, 'Password123!');
    expect(
      (await api.bookTickets(token, (created.body.event as EventDto).id, 1)).status,
    ).toBe(201);

    await loginViaUi(page, { email, password: 'Password123!' });
    await navigateTo(page, 'My Bookings');
    const card = await cancelBookingViaUi(page, payload.name);
    await expect(card).toContainText(/cancelled/i, { timeout: 8_000 });

    await page.reload();
    const reloadedCard = await getBookingCard(page, payload.name);
    await expect(reloadedCard).toContainText(/cancelled/i);
  });

  test('T1-F8-05: Cancelling 1 of 2 bookings restores only its seats while keeping sibling confirmed', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({ name: uniqueEventName('SiblingCancel'), seatsAvailable: 10 });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const email = uniqueEmail('sibling');
    const { token } = await api.registerAndLogin(email, 'Password123!');
    const b1 = await api.bookTickets(token, event.id, 2);
    const b2 = await api.bookTickets(token, event.id, 3);
    expect(b1.status).toBe(201);
    expect(b2.status).toBe(201);

    // Cancel booking #1 via API or UI -> let's use UI targeting the 2-ticket booking
    await loginViaUi(page, { email, password: 'Password123!' });
    await navigateTo(page, 'My Bookings');

    const cardFor2 = await cancelBookingViaUi(page, payload.name, /Admits\s+2/i);
    await expect(cardFor2).toContainText(/cancelled/i, { timeout: 8_000 });

    const remainingCard = await getBookingCard(page, payload.name, /confirmed/i);
    await expect(remainingCard).toContainText(/\b3\b/);
    await expect(getCancelButton(remainingCard).first()).toBeEnabled();

    const evCheck = await api.searchEvents(adminToken, { name: payload.name });
    const found = (evCheck.body.events ?? []).find((e) => e.id === event.id);
    expect(found?.seatsAvailable).toBe(7);
  });

  // =========================================================================
  // F9: Admin Event CRUD (5 cases)
  // =========================================================================

  test('T1-F9-01: Admin creates new event via UI and it appears in Admin catalog and API', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('AdminCreate'),
      venue: 'Grand Hall',
      category: 'Technology',
      ticketPrice: 80,
      seatsAvailable: 30,
    });

    await loginViaUi(page, { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    await navigateTo(page, 'Admin');
    await createEventViaUi(page, payload);

    await expect(page.getByText(payload.name).first()).toBeVisible({ timeout: 8_000 });

    const res = await api.searchEvents(adminToken, { name: payload.name });
    expect(res.status).toBe(200);
    const created = (res.body.events ?? []).find((e) => e.eventCode === payload.eventCode);
    expect(created).toBeTruthy();
    tracker.trackEvent(created?.id);
  });

  test('T1-F9-02: Admin edits event details via UI and updates persist on Dashboard', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const initial = buildEventPayload({
      name: uniqueEventName('BeforeEdit'),
      venue: 'Old Venue',
      ticketPrice: 40,
    });
    const created = await api.createEvent(adminToken, initial);
    expect(created.status).toBe(201);
    tracker.trackEvent(created.body.event?.id);

    const updatedName = uniqueEventName('AfterEdit');

    await loginViaUi(page, { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    await navigateTo(page, 'Admin');
    await editEventViaUi(page, initial.name, {
      name: updatedName,
      venue: 'Updated Arena',
      ticketPrice: 95,
    });

    await expect(page.getByText(updatedName).first()).toBeVisible({ timeout: 8_000 });
    await page.reload();
    await expect(page.getByText(updatedName).first()).toBeVisible({ timeout: 8_000 });

    await navigateTo(page, 'Events');
    await searchEventsViaUi(page, { name: updatedName });
    const card = await waitForEventCard(page, updatedName);
    await expect(card).toContainText('Updated Arena');
    await expect(card).toContainText(/95/);
  });

  test('T1-F9-03: PUT /api/events/:id partial update preserves unmodified fields', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const initial = buildEventPayload({
      name: uniqueEventName('PartialPut'),
      venue: 'Initial Hall',
      category: 'Sports',
      ticketPrice: 50,
      seatsAvailable: 25,
    });
    const created = await api.createEvent(adminToken, initial);
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const updated = await api.updateEvent(adminToken, event.id, {
      venue: 'Patched Stadium',
      ticketPrice: 70,
    });
    expect(updated.status).toBe(200);
    expect(updated.body.event?.venue).toBe('Patched Stadium');
    expect(updated.body.event?.ticketPrice).toBe(70);
    expect(updated.body.event?.name).toBe(initial.name);
    expect(updated.body.event?.eventCode).toBe(initial.eventCode);
    expect(updated.body.event?.category).toBe('Sports');
    expect(updated.body.event?.seatsAvailable).toBe(25);
  });

  test('T1-F9-04: Admin deletes unbooked event via UI and it disappears from catalog and API', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({ name: uniqueEventName('AdminDelete') });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    await loginViaUi(page, { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    await navigateTo(page, 'Admin');
    await deleteEventViaUi(page, payload.name);

    await expect(page.getByText(payload.name)).toHaveCount(0, { timeout: 8_000 });

    const check = await api.searchEvents(adminToken, { name: payload.name });
    expect(check.status).toBe(200);
    expect((check.body.events ?? []).some((e) => e.id === event.id)).toBe(false);
  });

  test('T1-F9-05: Admin creates event with zero ticketPrice and zero seatsAvailable -> 201', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const res = await api.createEvent(
      adminToken,
      buildEventPayload({
        eventCode: uniqueEventCode('ZERO'),
        ticketPrice: 0,
        seatsAvailable: 0,
      }),
    );
    expect(res.status).toBe(201);
    expect(res.body.event?.ticketPrice).toBe(0);
    expect(res.body.event?.seatsAvailable).toBe(0);
    tracker.trackEvent(res.body.event?.id);
  });

  // =========================================================================
  // F10: Admin Add Seats (5 cases)
  // =========================================================================

  test('T1-F10-01: Admin adds 50 seats via UI and updated count persists across reload', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('AddSeatsUi'),
      seatsAvailable: 20,
    });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    tracker.trackEvent(created.body.event?.id);

    await loginViaUi(page, { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    await navigateTo(page, 'Admin');
    await addSeatsViaUi(page, payload.name, 50);

    const row = await waitForEventCard(page, payload.name);
    await expect(row).toContainText(/\b70\b/, { timeout: 8_000 });

    await page.reload();
    const reloadedRow = await waitForEventCard(page, payload.name);
    await expect(reloadedRow).toContainText(/\b70\b/);
  });

  test('T1-F10-02: Adding seats to sold-out event re-enables Book button on customer Dashboard', async ({
    page,
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const payload = buildEventPayload({
      name: uniqueEventName('SoldOutRevive'),
      seatsAvailable: 0,
    });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status).toBe(201);
    tracker.trackEvent(created.body.event?.id);

    await loginViaUi(page, { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    await navigateTo(page, 'Admin');
    await addSeatsViaUi(page, payload.name, 10);

    const row = await waitForEventCard(page, payload.name);
    await expect(row).toContainText(/\b10\b/, { timeout: 8_000 });

    await logoutViaUi(page);
    const custEmail = uniqueEmail('revivecust');
    await api.register({ email: custEmail, password: 'Password123!' });
    await loginViaUi(page, { email: custEmail, password: 'Password123!' });
    await searchEventsViaUi(page, { name: payload.name });
    const card = await waitForEventCard(page, payload.name);
    await expect(card).toContainText(/\b10\b/);
    await expect(getBookButton(card)).toBeEnabled();
  });

  test('T1-F10-03: POST /api/events/:id/add-seats returns 200 with incremented seatsAvailable', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const created = await api.createEvent(adminToken, buildEventPayload({ seatsAvailable: 15 }));
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const res = await api.addSeats(adminToken, event.id, 25);
    expect(res.status).toBe(200);
    expect(res.body.event?.seatsAvailable).toBe(40);
  });

  test('T1-F10-04: Sequential add-seats calls accumulate seats without overwriting', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const created = await api.createEvent(adminToken, buildEventPayload({ seatsAvailable: 10 }));
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const r1 = await api.addSeats(adminToken, event.id, 15);
    expect(r1.status).toBe(200);
    expect(r1.body.event?.seatsAvailable).toBe(25);

    const r2 = await api.addSeats(adminToken, event.id, 10);
    expect(r2.status).toBe(200);
    expect(r2.body.event?.seatsAvailable).toBe(35);
  });

  test('T1-F10-05: Parallel add-seats calls atomically sum seats without lost update', async ({
    request,
  }) => {
    const api = new ApiClient(request);
    const adminToken = await api.loginAsAdmin();
    const created = await api.createEvent(adminToken, buildEventPayload({ seatsAvailable: 10 }));
    expect(created.status).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const [r1, r2] = await Promise.all([
      api.addSeats(adminToken, event.id, 10),
      api.addSeats(adminToken, event.id, 15),
    ]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);

    const check = await api.searchEvents(adminToken, { name: event.name });
    const found = (check.body.events ?? []).find((e) => e.id === event.id);
    expect(found?.seatsAvailable).toBe(35);
  });
});
