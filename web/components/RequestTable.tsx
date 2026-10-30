import Link from 'next/link';
import { fmtVisitDate } from '@/lib/format';
import type { RequestSummary } from '@/lib/types';
import { Empty, StatusBadge, Table } from './ui';

export function RequestTable({ items, offset = 0, empty = 'ยังไม่มีคำขอ', action }: {
  items: RequestSummary[];
  offset?: number;
  empty?: string;
  /** Override the row button, e.g. to open the assessment page from the จป. queue. */
  action?: { label: string; href: (r: RequestSummary) => string };
}) {
  if (!items.length) return <Empty>{empty}</Empty>;
  return (
    <Table head={['ลำดับ', 'เลขที่คำขอ', 'วันที่เข้าพื้นที่', 'ผู้ขออนุญาต', 'บริษัท / หน่วยงาน', 'วัตถุประสงค์', 'สถานะ', '']}>
      {items.map((r, i) => (
        <tr key={r.id} className="hover:bg-slate-50">
          <td className="px-3 py-2.5 text-slate-500">{offset + i + 1}</td>
          <td className="whitespace-nowrap px-3 py-2.5 font-medium text-brand-700">{r.requestNo}</td>
          <td className="whitespace-nowrap px-3 py-2.5">{fmtVisitDate(r)}</td>
          <td className="whitespace-nowrap px-3 py-2.5">{r.applicantName}</td>
          <td className="px-3 py-2.5">{r.applicantOrg}</td>
          <td className="max-w-56 truncate px-3 py-2.5 text-slate-600" title={r.purpose}>
            {r.purpose}
          </td>
          <td className="px-3 py-2.5">
            <StatusBadge status={r.status} />
          </td>
          <td className="px-3 py-2.5 text-right">
            <Link
              href={action ? action.href(r) : `/requests/${r.id}`}
              className="whitespace-nowrap rounded-md border border-brand-100 bg-brand-50 px-3 py-1 text-xs font-medium text-brand-700 hover:bg-brand-100"
            >
              {action?.label ?? 'ดูรายละเอียด'}
            </Link>
          </td>
        </tr>
      ))}
    </Table>
  );
}
