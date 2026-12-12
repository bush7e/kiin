-- Approval units given by the customer (12 ธ.ค. 2569): the form's "ฝ่ายที่บุคคลภายนอกจะไปทำงาน" list is exactly these 10,
-- some are ฝ่าย and some are ส่วน. Codes APV-xx keep the customer's order; /master/divisions lists only these once they exist.
INSERT INTO "departments" ("code", "name", "isActive") VALUES
  ('APV-01', 'ฝ่ายบริหารทรัพยากรมนุษย์', true),
  ('APV-02', 'ส่วนวิศวกรรม', true),
  ('APV-03', 'ส่วนกระบวนการผลิต', true),
  ('APV-04', 'ส่วนบริหารเครื่องจักรกลการเกษตร', true),
  ('APV-05', 'ฝ่ายบัญชี', true),
  ('APV-06', 'ส่วนจัดซื้อ', true),
  ('APV-07', 'ฝ่ายธุรการ', true),
  ('APV-08', 'ฝ่ายบริหารคลังสินค้า', true),
  ('APV-09', 'ฝ่ายรัฐกิจสัมพันธ์และหลักทรัพย์', true),
  ('APV-10', 'ฝ่ายการเงิน', true)
ON CONFLICT ("code") DO NOTHING;
