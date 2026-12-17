'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import type { RouteAvailabilityData } from '@/types/booking.types';

export const ROUTE_AVAILABILITY_PATH = '/bookings/route-availability';

export interface RouteAvailabilityOptions {
  /** Endpoint path. The chat passes '/assistant/guide/route-availability'. */
  path?: string;
  /** Query names that make up "the route": when any changes, the old result is dropped at once. */
  routeKeys?: string[];
  /** Wait before asking, so typing or ticking in a row makes one request. */
  debounceMs?: number;
}

export interface RouteAvailabilityState {
  data: RouteAvailabilityData | null;
  /** First load of a route: nothing to show yet. */
  loading: boolean;
  /** The old result for the same route is still shown while a new one loads (truck, weight, date or ticks changed). */
  refreshing: boolean;
  error: string | null;
  retry: () => void;
}

const DEFAULT_ROUTE_KEYS = ['mode', 'pickupAddressId', 'dropAddressId'];

/**
 * Route availability for a query. `params` is null (or empty values are left out) until there is something to ask.
 * - A new route drops the old route's answer at once; a change of truck, weight, date or ticks keeps it, marked refreshing.
 * - Late answers for an older query are ignored; the same query is never asked twice.
 */
export function useRouteAvailability(
  params: Record<string, string | undefined> | null,
  { path = ROUTE_AVAILABILITY_PATH, routeKeys = DEFAULT_ROUTE_KEYS, debounceMs = 300 }: RouteAvailabilityOptions = {},
): RouteAvailabilityState {
  const [data, setData] = useState<RouteAvailabilityData | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const shownQuery = useRef(''); // the query the data on screen answers
  const shownRoute = useRef('');
  const handledTick = useRef(0);

  const query = params
    ? new URLSearchParams(
        Object.entries(params)
          .filter((e): e is [string, string] => !!e[1])
          .sort(([a], [b]) => a.localeCompare(b)),
      ).toString()
    : '';
  const route = params ? routeKeys.map((k) => params[k] ?? '').join('|') : '';

  useEffect(() => {
    if (!params || !query) {
      shownQuery.current = '';
      shownRoute.current = '';
      setData(null);
      setLoading(false);
      setRefreshing(false);
      setError(null);
      return;
    }
    const forced = handledTick.current !== tick;
    handledTick.current = tick;
    if (!forced && shownQuery.current === query) {
      setRefreshing(false); // back to the query already on screen: nothing to ask
      return;
    }
    setError(null);
    if (shownRoute.current !== route) {
      shownRoute.current = route;
      shownQuery.current = '';
      setData(null);
      setRefreshing(false);
      setLoading(true);
    } else {
      setRefreshing(true);
    }
    let live = true;
    const timer = window.setTimeout(() => {
      api<RouteAvailabilityData>(`${path}?${query}`)
        .then((d) => {
          if (!live) return;
          shownQuery.current = query;
          setData(d);
          setLoading(false);
          setRefreshing(false);
        })
        .catch((err) => {
          if (!live) return;
          setError(err instanceof ApiError ? err.body.message : 'Could not check availability. Please try again.');
          setLoading(false);
          setRefreshing(false);
        });
    }, debounceMs);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, route, path, tick]);

  const retry = useCallback(() => setTick((t) => t + 1), []);
  return { data, loading, refreshing, error, retry };
}
