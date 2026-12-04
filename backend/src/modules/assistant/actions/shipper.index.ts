import type { ActionDefinition } from '../assistant.types';
import { createBookingAction } from './create-booking.action';

/** Shipper actions. Add one line per action; the owner of the shipper assistant edits this file only. */
export const SHIPPER_ACTIONS: ActionDefinition[] = [createBookingAction];
