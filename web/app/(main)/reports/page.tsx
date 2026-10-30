'use client';

import { BarChart3, Download, PieChart as PieIcon } from 'lucide-react';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, PageHeader, Spinner } from '@/components/ui';
import { useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface Month {
  month: string;
  total: number;
  approved: number;
  rejected: number;
}

const COLORS = ['#1d4ed8', '#16a34a', '#f59e0b', '#7c3aed', '#64748b'];

const monthLabel = (m: string) =>
  new Intl.DateTimeFormat('th-TH', { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(new Date(`${m}-01T00:00:00Z`));

export default function ReportsPage() {
  const { hasRole } = useAuth();
  const monthly = useApi<Month[]>('/dashboard/monthly');
  const byType = useApi<{ name: string; count: number }[]>('/dashboard/by-type');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const exportUrl = `/api/dashboard/export?${new URLSearchParams({ ...(from && { from }), ...(to && { to }) })}`;

  return (
    <>
      <PageHeader title="รายงาน" subtitle="ภาพรวมและแนวโน้มคำขอเข้าพื้นที่ 12 เดือนล่าสุด" />
      <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
        <Card title="จำนวนคำขอรายเดือน" icon={<BarChart3 className="h-5 w-5 text-brand-600" />}>
          {!monthly.data ? <Spinner /> : (
            <div className="h-80">
              <ResponsiveContainer>
                <BarChart data={monthly.data.map((m) => ({ ...m, label: monthLabel(m.month) }))}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="label" fontSize={12} />
                  <YAxis allowDecimals={false} fontSize={12} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="total" name="คำขอทั้งหมด" fill="#93c5fd" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="approved" name="อนุมัติ" fill="#16a34a" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="rejected" name="ไม่อนุมัติ" fill="#ef4444" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
        <Card title="ประเภทบุคคลภายนอก" icon={<PieIcon className="h-5 w-5 text-brand-600" />}>
          {!byType.data ? <Spinner /> : (
            <div className="h-80">
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={byType.data.filter((t) => t.count > 0)} dataKey="count" nameKey="name" innerRadius={55} outerRadius={95} paddingAngle={2}>
                    {byType.data.filter((t) => t.count > 0).map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      {hasRole('HR') && (
        <Card title="ส่งออกข้อมูล (Excel / CSV)" className="mt-5" icon={<Download className="h-5 w-5 text-brand-600" />}>
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm">วันที่เข้าพื้นที่ ตั้งแต่<input type="date" className="input mt-1" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
            <label className="text-sm">ถึง<input type="date" className="input mt-1" value={to} onChange={(e) => setTo(e.target.value)} /></label>
            <a href={exportUrl} className="inline-flex items-center gap-2 rounded-lg bg-leaf-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-800">
              <Download className="h-4 w-4" /> ดาวน์โหลด
            </a>
          </div>
          <p className="mt-2 text-xs text-slate-500">ไฟล์ CSV เปิดด้วย Excel ได้ทันที (รองรับภาษาไทย) — เว้นวันที่ว่างไว้เพื่อดึงทั้งหมด</p>
        </Card>
      )}
    </>
  );
}
