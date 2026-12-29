import type { Page } from '@playwright/test';

/** The truck and driver pickers on the assign form are searchable comboboxes (ComboField). */
export const combo = (page: Page, name: 'Truck' | 'Driver') => page.getByRole('combobox', { name, exact: true });

/** The open list's option for a record id. */
export const comboOption = (page: Page, name: 'Truck' | 'Driver', id: string) =>
  page.getByRole('listbox', { name: `${name} options`, exact: true }).locator(`[role="option"][data-value="${id}"]`);

export async function pickCombo(page: Page, name: 'Truck' | 'Driver', id: string) {
  await combo(page, name).click();
  await comboOption(page, name, id).click();
}
