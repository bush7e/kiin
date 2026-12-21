// สลับธีมสีของระบบด้วยคำสั่งเดียว (ย้อนกลับธีมเดิมได้ทุกเมื่อ)
//
//   node themes/apply-theme.mjs navy-classic   ← ธีมเดิม (น้ำเงินกรมท่า)
//   node themes/apply-theme.mjs sky-bright     ← ธีมฟ้าสดใส
//   node themes/apply-theme.mjs                ← แสดงรายชื่อธีม
//
// (รันจากโฟลเดอร์ web/) สคริปต์แก้เฉพาะ 4 จุดนี้ ไม่แตะโค้ดหน้าอื่น:
//   1) โทเคนสี --color-brand-* / navy-* / leaf-* และสีพื้นหลัง body ใน app/globals.css
//   2) themeColor (แถบเบราว์เซอร์บนมือถือ) ใน app/layout.tsx
//   3) สีหลักของกราฟรายงาน 2 จุดใน app/(main)/reports/page.tsx
// สีสถานะ (ส้ม แดง เขียว ฯลฯ) ไม่เปลี่ยนตามธีม
//   node themes/apply-theme.mjs neon           ← ธีมม่วงไฟฟ้า-นีออน (ใช้อยู่ 19 ธ.ค. 2569)
import { readFileSync, writeFileSync } from 'node:fs';

export const THEMES = {
  'navy-classic': {
    label: 'น้ำเงินกรมท่า (เดิม)',
    tokens: {
      'brand-50': '#eff6ff', 'brand-100': '#dbeafe', 'brand-500': '#2563eb', 'brand-600': '#1d4ed8', 'brand-700': '#1e40af',
      'navy-800': '#0f2a5c', 'navy-900': '#0b1f45',
      'leaf-500': '#16a34a', 'leaf-600': '#15803d',
    },
    bodyBg: '#f1f5fb',
    themeColor: '#0f2a5c',
    chart: '#1d4ed8',
  },
  'neon': {
    label: 'ม่วงไฟฟ้า-นีออน (Gen Z)',
    // accent-a/b/c = the cyan → violet → pink line and glow on the dark bands, accent-icon = icons there. The other themes have none.
    tokens: {
      'brand-50': '#f4f2ff', 'brand-100': '#e8e3ff', 'brand-200': '#d2c8ff', 'brand-300': '#b0a0ff', 'brand-400': '#8b72ff',
      'brand-500': '#6d4bff', 'brand-600': '#5932ea', 'brand-700': '#4722c2',
      'navy-800': '#1f1658', 'navy-900': '#120c3a',
      'accent-a': '#22d3ee', 'accent-b': '#a78bfa', 'accent-c': '#ff5fa8', 'accent-icon': '#8af3ff',
      'leaf-500': '#16a34a', 'leaf-600': '#15803d',
    },
    bodyBg: '#f7f6ff',
    themeColor: '#1f1658',
    chart: '#5932ea',
  },
  'sky-bright': {
    label: 'ฟ้าสดใส (Sky)',
    tokens: {
      'brand-50': '#f0f9ff', 'brand-100': '#e0f2fe', 'brand-200': '#bae6fd', 'brand-300': '#7dd3fc', 'brand-400': '#38bdf8',
      'brand-500': '#0ea5e9', 'brand-600': '#0284c7', 'brand-700': '#0369a1',
      'navy-800': '#0e3a5f', 'navy-900': '#0c2d48',
      'leaf-500': '#16a34a', 'leaf-600': '#15803d',
    },
    bodyBg: '#eef6fb',
    themeColor: '#0e3a5f',
    chart: '#0284c7',
  },
  'ocean': {
    label: 'ฟ้าอมเขียว (Ocean)',
    tokens: {
      'brand-50': '#ecfeff', 'brand-100': '#cffafe', 'brand-200': '#a5f3fc', 'brand-300': '#67e8f9', 'brand-400': '#22d3ee',
      'brand-500': '#06b6d4', 'brand-600': '#0e7490', 'brand-700': '#155e75',
      'navy-800': '#0b4a5f', 'navy-900': '#083344',
      'leaf-500': '#16a34a', 'leaf-600': '#15803d',
    },
    bodyBg: '#eef7f9',
    themeColor: '#0b4a5f',
    chart: '#0e7490',
  },
  'royal': {
    label: 'น้ำเงินรอยัล (Royal)',
    tokens: {
      'brand-50': '#eff6ff', 'brand-100': '#dbeafe', 'brand-200': '#bfdbfe', 'brand-300': '#93c5fd', 'brand-400': '#60a5fa',
      'brand-500': '#3b82f6', 'brand-600': '#2563eb', 'brand-700': '#1d4ed8',
      'navy-800': '#1e3a8a', 'navy-900': '#12307a',
      'leaf-500': '#16a34a', 'leaf-600': '#15803d',
    },
    bodyBg: '#f0f5fd',
    themeColor: '#1e3a8a',
    chart: '#2563eb',
  },
  'slate-blue': {
    label: 'เทาน้ำเงิน (Slate blue)',
    tokens: {
      'brand-50': '#edf2ff', 'brand-100': '#dbe4ff', 'brand-200': '#bac8ff', 'brand-300': '#91a7ff', 'brand-400': '#748ffc',
      'brand-500': '#5c7cfa', 'brand-600': '#3b5bdb', 'brand-700': '#364fc7',
      'navy-800': '#27364d', 'navy-900': '#1e293b',
      'leaf-500': '#16a34a', 'leaf-600': '#15803d',
    },
    bodyBg: '#f1f4f9',
    themeColor: '#27364d',
    chart: '#3b5bdb',
  },
  'indigo': {
    label: 'ครามม่วง (Indigo)',
    tokens: {
      'brand-50': '#eef2ff', 'brand-100': '#e0e7ff', 'brand-200': '#c7d2fe', 'brand-300': '#a5b4fc', 'brand-400': '#818cf8',
      'brand-500': '#6366f1', 'brand-600': '#4f46e5', 'brand-700': '#4338ca',
      'navy-800': '#2e2a6b', 'navy-900': '#1e1b4b',
      'leaf-500': '#16a34a', 'leaf-600': '#15803d',
    },
    bodyBg: '#f3f4fb',
    themeColor: '#2e2a6b',
    chart: '#4f46e5',
  },
  'emerald': {
    label: 'เขียวมรกต (Emerald)',
    tokens: {
      'brand-50': '#ecfdf5', 'brand-100': '#d1fae5', 'brand-200': '#a7f3d0', 'brand-300': '#6ee7b7', 'brand-400': '#34d399',
      'brand-500': '#10b981', 'brand-600': '#047857', 'brand-700': '#065f46',
      'navy-800': '#0f3d31', 'navy-900': '#0a2e25',
      'leaf-500': '#22c55e', 'leaf-600': '#16a34a',
    },
    bodyBg: '#eff6f2',
    themeColor: '#0f3d31',
    chart: '#047857',
  },
};

const name = process.argv[2];
if (!name || !THEMES[name]) {
  console.log('ธีมที่มี:\n' + Object.entries(THEMES).map(([k, t]) => `  ${k.padEnd(14)} ${t.label}`).join('\n'));
  process.exit(name ? 1 : 0);
}
const t = THEMES[name];

function edit(file, fn) {
  const before = readFileSync(file, 'utf8');
  const after = fn(before);
  if (after === before) { console.log(`  ไม่มีการเปลี่ยนแปลง: ${file}`); return; }
  // บน Windows เว็บ dev (กำลังเฝ้าไฟล์) อาจล็อกไฟล์ชั่วขณะ จึงลองเขียนซ้ำสองสามครั้ง
  for (let i = 0; ; i++) {
    try { writeFileSync(file, after); return; } catch (e) {
      if (i >= 5) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300);
    }
  }
}
function mustReplace(src, re, to, what) {
  if (!re.test(src)) throw new Error(`หาจุดที่จะแก้ไม่เจอ: ${what}`);
  return src.replace(re, to);
}

edit('app/globals.css', (s) => {
  const lines = Object.entries(t.tokens).map(([k, v]) => `  --color-${k}: ${v};`).join('\n') + '\n';
  s = mustReplace(s, /  --color-brand-50:[\s\S]*?--color-leaf-600:[^\n]*\n/, () => lines, 'โทเคนสีใน @theme');
  return mustReplace(s, /(body \{[^}]*?background:\s*)#[0-9a-fA-F]{6}/, `$1${t.bodyBg}`, 'สีพื้นหลัง body');
});
edit('app/layout.tsx', (s) => mustReplace(s, /themeColor: '#[0-9a-fA-F]{6}'/, `themeColor: '${t.themeColor}'`, 'themeColor'));
edit('app/(main)/reports/page.tsx', (s) => {
  s = mustReplace(s, /(const COLORS = \[')#[0-9a-fA-F]{6}/, `$1${t.chart}`, 'COLORS[0]');
  return mustReplace(s, /(color = ')#[0-9a-fA-F]{6}/, `$1${t.chart}`, 'RankBars default color');
});
console.log(`ใช้ธีม "${t.label}" แล้ว — เว็บ (npm run dev) จะอัปเดตเอง ถ้ายังไม่เปลี่ยนให้รีเฟรชหน้า`);
