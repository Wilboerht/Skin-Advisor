-- 护肤顾问 AI 产品上下文：
-- advisorAiEnabled 由主站同步控制；aiFaqs 由子站运营维护。
ALTER TABLE "Product" ADD COLUMN "advisorAiEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Product" ADD COLUMN "aiFaqs" JSONB;

CREATE INDEX "Product_active_advisorAiEnabled_idx" ON "Product"("active", "advisorAiEnabled");
