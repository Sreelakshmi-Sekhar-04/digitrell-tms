/** The driver's chat, opened from a link with no login. Mirrors DriverChatView in the backend's driver-chat.mapper.ts. */

export type DriverLang = 'en' | 'hi' | 'ta' | 'te' | 'kn' | 'ml' | 'mr';

/** A step the driver can do now. */
export type DriverAction = 'REACHED_PICKUP' | 'LOADED' | 'REACHED_DROP' | 'DELIVERED' | 'POD';
export type DriverStep = DriverAction | 'WAIT' | 'DONE';

export type ProblemKind = 'BREAKDOWN' | 'ACCIDENT' | 'DELAY' | 'OTHER';
export type DriverEventType = Exclude<DriverAction, 'POD'> | 'LOCATION' | `PROBLEM_${ProblemKind}`;

export interface DriverPlace {
  name: string;
  line1: string;
  city: string;
  contactName: string | null;
  contactPhone: string | null;
}

export interface DriverChatView {
  step: DriverStep;
  number: string;
  language: string;
  driverName: string | null;
  carrierName: string | null;
  truckNumber: string | null;
  pickup: DriverPlace | null;
  drop: DriverPlace | null;
  material: string | null;
  eta: string | null;
  needsEta: boolean;
  canShareLocation: boolean;
  canReportProblem: boolean;
  timeline: { type: string; at: string; location: string | null }[];
}

/** Why an update was not sent, as a key of the translated messages. */
export type DriverErrorKind = 'offline' | 'busy' | 'changed' | 'fileType' | 'fileTooBig' | 'general';

/** What an update is: a step, a location or a problem. It is how a retry knows the first try was saved. */
export type UpdateType = DriverAction | DriverEventType;
