import { GraduationCap, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { fmtVisitDate } from '@/lib/format';
import type { RequestSummary } from '@/lib/types';
import { SafetyChip } from './safety-state';
import { Empty, StatusBadge, Table } from './ui';

/** The row's work button (e.g. ประเมินความเสี่ยง): same shape as ดูรายละเอียด, orange so it stands out (user, 18 ธ.ค. 2569). */
const ROW_SHAPE = 'inline-block whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold ring-1 ring-inset transition active:scale-95';
export const ACTION_BTN = `${ROW_SHAPE} bg-orange-50 text-orange-700 ring-orange-200 hover:bg-orange-500 hover:text-white hover:ring-orange-500`;
export const VIEW_BTN = `${ROW_SHAPE} bg-brand-50 text-brand-700 ring-brand-100 hover:bg-brand-600 hover:text-white hover:ring-brand-600`;

export function RequestTable({ items, offset = 0, empty = 'ยังไม่มีคำขอ', action, onDelete, canDelete, showTraining, showUnit, showPlates }: {
  items: RequestSummary[];
  offset?: number;
  empty?: string;
  /** Override the row button, e.g. to open the assessment page from the จป. queue. */
  action?: { label: string; href: (r: RequestSummary) => string };
  /** Shows a red delete button on the rows `canDelete` allows (ADMIN: all; others: their own). */
  onDelete?: (r: RequestSummary) => void;
  canDelete?: (r: RequestSummary) => boolean;
  /** show the safety test set and how many passed (จป. queue) */
  showTraining?: boolean;
  /** show the approving unit under the requester (ผู้ติดตามคำขอ follow several) */
  showUnit?: boolean;
  /** show the car plates of the request (จป. queue, user 18 ธ.ค. 2569) */
  showPlates?: boolean;
}) {
  if (!items.length) return <Empty>{empty}</Empty>;
  const href = (r: RequestSummary) => (action ? action.href(r) : `/requests/${r.id}`);
  return (
    <>
      <ul className="space-y-3 md:hidden">
        {items.map((r) => (
          <li key={r.id}>
            <Link href={href(r)} className="block rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-slate-200/80 transition active:scale-[0.99] active:bg-slate-50">
              <div className="flex items-start justify-between gap-2">
                <span className="font-semibold text-brand-700">{r.requestNo}</span>
                <span className="flex flex-col items-end gap-1"><StatusBadge status={r.status} /><SafetyChip r={r} /></span>
              </div>
              <div className="mt-1.5 text-sm text-slate-800">{r.applicantOrg}</div>
              {showPlates && !!r.vehicles?.length && <div className="mt-1 text-sm text-slate-600">รถ <b className="text-slate-800">{r.vehicles.map((v) => v.plate).join(', ')}</b></div>}
              {showTraining && <div className="mt-1.5"><TrainingCell t={r.training} /></div>}
              <div className="mt-0.5 line-clamp-2 text-sm text-slate-500">{r.purpose}</div>
              <div className="mt-2 flex flex-wrap justify-between gap-x-3 text-xs text-slate-500">
                <span>{fmtVisitDate(r)}</span>
                <span>{r.applicantName}</span>
              </div>
              {showUnit && r.approvalDepartment && <div className="mt-1 text-xs font-medium text-cyan-700">{r.approvalDepartment.name}</div>}
              {action && <div className="mt-2 text-right text-xs font-medium text-brand-700">{action.label} →</div>}
            </Link>
            {onDelete && (canDelete?.(r) ?? true) && (
              <button type="button" onClick={() => onDelete(r)} className="mt-1.5 inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50">
                <Trash2 className="h-3.5 w-3.5" /> ลบคำขอ
              </button>
            )}
          </li>
        ))}
      </ul>
      <div className="hidden md:block">
    <Table head={['ลำดับ', 'เลขที่คำขอ', 'วันที่เข้าพื้นที่', 'ผู้ขออนุญาต', 'บริษัท / หน่วยงาน', ...(showPlates ? ['ทะเบียนรถ'] : []), ...(showTraining ? ['แบบทดสอบ / อบรม'] : ['วัตถุประสงค์']), 'สถานะ', '']}>
      {items.map((r, i) => (
        <tr key={r.id}>
          <td className="px-3 py-2.5 text-slate-500">{offset + i + 1}</td>
          <td className="whitespace-nowrap px-3 py-2.5 font-medium text-brand-700">{r.requestNo}</td>
          <td className="whitespace-nowrap px-3 py-2.5">{fmtVisitDate(r)}</td>
          <td className={showPlates ? "min-w-28 px-3 py-2.5" : "whitespace-nowrap px-3 py-2.5"}>
            {r.applicantName}
            {showUnit && r.approvalDepartment && <div className="text-xs font-medium text-cyan-700">{r.approvalDepartment.name}</div>}
          </td>
          <td className="px-3 py-2.5">{r.applicantOrg}</td>
          {showPlates && (
            <td className="px-3 py-2.5 font-semibold text-slate-800">
              {r.vehicles?.length ? r.vehicles.map((v) => <div key={v.plate} className="whitespace-nowrap">{v.plate}</div>) : <span className="font-normal text-slate-400">-</span>}
            </td>
          )}
          {showTraining ? (
            <td className="px-3 py-2.5"><TrainingCell t={r.training} /></td>
          ) : (
            <td className="max-w-56 truncate px-3 py-2.5 text-slate-600" title={r.purpose}>
              {r.purpose}
            </td>
          )}
          <td className="px-3 py-2.5">
            <span className="flex flex-col items-start gap-1"><StatusBadge status={r.status} /><SafetyChip r={r} /></span>
          </td>
          <td className="whitespace-nowrap py-2.5 pl-2 pr-3 text-right">
            <Link
              href={href(r)}
              className={action ? ACTION_BTN : VIEW_BTN}
            >
              {action ? action.label : 'ดูรายละเอียด'}
            </Link>
            {onDelete && (canDelete?.(r) ?? true) && (
              <button type="button" onClick={() => onDelete(r)} title="ลบคำขอ" aria-label={`ลบคำขอ ${r.requestNo}`}
                className="ml-1.5 inline-flex rounded-full bg-red-50 p-2 align-middle text-red-600 ring-1 ring-inset ring-red-100 transition hover:bg-red-600 hover:text-white active:scale-95">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </td>
        </tr>
      ))}
    </Table>
      </div>
    </>
  );
}

/** Test set + "ผ่าน 2/3" — green when everyone passed, red otherwise. */
export function TrainingCell({ t }: { t?: RequestSummary['training'] }) {
  if (!t) return <span className="text-xs text-amber-700">ไม่ได้เลือกชุดอบรม</span>;
  const ok = t.total > 0 && t.passed >= t.total;
  return (
    <div className="min-w-0 text-xs">
      <div className="flex items-center gap-1 font-medium text-slate-700"><GraduationCap className="h-3.5 w-3.5 shrink-0 text-brand-600" /> <span className="line-clamp-2">{t.setName}</span></div>
      <span className={`mt-1 inline-block rounded-full px-2 py-0.5 font-semibold ring-1 ring-inset ${ok ? 'bg-green-50 text-green-800 ring-green-200' : 'bg-red-50 text-red-700 ring-red-200'}`}>
        {ok ? `อบรมผ่านครบ ${t.passed}/${t.total}` : `ผ่าน ${t.passed}/${t.total} · ยังไม่ครบ`}
      </span>
    </div>
  );
}
