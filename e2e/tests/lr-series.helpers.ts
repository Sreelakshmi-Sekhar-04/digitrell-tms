import { dbJson } from './fleet.helpers';

/** Takes Kaveri's LR series away (there is no API for that) and gives the function that puts it back. */
export function removeLrSeries(carrierEmail: string): () => void {
  const row = dbJson<Record<string, unknown> | null>(
    `const u = await p.user.findUnique({ where: { email: '${carrierEmail}' } }); const s = await p.lrSeries.findUnique({ where: { carrierId: u.companyId } }); if (s) await p.lrSeries.delete({ where: { carrierId: u.companyId } }); out(s);`,
  );
  return () => {
    if (!row) return;
    const data = Buffer.from(JSON.stringify(row)).toString('base64');
    dbJson(`const d = JSON.parse(Buffer.from('${data}', 'base64').toString()); await p.lrSeries.deleteMany({ where: { carrierId: d.carrierId } }); await p.lrSeries.create({ data: d }); out(true);`);
  };
}
