import { prisma } from '../../lib/prisma';
import { STORED_POD_PHOTO } from '../documents/pod-photo.service';

/**
 * The shipper's view of a shipment's PODs, newest first: status, who uploaded and verified, remarks, the
 * rejection reason and the pages. Rows still being assembled (SUBMITTED) are left out. A page's `url` is the
 * shipper trip-file route (GET /api/trips/:id/files/:fileId), relative to the API root.
 */
export async function listPods(tripId: string) {
  const docs = await prisma.document.findMany({
    where: { tripId, kind: 'POD', OR: [{ podStatus: null }, { podStatus: { not: 'SUBMITTED' } }] },
    orderBy: { createdAt: 'desc' },
  });
  const [pages, people] = await Promise.all([
    prisma.fileUpload.findMany({
      where: { ownerType: 'POD_PAGE', ownerId: { in: docs.map((d) => d.id) } },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.user.findMany({
      where: { id: { in: docs.flatMap((d) => [d.uploadedById, d.verifiedById]).filter((x): x is string => !!x) } },
      select: { id: true, name: true },
    }),
  ]);
  const name = (id: string | null) => people.find((p) => p.id === id)?.name ?? null;
  return docs.map((d) => {
    const own = pages.filter((p) => p.ownerId === d.id);
    return {
      id: d.id,
      // Older PODs have no status: a voided one counts as rejected, the rest as approved.
      status: d.podStatus ?? (d.isVoid ? 'REJECTED' : 'APPROVED'),
      uploadedAt: d.createdAt,
      uploadedBy: name(d.uploadedById),
      remarks: d.remarks,
      pages: own.length
        ? own.map((p) => ({ fileId: p.id, name: p.fileName, url: `/trips/${tripId}/files/${p.id}` }))
        : d.fileUrl
          ? [
              {
                fileId: d.id,
                name: 'Signed LR',
                // A stored single photo is served by the older POD photo route.
                url: d.fileUrl === STORED_POD_PHOTO ? `/trips/${tripId}/pod/photo` : d.fileUrl,
              },
            ]
          : [],
      verifiedAt: d.verifiedAt,
      verifiedBy: name(d.verifiedById),
      rejectReason: d.rejectReason,
    };
  });
}
