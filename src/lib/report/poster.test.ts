import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { renderReportPoster } from "./poster";

const baseInput = {
    persona: "guardian",
    gender: "female",
    nickname: "测试用户",
    score: 82,
    percentile: 76,
    sampleSize: 320,
    testDate: "2026-11-12T00:00:00.000Z",
    reportId: "sess-test-1234",
    advice: ["先修护屏障", "坚持防晒"],
};

describe("renderReportPoster", () => {
    it("生成新版 1440×1920 JPEG，qr/noqr 均固定使用同一模板", async () => {
        const qr = await renderReportPoster({ ...baseInput, variant: "qr" });
        const noqr = await renderReportPoster({ ...baseInput, variant: "noqr" });

        for (const buffer of [qr, noqr]) {
            expect(buffer.length).toBeGreaterThan(10_000);
            expect(buffer.subarray(0, 3).toString("hex")).toBe("ffd8ff");
        }
        const meta = await sharp(qr).metadata();
        expect(meta.width).toBe(1440);
        expect(meta.height).toBe(1920);
        expect(meta.format).toBe("jpeg");
        expect(qr.equals(noqr)).toBe(true);
    });

    it("缺失分数、百分位、建议与昵称时仍输出完整字段占位", async () => {
        const buffer = await renderReportPoster({
            persona: "sensitive",
            gender: "male",
            variant: "qr",
            score: undefined,
            percentile: null,
            advice: [],
            nickname: "",
        });
        expect(buffer.length).toBeGreaterThan(10_000);
        const meta = await sharp(buffer).metadata();
        expect(meta.width).toBe(1440);
        expect(meta.height).toBe(1920);
    });

    it("按派系与性别选择对应背景模板", async () => {
        const female = await renderReportPoster({ ...baseInput, persona: "sensitive", gender: "female" });
        const male = await renderReportPoster({ ...baseInput, persona: "sensitive", gender: "male" });
        const guardian = await renderReportPoster({ ...baseInput, persona: "guardian", gender: "female" });

        expect(female.equals(male)).toBe(false);
        expect(female.equals(guardian)).toBe(false);
        expect(male.equals(guardian)).toBe(false);
    });

    it("poster font files are bundled as OTF (no system CJK font dependency)", () => {
        for (const name of ["SourceHanSansCN-Regular.otf", "SourceHanSansCN-Bold-Digits.otf"]) {
            const file = path.join(process.cwd(), "public", "fonts", "poster", name);
            expect(fs.existsSync(file)).toBe(true);
            expect(fs.readFileSync(file).subarray(0, 4).toString("ascii")).toBe("OTTO");
        }
    });

    it("renders dynamic nickname/advice text and escapes Pango markup safely", async () => {
        const special = await renderReportPoster({
            ...baseInput,
            nickname: "A&B<测试>'x'\"y\"",
            advice: ["含<特殊>&字符的建议", "第二条建议"],
        });
        const other = await renderReportPoster({
            ...baseInput,
            nickname: "另一位用户",
            advice: ["不同的护理建议"],
        });
        expect(special.length).toBeGreaterThan(10_000);
        expect(other.length).toBeGreaterThan(10_000);
        expect(special.equals(other)).toBe(false);
    });
});
