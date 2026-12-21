-- สีบัตรที่พนักงานเลือกตอนสร้างลิงก์ (user, 21 ธ.ค. 2569): true = บัตรเหลือง (ต้องอบรม), false = บัตรเขียว (ไม่ต้องอบรม)
ALTER TABLE "visitor_invites" ADD COLUMN "factoryAccess" BOOLEAN;
