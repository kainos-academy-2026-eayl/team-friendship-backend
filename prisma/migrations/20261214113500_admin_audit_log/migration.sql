-- CreateTable
CREATE TABLE "AdminAuditLog" (
    "auditLogID" SERIAL NOT NULL,
    "staffID" INTEGER,
    "actorEmail" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityID" INTEGER,
    "description" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminAuditLog_pkey" PRIMARY KEY ("auditLogID")
);

-- CreateIndex
CREATE INDEX "AdminAuditLog_createdAt_idx" ON "AdminAuditLog"("createdAt");

-- CreateIndex
CREATE INDEX "AdminAuditLog_staffID_idx" ON "AdminAuditLog"("staffID");

-- AddForeignKey
ALTER TABLE "AdminAuditLog" ADD CONSTRAINT "AdminAuditLog_staffID_fkey" FOREIGN KEY ("staffID") REFERENCES "Staff"("staffID") ON DELETE SET NULL ON UPDATE CASCADE;

