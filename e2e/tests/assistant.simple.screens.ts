import type { Page } from '@playwright/test';
import { USERS, expect } from './helpers';
import {
  card, choose, chooseMode, clickBook, fakeSpeech, fillTrip, input, lastReply, openChat, panel, say, shot, tripForm,
} from './assistant.simple.helpers';

/**
 * The pictures of the simple booking flow (docs/assistant/screenshots/simple-booking): mode choice, history, the one trip form,
 * review, voice listening and the transcript in the box. `size` names the viewport in the file names.
 * The user needs history (history picture), so the caller makes one past shipment first.
 */
export async function captureFlow(page: Page, size: string) {
  await fakeSpeech(page);
  await openChat(page, USERS.shipperHead);
  const keepInView = async (el: ReturnType<Page['locator']>) => el.scrollIntoViewIfNeeded();

  await clickBook(page);
  await expect(lastReply(page)).toContainText('Based on your previous shipments');
  await shot(page, `${size}-02-history`);
  await choose(page, 'New shipment');
  await expect(lastReply(page)).toContainText('How would you like to book your shipment?');
  await shot(page, `${size}-01-mode-choice`);

  await chooseMode(page, 'Contract');
  const form = tripForm(page);
  await keepInView(form);
  await form.getByTestId('assistant-route-pickup').fill('Chakan');
  await shot(page, `${size}-03-trip-form`);
  await fillTrip(page, { submit: false });
  await shot(page, `${size}-04-trip-form-filled`);
  await form.getByTestId('assistant-group-ok').click();
  await expect(card(page)).toBeVisible();
  await card(page).scrollIntoViewIfNeeded();
  await shot(page, `${size}-06-review`);

  // Voice: a new chat, listening, then the transcript waiting in the box.
  await page.getByTestId('assistant-new-chat').click();
  await expect(panel(page)).toBeVisible();
  await page.getByTestId('assistant-mic').click();
  await expect(page.getByTestId('assistant-voice-bar')).toContainText('Listening');
  await say(page, 'send five tonnes of rice from Pune to Hyderabad tomorrow', false);
  await shot(page, `${size}-07-voice-listening`);
  await say(page, 'send five tonnes of rice from Pune to Hyderabad tomorrow');
  await page.getByTestId('assistant-mic-stop').click();
  await expect(input(page)).toHaveValue('send five tonnes of rice from Pune to Hyderabad tomorrow');
  await shot(page, `${size}-08-voice-transcript`);
}
