/** The shipments list the person came from (tab, filters, sort, page), so the record's breadcrumb goes back to it. */
export const SHIPMENTS_LIST_KEY = 'dtms:shipments-list';

export function rememberShipmentsList(url: string) {
  try {
    sessionStorage.setItem(SHIPMENTS_LIST_KEY, url);
  } catch {
    // Private mode without storage: the breadcrumb goes to the plain list.
  }
}

export function lastShipmentsList() {
  try {
    const url = sessionStorage.getItem(SHIPMENTS_LIST_KEY);
    return url?.startsWith('/shipments') ? url : '/shipments';
  } catch {
    return '/shipments';
  }
}
