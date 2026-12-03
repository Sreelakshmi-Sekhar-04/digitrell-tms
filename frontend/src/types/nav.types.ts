/** Navigation for each workspace, in the order of the approved design (Navigation and journeys artboard). */
export interface NavItem {
  href: string;
  label: string;
  /** Shown in the phone bottom bar; the rest go under "More". */
  primaryOnPhone?: boolean;
}
