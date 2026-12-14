import Image from "next/image";
import { FOOTER_LINK_CLASS, FOOTER_TEXT_CLASS } from "@/components/website/footer-styles";

const CURRENT_YEAR = new Date().getFullYear();

/**
 * 全站共享页脚：版权 + 隐私政策/服务条款 + ICP 备案 + 公网安备。
 * 隐私政策/服务条款直达主站：子站 /privacy、/terms 仅做 308，不再承载法务全文。
 * 移动端同样展示全部链接（小字号排版），文字对比度满足 WCAG AA。
 * 文字样式统一走 footer-styles 规范（12px / font-light / 0.12em / muted 色系）；
 * 首页全屏布局使用独立的 HomepageFooter，同样复用该规范。
 */
export function SiteFooter() {
  return (
    <footer className="px-6 pt-[var(--chrome-edge-gutter)] pb-[calc(var(--chrome-edge-gutter)+env(safe-area-inset-bottom,0px))] text-center">
      <div className={`flex flex-col items-center justify-center gap-2 ${FOOTER_TEXT_CLASS}`}>
        {/* 版权与政策链接同一行（窄屏自动换行居中）；移动端版权用简写避免拥挤 */}
        <nav aria-label="法律信息" className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
          <p suppressHydrationWarning>
            <span className="hidden sm:inline">© {CURRENT_YEAR} NIHPLOD. All Rights Reserved.</span>
            <span className="sm:hidden">© {CURRENT_YEAR} NIHPLOD</span>
          </p>
          <span aria-hidden="true" className="text-muted-foreground">·</span>
          <a
            href="https://nihplod.cn/privacy"
            target="_blank"
            rel="noopener noreferrer"
            className={FOOTER_LINK_CLASS}
          >
            隐私政策
          </a>
          <span aria-hidden="true" className="text-muted-foreground">·</span>
          <a
            href="https://nihplod.cn/terms"
            target="_blank"
            rel="noopener noreferrer"
            className={FOOTER_LINK_CLASS}
          >
            服务条款
          </a>
        </nav>
        <div className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-3">
          <a
            href="https://beian.miit.gov.cn/"
            target="_blank"
            rel="noopener noreferrer"
            className={FOOTER_LINK_CLASS}
          >
            沪ICP备2026014764号-1
          </a>
          <span aria-hidden="true" className="hidden sm:inline text-muted-foreground">|</span>
          <a
            href="http://www.beian.gov.cn/portal/registerSystemInfo"
            target="_blank"
            rel="noopener noreferrer"
            className={`flex items-center gap-1 ${FOOTER_LINK_CLASS}`}
          >
            <Image src="/images/beian.webp" alt="" width={12} height={12} className="shrink-0 opacity-80" />
            <span>沪公网安备31010702010178号</span>
          </a>
        </div>
      </div>
    </footer>
  );
}
