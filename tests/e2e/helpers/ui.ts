import { expect, Locator, Page } from '@playwright/test';
import { E2E_WEB_URL } from './env';

export async function openMobileMenuIfPresent(page: Page): Promise<void> {
  const menuBtn = page.getByRole('button', { name: /menu|open navigation|toggle navigation|nav/i });
  if ((await menuBtn.count()) > 0 && (await menuBtn.first().isVisible())) {
    const expanded = await menuBtn.first().getAttribute('aria-expanded');
    if (expanded !== 'true') {
      await menuBtn.first().click();
    }
  }
}

export async function navigateTo(
  page: Page,
  target: 'Events' | 'My Bookings' | 'Admin' | 'Login' | 'Register',
): Promise<void> {
  const patternMap: Record<typeof target, RegExp> = {
    Events: /^(events|upcoming events|dashboard|browse)$/i,
    'My Bookings': /my bookings|bookings/i,
    Admin: /admin/i,
    Login: /login|sign in/i,
    Register: /register|sign up|create account/i,
  };
  const pattern = patternMap[target];

  const direct = page
    .getByRole('link', { name: pattern })
    .or(page.getByRole('button', { name: pattern }))
    .first();

  if (!(await direct.isVisible().catch(() => false))) {
    await openMobileMenuIfPresent(page);
  }

  await direct.click();

  const urlMap: Record<typeof target, RegExp> = {
    Events: /\/events/i,
    'My Bookings': /\/my-bookings/i,
    Admin: /\/admin/i,
    Login: /\/login/i,
    Register: /\/register/i,
  };
  await page.waitForURL(urlMap[target], { timeout: 8_000 }).catch(() => undefined);
}

export async function logoutViaUi(page: Page): Promise<void> {
  const logoutBtn = page
    .getByRole('button', { name: /log ?out|sign ?out/i })
    .or(page.getByRole('link', { name: /log ?out|sign ?out/i }))
    .first();

  if (!(await logoutBtn.isVisible().catch(() => false))) {
    await openMobileMenuIfPresent(page);
  }
  await logoutBtn.click();
}

export async function fillAndSubmitRegister(
  page: Page,
  input: { name?: string; email: string; password: string },
): Promise<void> {
  const nameField = page.getByLabel(/full name|\bname\b/i).or(page.getByPlaceholder(/name/i)).first();
  if (input.name !== undefined && (await nameField.isVisible().catch(() => false))) {
    await nameField.fill(input.name);
  }

  const emailField = page.getByLabel(/email/i).or(page.getByPlaceholder(/email/i)).first();
  await emailField.fill(input.email);

  const passwordField = page.getByLabel(/password/i).or(page.getByPlaceholder(/password/i)).first();
  await passwordField.fill(input.password);

  const submitBtn = page
    .getByRole('button', { name: /register|sign up|create account/i })
    .first();
  await submitBtn.click();
}

export async function fillAndSubmitLogin(
  page: Page,
  input: { email: string; password: string },
): Promise<void> {
  const emailField = page.getByLabel(/email/i).or(page.getByPlaceholder(/email/i)).first();
  await emailField.fill(input.email);

  const passwordField = page.getByLabel(/password/i).or(page.getByPlaceholder(/password/i)).first();
  await passwordField.fill(input.password);

  const submitBtn = page.getByRole('button', { name: /log ?in|sign ?in/i }).first();
  await submitBtn.click();
}

export async function loginViaUi(
  page: Page,
  input: { email: string; password: string },
): Promise<void> {
  await page.goto(`${E2E_WEB_URL}/login`);
  await fillAndSubmitLogin(page, input);
  await expectAuthenticatedShell(page);
}

export async function expectAuthenticatedShell(page: Page): Promise<void> {
  const logoutOrBookings = page
    .getByRole('button', { name: /log ?out|sign ?out/i })
    .or(page.getByRole('link', { name: /my bookings/i }))
    .or(page.getByRole('button', { name: /my bookings/i }))
    .first();

  if (!(await logoutOrBookings.isVisible().catch(() => false))) {
    await openMobileMenuIfPresent(page);
  }
  await expect(logoutOrBookings).toBeVisible({ timeout: 10_000 });
}

export async function expectOnAuthScreen(page: Page): Promise<void> {
  const authSubmit = page
    .getByRole('button', { name: /log ?in|sign ?in|register|sign up|create account/i })
    .first();
  await expect(authSubmit).toBeVisible({ timeout: 10_000 });
}

export async function getEventCard(page: Page, eventName: string): Promise<Locator> {
  const semantic = page
    .locator('article, [role="article"], [role="listitem"], tr')
    .filter({ hasText: eventName })
    .first();
  if ((await semantic.count()) > 0) {
    return semantic;
  }
  return page.getByText(eventName).first().locator('xpath=ancestor::*[.//button][1]');
}

export async function waitForEventCard(page: Page, eventName: string): Promise<Locator> {
  const semantic = page
    .locator('article, [role="article"], [role="listitem"], tr')
    .filter({ hasText: eventName })
    .first();
  await expect(semantic).toBeVisible({ timeout: 10_000 });
  return semantic;
}

export function getBookButton(eventCard: Locator): Locator {
  return eventCard.getByRole('button', { name: /book|sold out|started|ended|unavailable/i }).first();
}

export async function formatDateTimeInput(isoString: string, inputLocator: Locator): Promise<string> {
  const inputType = await inputLocator.getAttribute('type');
  const date = new Date(isoString);
  const pad = (n: number): string => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());

  if (inputType === 'datetime-local') {
    return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
  }
  if (inputType === 'date') {
    return `${yyyy}-${mm}-${dd}`;
  }
  return isoString;
}

export async function searchEventsViaUi(
  page: Page,
  filters: {
    name?: string;
    venue?: string;
    category?: string;
    from?: string;
    to?: string;
    minPrice?: number | string;
    maxPrice?: number | string;
  },
): Promise<void> {
  if (filters.name !== undefined) {
    const nameInput = page
      .getByRole('searchbox')
      .or(page.getByLabel(/search|event name|\bname\b/i))
      .or(page.getByPlaceholder(/search|event/i))
      .first();
    await nameInput.waitFor({ state: 'visible', timeout: 8_000 }).catch(() => undefined);
    await nameInput.fill(filters.name);
  }

  if (filters.venue !== undefined) {
    const venueInput = page.getByLabel(/venue/i).or(page.getByPlaceholder(/venue/i)).first();
    await venueInput.fill(filters.venue);
  }

  if (filters.category !== undefined) {
    const catControl = page
      .getByLabel(/category/i)
      .or(page.getByRole('combobox', { name: /category/i }))
      .or(page.getByPlaceholder(/category/i))
      .first();
    const tag = await catControl.evaluate((el) => el.tagName.toLowerCase());
    if (tag === 'select') {
      await catControl.selectOption(filters.category);
    } else {
      await catControl.fill(filters.category);
    }
  }

  if (filters.from !== undefined) {
    const fromInput = page.getByLabel(/from|start date/i).or(page.getByPlaceholder(/from/i)).first();
    await fromInput.fill(await formatDateTimeInput(filters.from, fromInput));
  }

  if (filters.to !== undefined) {
    const toInput = page.getByLabel(/to\b|end date/i).or(page.getByPlaceholder(/to\b/i)).first();
    await toInput.fill(await formatDateTimeInput(filters.to, toInput));
  }

  if (filters.minPrice !== undefined) {
    const minPriceInput = page
      .getByLabel(/min.*price/i)
      .or(page.getByPlaceholder(/min.*price/i))
      .first();
    await minPriceInput.fill(String(filters.minPrice));
  }

  if (filters.maxPrice !== undefined) {
    const maxPriceInput = page
      .getByLabel(/max.*price/i)
      .or(page.getByPlaceholder(/max.*price/i))
      .first();
    await maxPriceInput.fill(String(filters.maxPrice));
  }

  const applyBtn = page.getByRole('button', { name: /search|apply|filter/i }).first();
  await applyBtn.waitFor({ state: 'visible', timeout: 8_000 }).catch(() => undefined);
  if ((await applyBtn.count()) > 0 && (await applyBtn.isVisible().catch(() => false))) {
    await applyBtn.click();
  }
  await page.waitForTimeout(350);
}

export async function clearFiltersViaUi(page: Page): Promise<void> {
  const clearBtn = page.getByRole('button', { name: /clear|reset/i }).first();
  await clearBtn.click();
  await page.waitForTimeout(350);
}

export async function openBookFlow(page: Page, eventName: string): Promise<Locator> {
  const card = await waitForEventCard(page, eventName);
  const trigger = card.getByRole('button', { name: /^book|book tickets?|reserve/i }).first();
  await trigger.click();

  const dialog = page.getByRole('dialog').first();
  if ((await dialog.count()) > 0 && (await dialog.isVisible().catch(() => false))) {
    return dialog;
  }
  return card;
}

export async function setBookingTickets(scope: Locator, count: number): Promise<void> {
  const input = scope
    .getByRole('spinbutton')
    .or(scope.getByLabel(/tickets?|quantity|count/i))
    .or(scope.getByPlaceholder(/tickets?|quantity/i))
    .first();

  if ((await input.count()) > 0 && (await input.isEditable().catch(() => false))) {
    await input.fill(String(count));
    return;
  }

  const plusBtn = scope.getByRole('button', { name: /\+|increase|increment/i }).first();
  const minusBtn = scope.getByRole('button', { name: /-|decrease|decrement/i }).first();
  for (let i = 0; i < 10; i += 1) {
    if (await minusBtn.isEnabled().catch(() => false)) {
      await minusBtn.click();
    } else {
      break;
    }
  }
  for (let i = 1; i < count; i += 1) {
    await plusBtn.click();
  }
}

export async function confirmBooking(scope: Locator): Promise<void> {
  const continueBtn = scope.getByRole('button', { name: /continue|next/i }).first();
  if ((await continueBtn.count()) > 0 && (await continueBtn.isVisible().catch(() => false))) {
    await continueBtn.click();
  }
  const confirmBtn = scope
    .getByRole('button', { name: /confirm|complete|book now|submit|book\s+\d+|^book$/i })
    .first();
  await confirmBtn.click();

  const doneBtn = scope.getByRole('button', { name: /^done$/i }).first();
  const alertBox = scope.getByRole('alert').first();
  await Promise.race([
    doneBtn.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => undefined),
    alertBox.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => undefined),
    scope.waitFor({ state: 'hidden', timeout: 5_000 }).catch(() => undefined),
  ]);
  if ((await doneBtn.count()) > 0 && (await doneBtn.isVisible().catch(() => false))) {
    await doneBtn.click();
  }
}

export async function attemptConfirmBooking(scope: Locator): Promise<boolean> {
  const continueBtn = scope.getByRole('button', { name: /continue|next/i }).first();
  if ((await continueBtn.count()) > 0 && (await continueBtn.isVisible().catch(() => false))) {
    if (!(await continueBtn.isEnabled().catch(() => false))) {
      return false;
    }
    await continueBtn.click();
  }
  const confirmBtn = scope
    .getByRole('button', { name: /confirm|complete|book now|submit|book\s+\d+|^book$/i })
    .first();
  if (!(await confirmBtn.isEnabled().catch(() => false))) {
    return false;
  }
  await confirmBtn.click();

  const doneBtn = scope.getByRole('button', { name: /^done$/i }).first();
  const alertBox = scope.getByRole('alert').first();
  await Promise.race([
    doneBtn.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => undefined),
    alertBox.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => undefined),
    scope.waitFor({ state: 'hidden', timeout: 5_000 }).catch(() => undefined),
  ]);
  if ((await doneBtn.count()) > 0 && (await doneBtn.isVisible().catch(() => false))) {
    await doneBtn.click();
  }
  return true;
}

export async function bookTicketsViaUi(
  page: Page,
  eventName: string,
  tickets: number,
): Promise<Locator> {
  const scope = await openBookFlow(page, eventName);
  await setBookingTickets(scope, tickets);
  await confirmBooking(scope);
  return scope;
}

export async function getBookingCard(
  page: Page,
  eventName: string,
  extraPattern?: RegExp,
): Promise<Locator> {
  await page.waitForURL(/my-bookings/i, { timeout: 8_000 }).catch(() => undefined);
  let cards = page.locator('article, [role="article"], [role="listitem"], tr').filter({
    hasText: eventName,
  });
  if (extraPattern) {
    cards = cards.filter({ hasText: extraPattern });
  }
  await cards.first().waitFor({ state: 'visible', timeout: 8_000 }).catch(() => undefined);
  if ((await cards.count()) > 0) {
    return cards.first();
  }
  return page
    .getByText(eventName)
    .first()
    .locator('xpath=ancestor::*[.//button or contains(., "confirmed") or contains(., "cancelled")][1]');
}

export function getCancelButton(bookingCard: Locator): Locator {
  return bookingCard.getByRole('button', { name: /cancel/i });
}

export async function cancelBookingViaUi(
  page: Page,
  eventName: string,
  extraPattern?: RegExp,
): Promise<Locator> {
  const card = await getBookingCard(page, eventName, extraPattern);
  const cancelBtn = getCancelButton(card).first();

  page.once('dialog', (dialog) => {
    void dialog.accept();
  });
  await cancelBtn.click();

  const confirmModal = page.getByRole('dialog').first();
  if ((await confirmModal.count()) > 0 && (await confirmModal.isVisible().catch(() => false))) {
    const confirmBtn = confirmModal
      .getByRole('button', { name: /confirm|yes|cancel booking|proceed/i })
      .first();
    if ((await confirmBtn.count()) > 0) {
      await confirmBtn.click();
      await confirmModal.waitFor({ state: 'hidden', timeout: 8_000 }).catch(() => undefined);
    }
  }
  if (extraPattern && /confirmed/i.test(extraPattern.source)) {
    return getBookingCard(page, eventName, /cancelled/i);
  }
  return card;
}

async function getActiveFormScope(page: Page): Promise<Locator> {
  const dialog = page.getByRole('dialog').first();
  if ((await dialog.count()) > 0 && (await dialog.isVisible().catch(() => false))) {
    return dialog;
  }
  const form = page.locator('form').first();
  if ((await form.count()) > 0) {
    return form;
  }
  return page.locator('body');
}

export async function fillEventForm(
  scope: Locator,
  data: Partial<{
    eventCode: string;
    name: string;
    venue: string;
    category: string;
    startsAt: string;
    ticketPrice: number | string;
    seatsAvailable: number | string;
  }>,
): Promise<void> {
  if (data.eventCode !== undefined) {
    const codeInput = scope
      .getByLabel(/event code|\bcode\b/i)
      .or(scope.getByPlaceholder(/code/i))
      .first();
    await codeInput.fill(data.eventCode);
  }
  if (data.name !== undefined) {
    const nameInput = scope
      .getByLabel(/event name|^name$/i)
      .or(scope.getByPlaceholder(/event name|name/i))
      .first();
    await nameInput.fill(data.name);
  }
  if (data.venue !== undefined) {
    const venueInput = scope.getByLabel(/venue/i).or(scope.getByPlaceholder(/venue/i)).first();
    await venueInput.fill(data.venue);
  }
  if (data.category !== undefined) {
    const categoryInput = scope
      .getByLabel(/category/i)
      .or(scope.getByPlaceholder(/category/i))
      .first();
    const tag = await categoryInput.evaluate((el) => el.tagName.toLowerCase());
    if (tag === 'select') {
      await categoryInput.selectOption(data.category);
    } else {
      await categoryInput.fill(data.category);
    }
  }
  if (data.startsAt !== undefined) {
    const dateInput = scope
      .getByLabel(/start|date/i)
      .or(scope.getByPlaceholder(/date|start/i))
      .first();
    await dateInput.fill(await formatDateTimeInput(data.startsAt, dateInput));
  }
  if (data.ticketPrice !== undefined) {
    const priceInput = scope
      .getByLabel(/price/i)
      .or(scope.getByPlaceholder(/price/i))
      .first();
    await priceInput.fill(String(data.ticketPrice));
  }
  if (data.seatsAvailable !== undefined) {
    const seatsInput = scope
      .getByLabel(/seats|capacity/i)
      .or(scope.getByPlaceholder(/seats|capacity/i))
      .first();
    await seatsInput.fill(String(data.seatsAvailable));
  }
}

export async function createEventViaUi(
  page: Page,
  data: {
    eventCode: string;
    name: string;
    venue: string;
    category: string;
    startsAt: string;
    ticketPrice: number | string;
    seatsAvailable: number | string;
  },
): Promise<boolean> {
  const trigger = page
    .getByRole('button', { name: /create event|new event|add event/i })
    .first();
  await trigger.click();
  const scope = await getActiveFormScope(page);
  await fillEventForm(scope, data);
  const submit = scope.getByRole('button', { name: /create|save|submit|add event/i }).first();
  if (!(await submit.isEnabled().catch(() => false))) {
    return false;
  }
  await submit.click();
  return true;
}

export async function editEventViaUi(
  page: Page,
  currentEventName: string,
  updates: Partial<{
    eventCode: string;
    name: string;
    venue: string;
    category: string;
    startsAt: string;
    ticketPrice: number | string;
    seatsAvailable: number | string;
  }>,
): Promise<void> {
  const row = await waitForEventCard(page, currentEventName);
  const editBtn = row.getByRole('button', { name: /edit|update/i }).first();
  await editBtn.click();
  const scope = await getActiveFormScope(page);
  await fillEventForm(scope, updates);
  const saveBtn = scope.getByRole('button', { name: /save|update|submit/i }).first();
  await saveBtn.click();
}

export async function deleteEventViaUi(page: Page, eventName: string): Promise<void> {
  const row = await waitForEventCard(page, eventName);
  const deleteBtn = row.getByRole('button', { name: /delete|remove/i }).first();

  page.once('dialog', (dialog) => {
    void dialog.accept();
  });
  await deleteBtn.click();

  const confirmModal = page.getByRole('dialog').first();
  if ((await confirmModal.count()) > 0 && (await confirmModal.isVisible().catch(() => false))) {
    const confirmBtn = confirmModal
      .getByRole('button', { name: /confirm|delete|yes|remove/i })
      .first();
    if ((await confirmBtn.count()) > 0) {
      await confirmBtn.click();
    }
  }
}

export async function addSeatsViaUi(
  page: Page,
  eventName: string,
  seats: number | string,
): Promise<boolean> {
  const row = await waitForEventCard(page, eventName);
  const addSeatsBtn = row.getByRole('button', { name: /add seats|\+ seats|seats/i }).first();
  await addSeatsBtn.click();

  const scope = await getActiveFormScope(page);
  const seatsInput = scope
    .getByRole('spinbutton')
    .or(scope.getByLabel(/seats|additional/i))
    .or(scope.getByPlaceholder(/seats/i))
    .first();
  await seatsInput.fill(String(seats));

  const submitBtn = scope.getByRole('button', { name: /add|save|confirm|submit/i }).first();
  if (!(await submitBtn.isEnabled().catch(() => false))) {
    return false;
  }
  await submitBtn.click();
  return true;
}

export async function expectErrorFeedback(page: Page, pattern: RegExp = /.+/): Promise<void> {
  const alertLocator = page
    .getByRole('alert')
    .or(page.locator('[aria-live="assertive"], [aria-live="polite"]'))
    .filter({ hasText: pattern })
    .first();

  if ((await alertLocator.count()) > 0) {
    await expect(alertLocator).toBeVisible({ timeout: 8_000 });
    return;
  }

  const fallback = page.getByText(pattern).first();
  await expect(fallback).toBeVisible({ timeout: 8_000 });
}

export async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth + 1,
  );
  expect(overflow).toBe(true);
}

export async function corruptAuthStorage(page: Page, invalidToken = 'corrupted.invalid.jwt'): Promise<void> {
  await page.evaluate((badToken) => {
    let replaced = false;
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key) continue;
      const val = window.localStorage.getItem(key) ?? '';
      if (val.startsWith('eyJ') || /token|auth|jwt/i.test(key)) {
        if (val.trim().startsWith('{')) {
          try {
            const parsed = JSON.parse(val) as Record<string, unknown>;
            if (typeof parsed.token === 'string') {
              parsed.token = badToken;
              window.localStorage.setItem(key, JSON.stringify(parsed));
              replaced = true;
              continue;
            }
          } catch {
            // Fall through
          }
        }
        window.localStorage.setItem(key, badToken);
        replaced = true;
      }
    }
    if (!replaced) {
      window.localStorage.setItem('token', badToken);
      window.localStorage.setItem('auth_token', badToken);
    }
  }, invalidToken);
}
