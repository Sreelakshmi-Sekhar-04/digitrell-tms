import { HOMES, SECTION_OF } from '@/constants/nav.constants';

export function isActive(pathname: string, href: string) {
  if (HOMES.includes(href)) return pathname === href;
  const under = (p: string, base: string) => p === base || p.startsWith(base + '/');
  if (under(pathname, href)) return true;
  return Object.entries(SECTION_OF).some(([base, section]) => section === href && under(pathname, base));
}
