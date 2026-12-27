import { describe, expect, it } from "vitest";
import { buildRetestReminderIcs } from "./retest-reminder";

function unfold(ics: string): string {
    return ics.replace(/\r\n[ \t]/g, "");
}

describe("buildRetestReminderIcs", () => {
    it("生成共享复测周期后的 ICS 事件", () => {
        const ics = buildRetestReminderIcs({
            analyzedAt: "2026-11-11T02:00:00.000Z",
            sessionId: "abc-123",
            focus: ["色斑控制度", "屏障耐受度"],
        });
        const content = unfold(ics);
        expect(content).toContain("BEGIN:VCALENDAR");
        expect(content).toContain("SUMMARY:肌智派复测提醒");
        expect(content).toContain("DTSTART;TZID=Asia/Shanghai:20261209T100000");
        expect(content).toContain("复测重点：色斑控制度、屏障耐受度");
        expect(content).toContain("UID:retest-abc-123@smart.nihplod.cn");
    });

    it("包含上海时区定义，且所有物理行不超过 75 字节", () => {
        const ics = buildRetestReminderIcs({
            analyzedAt: "2026-11-11T02:00:00.000Z",
            focus: ["色斑控制度", "屏障耐受度", "肤色均匀度"],
        });
        expect(ics).toContain("BEGIN:VTIMEZONE");
        expect(ics).toContain("TZID:Asia/Shanghai");
        expect(ics.endsWith("\r\n")).toBe(true);
        for (const line of ics.split("\r\n")) {
            expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(75);
        }
    });

    it("折行后继续行以空格开头，展开后内容完整", () => {
        const ics = buildRetestReminderIcs({ focus: ["屏障耐受度"] });
        expect(ics).toContain("\r\n ");
        expect(unfold(ics)).toContain("复测重点：屏障耐受度");
    });

    it("无效日期/无参数也能生成", () => {
        const ics = buildRetestReminderIcs({ analyzedAt: "not-a-date" });
        expect(ics).toContain("BEGIN:VEVENT");
        expect(ics).toContain("END:VCALENDAR");
    });
});
