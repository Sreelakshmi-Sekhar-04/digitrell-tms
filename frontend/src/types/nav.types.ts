/** Navigation for each workspace, in the order of the approved design (Navigation and journeys artboard). */
export type NavIconKey = 'home' | 'shipments' | 'approvals' | 'masters' | 'fleet' | 'reports' | 'insights' | 'policies';

export interface NavItem {
  href: string;
  label: string;
  /** Small stroke icon shown before the label in the desktop sidebar. */
  icon?: NavIconKey;
  /** Shown in the phone bottom bar; the rest go under "More". */
  primaryOnPhone?: boolean;
  /** Sidebar group caption: "Manage"; the rest are "Operations". */
  group?: 'manage';
}
