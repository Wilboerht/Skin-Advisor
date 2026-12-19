import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { isPcGateExcludedPath, shouldShowPcGate } from "./pc-gate";
import { PC_GATE_BOOTSTRAP_SCRIPT } from "./pc-gate-script";

const IPHONE_UA =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const IPAD_DESKTOP_UA =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
const ANDROID_UA =
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";
const WINDOWS_UA =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
const GOOGLEBOT_UA =
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const BAIDUSPIDER_UA =
    "Mozilla/5.0 (compatible; Baiduspider/2.0; +http://www.baidu.com/search/spider.html)";

describe("isPcGateExcludedPath", () => {
    it("排除管理后台、预览与微信回调", () => {
        expect(isPcGateExcludedPath("/admin")).toBe(true);
        expect(isPcGateExcludedPath("/admin/")).toBe(true);
        expect(isPcGateExcludedPath("/admin/users")).toBe(true);
        expect(isPcGateExcludedPath("/preview")).toBe(true);
        expect(isPcGateExcludedPath("/preview/myskin")).toBe(true);
        expect(isPcGateExcludedPath("/wechat/callback")).toBe(true);
    });

    it("前台页面不排除", () => {
        expect(isPcGateExcludedPath("/")).toBe(false);
        expect(isPcGateExcludedPath("/questions")).toBe(false);
        expect(isPcGateExcludedPath("/reports/abc")).toBe(false);
        expect(isPcGateExcludedPath("/administrator")).toBe(false);
        expect(isPcGateExcludedPath("/previewer")).toBe(false);
    });
});

describe("shouldShowPcGate", () => {
    it("普通桌面浏览器显示引导页", () => {
        expect(shouldShowPcGate({ userAgent: WINDOWS_UA, maxTouchPoints: 0, pathname: "/" })).toBe(true);
    });

    it("触屏 Windows 笔记本仍视为 PC", () => {
        expect(shouldShowPcGate({ userAgent: WINDOWS_UA, maxTouchPoints: 10, pathname: "/" })).toBe(true);
    });

    it("手机与平板不显示引导页", () => {
        expect(shouldShowPcGate({ userAgent: IPHONE_UA, maxTouchPoints: 5, pathname: "/" })).toBe(false);
        expect(shouldShowPcGate({ userAgent: ANDROID_UA, maxTouchPoints: 5, pathname: "/" })).toBe(false);
        expect(shouldShowPcGate({ userAgent: IPAD_DESKTOP_UA, maxTouchPoints: 5, pathname: "/" })).toBe(false);
    });

    it("PC 端保留管理后台与预览页访问", () => {
        expect(shouldShowPcGate({ userAgent: WINDOWS_UA, maxTouchPoints: 0, pathname: "/admin" })).toBe(false);
        expect(shouldShowPcGate({ userAgent: WINDOWS_UA, maxTouchPoints: 0, pathname: "/preview/myskin" })).toBe(false);
    });

    it("搜索引擎爬虫不拦截，保证内容可收录", () => {
        expect(shouldShowPcGate({ userAgent: GOOGLEBOT_UA, maxTouchPoints: 0, pathname: "/" })).toBe(false);
        expect(shouldShowPcGate({ userAgent: BAIDUSPIDER_UA, maxTouchPoints: 0, pathname: "/" })).toBe(false);
    });
});

describe("PC_GATE_BOOTSTRAP_SCRIPT", () => {
    function runBootstrap(userAgent: string, maxTouchPoints: number, pathname: string) {
        let value: string | null = null;
        const context = {
            navigator: { userAgent, maxTouchPoints },
            location: { pathname },
            document: {
                documentElement: {
                    setAttribute(name: string, attrValue: string) {
                        if (name === "data-pc-gate") value = attrValue;
                    },
                },
            },
        };
        vm.runInNewContext(PC_GATE_BOOTSTRAP_SCRIPT, context);
        return value;
    }

    it("与 TS 判定逻辑保持一致", () => {
        expect(runBootstrap(WINDOWS_UA, 0, "/")).toBe("on");
        expect(runBootstrap(WINDOWS_UA, 0, "/admin")).toBeNull();
        expect(runBootstrap(WINDOWS_UA, 0, "/admin/")).toBeNull();
        expect(runBootstrap(WINDOWS_UA, 0, "/preview/myskin")).toBeNull();
        expect(runBootstrap(IPHONE_UA, 5, "/")).toBeNull();
        expect(runBootstrap(IPAD_DESKTOP_UA, 5, "/")).toBeNull();
        expect(runBootstrap(GOOGLEBOT_UA, 0, "/")).toBeNull();
    });
});
