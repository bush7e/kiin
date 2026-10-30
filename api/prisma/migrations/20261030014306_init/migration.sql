-- CreateEnum
CREATE TYPE "RoleCode" AS ENUM ('REQUESTER', 'SAFETY', 'APPROVER', 'HR', 'SECURITY', 'ADMIN');

-- CreateEnum
CREATE TYPE "RiskLevel" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('DRAFT', 'PENDING_SAFETY', 'PENDING_APPROVAL', 'PENDING_HR', 'APPROVED', 'IN_PROGRESS', 'COMPLETED', 'RETURNED', 'REJECTED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "WorkflowStep" AS ENUM ('REQUESTER', 'SAFETY', 'APPROVER', 'HR', 'SYSTEM');

-- CreateEnum
CREATE TYPE "ActionType" AS ENUM ('CREATE', 'SUBMIT', 'RESUBMIT', 'PASS', 'APPROVE', 'REJECT', 'RETURN', 'ACKNOWLEDGE', 'CANCEL', 'ENTER', 'EXPIRE', 'COMPLETE');

-- CreateEnum
CREATE TYPE "AssessmentResult" AS ENUM ('PASS', 'RETURN');

-- CreateEnum
CREATE TYPE "GateStatus" AS ENUM ('NOT_ARRIVED', 'INSIDE', 'LEFT');

-- CreateEnum
CREATE TYPE "GateDirection" AS ENUM ('IN', 'OUT');

-- CreateEnum
CREATE TYPE "GateMethod" AS ENUM ('QR', 'MANUAL');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('IN_APP', 'EMAIL', 'LINE');

-- CreateEnum
CREATE TYPE "NewsCategory" AS ENUM ('ANNOUNCE', 'GUIDELINE', 'WARNING');

-- CreateEnum
CREATE TYPE "DocumentCategory" AS ENUM ('FORM', 'MANUAL', 'PROCEDURE');

-- CreateTable
CREATE TABLE "departments" (
    "id" SERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" SERIAL NOT NULL,
    "employeeCode" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT,
    "fullName" TEXT NOT NULL,
    "position" TEXT,
    "departmentId" INTEGER,
    "email" TEXT,
    "phone" TEXT,
    "lineUserId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "userId" INTEGER NOT NULL,
    "role" "RoleCode" NOT NULL,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("userId","role")
);

-- CreateTable
CREATE TABLE "visitor_types" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "requiresOtherText" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "visitor_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "areas" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "defaultRiskLevel" "RiskLevel" NOT NULL DEFAULT 'LOW',
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "areas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "control_measures" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "control_measures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_rules" (
    "id" SERIAL NOT NULL,
    "departmentId" INTEGER,
    "riskLevel" "RiskLevel",
    "approverUserId" INTEGER NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "approval_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_settings" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,

    CONSTRAINT "system_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "requests" (
    "id" SERIAL NOT NULL,
    "requestNo" TEXT NOT NULL,
    "requesterId" INTEGER NOT NULL,
    "departmentId" INTEGER,
    "applicantName" TEXT NOT NULL,
    "applicantOrg" TEXT NOT NULL,
    "applicantAddress" TEXT,
    "applicantPhone" TEXT,
    "visitDateFrom" DATE NOT NULL,
    "visitDateTo" DATE NOT NULL,
    "timeFrom" TEXT NOT NULL,
    "timeTo" TEXT NOT NULL,
    "visitorCount" INTEGER NOT NULL DEFAULT 0,
    "hasAttachment" BOOLEAN NOT NULL DEFAULT false,
    "purpose" TEXT NOT NULL,
    "photoRequested" BOOLEAN NOT NULL DEFAULT false,
    "photoReason" TEXT,
    "visitorTypeId" INTEGER NOT NULL,
    "visitorTypeOther" TEXT,
    "status" "RequestStatus" NOT NULL DEFAULT 'DRAFT',
    "approverId" INTEGER,
    "submittedAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "request_visitors" (
    "id" SERIAL NOT NULL,
    "requestId" INTEGER NOT NULL,
    "seq" INTEGER NOT NULL,
    "fullName" TEXT NOT NULL,
    "position" TEXT,
    "vehiclePlate" TEXT,
    "qrToken" TEXT,
    "gateStatus" "GateStatus" NOT NULL DEFAULT 'NOT_ARRIVED',

    CONSTRAINT "request_visitors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "request_areas" (
    "requestId" INTEGER NOT NULL,
    "areaId" INTEGER NOT NULL,

    CONSTRAINT "request_areas_pkey" PRIMARY KEY ("requestId","areaId")
);

-- CreateTable
CREATE TABLE "request_attachments" (
    "id" SERIAL NOT NULL,
    "requestId" INTEGER NOT NULL,
    "docSubject" TEXT,
    "docNo" TEXT,
    "docDate" DATE,
    "fileName" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "uploadedBy" INTEGER NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "request_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "request_no_sequences" (
    "yearBe" INTEGER NOT NULL,
    "lastNo" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "request_no_sequences_pkey" PRIMARY KEY ("yearBe")
);

-- CreateTable
CREATE TABLE "risk_assessments" (
    "id" SERIAL NOT NULL,
    "requestId" INTEGER NOT NULL,
    "assessorId" INTEGER NOT NULL,
    "riskLevel" "RiskLevel" NOT NULL,
    "summary" TEXT,
    "result" "AssessmentResult" NOT NULL,
    "isCurrent" BOOLEAN NOT NULL DEFAULT true,
    "assessedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "risk_assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "risk_assessment_measures" (
    "assessmentId" INTEGER NOT NULL,
    "measureId" INTEGER NOT NULL,
    "note" TEXT,

    CONSTRAINT "risk_assessment_measures_pkey" PRIMARY KEY ("assessmentId","measureId")
);

-- CreateTable
CREATE TABLE "request_actions" (
    "id" SERIAL NOT NULL,
    "requestId" INTEGER NOT NULL,
    "step" "WorkflowStep" NOT NULL,
    "action" "ActionType" NOT NULL,
    "fromStatus" "RequestStatus",
    "toStatus" "RequestStatus" NOT NULL,
    "actorId" INTEGER,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "request_actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gate_logs" (
    "id" SERIAL NOT NULL,
    "requestId" INTEGER NOT NULL,
    "visitorId" INTEGER NOT NULL,
    "direction" "GateDirection" NOT NULL,
    "loggedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "guardId" INTEGER NOT NULL,
    "gateName" TEXT,
    "vehiclePlateChecked" TEXT,
    "method" "GateMethod" NOT NULL,
    "note" TEXT,

    CONSTRAINT "gate_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "requestId" INTEGER,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL DEFAULT 'IN_APP',
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "news" (
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "category" "NewsCategory" NOT NULL DEFAULT 'ANNOUNCE',
    "publishedAt" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "news_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "documents" (
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "docCode" TEXT,
    "revision" TEXT,
    "fileName" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "category" "DocumentCategory" NOT NULL DEFAULT 'FORM',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER,
    "entity" TEXT NOT NULL,
    "entityId" TEXT,
    "action" TEXT NOT NULL,
    "oldData" JSONB,
    "newData" JSONB,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "departments_code_key" ON "departments"("code");

-- CreateIndex
CREATE UNIQUE INDEX "users_employeeCode_key" ON "users"("employeeCode");

-- CreateIndex
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");

-- CreateIndex
CREATE UNIQUE INDEX "requests_requestNo_key" ON "requests"("requestNo");

-- CreateIndex
CREATE INDEX "requests_status_visitDateFrom_idx" ON "requests"("status", "visitDateFrom");

-- CreateIndex
CREATE INDEX "requests_requesterId_createdAt_idx" ON "requests"("requesterId", "createdAt");

-- CreateIndex
CREATE INDEX "requests_approverId_status_idx" ON "requests"("approverId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "request_visitors_qrToken_key" ON "request_visitors"("qrToken");

-- CreateIndex
CREATE INDEX "request_visitors_vehiclePlate_idx" ON "request_visitors"("vehiclePlate");

-- CreateIndex
CREATE INDEX "request_visitors_fullName_idx" ON "request_visitors"("fullName");

-- CreateIndex
CREATE INDEX "request_visitors_gateStatus_idx" ON "request_visitors"("gateStatus");

-- CreateIndex
CREATE INDEX "request_actions_requestId_createdAt_idx" ON "request_actions"("requestId", "createdAt");

-- CreateIndex
CREATE INDEX "gate_logs_loggedAt_idx" ON "gate_logs"("loggedAt");

-- CreateIndex
CREATE INDEX "notifications_userId_isRead_idx" ON "notifications"("userId", "isRead");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_rules" ADD CONSTRAINT "approval_rules_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_rules" ADD CONSTRAINT "approval_rules_approverUserId_fkey" FOREIGN KEY ("approverUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_visitorTypeId_fkey" FOREIGN KEY ("visitorTypeId") REFERENCES "visitor_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_approverId_fkey" FOREIGN KEY ("approverId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_visitors" ADD CONSTRAINT "request_visitors_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_areas" ADD CONSTRAINT "request_areas_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_areas" ADD CONSTRAINT "request_areas_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "areas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_attachments" ADD CONSTRAINT "request_attachments_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_attachments" ADD CONSTRAINT "request_attachments_uploadedBy_fkey" FOREIGN KEY ("uploadedBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "risk_assessments" ADD CONSTRAINT "risk_assessments_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "risk_assessments" ADD CONSTRAINT "risk_assessments_assessorId_fkey" FOREIGN KEY ("assessorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "risk_assessment_measures" ADD CONSTRAINT "risk_assessment_measures_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "risk_assessments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "risk_assessment_measures" ADD CONSTRAINT "risk_assessment_measures_measureId_fkey" FOREIGN KEY ("measureId") REFERENCES "control_measures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_actions" ADD CONSTRAINT "request_actions_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_actions" ADD CONSTRAINT "request_actions_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gate_logs" ADD CONSTRAINT "gate_logs_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gate_logs" ADD CONSTRAINT "gate_logs_visitorId_fkey" FOREIGN KEY ("visitorId") REFERENCES "request_visitors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gate_logs" ADD CONSTRAINT "gate_logs_guardId_fkey" FOREIGN KEY ("guardId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "news" ADD CONSTRAINT "news_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
