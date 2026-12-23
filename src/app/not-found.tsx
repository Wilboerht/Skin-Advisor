import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "404 - 页面未找到",
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-brand-canvas px-6 py-10 text-center">
      <div className="flex w-full max-w-[320px] flex-col items-center">
        <span className="font-sans text-[32px] font-light leading-none tracking-[0.12em] text-brand-ink-soft/70">
          404
        </span>
        <h1 className="mt-5 font-sans text-[18px] font-normal leading-[1.5] tracking-[0.04em] text-brand-charcoal">
          页面未找到
        </h1>
        <p className="mt-2 text-[12.5px] font-light leading-[1.7] tracking-[0.03em] text-brand-ink-soft">
          页面可能已移动或暂时不可用
        </p>
        <Link
          href="/"
          className="mt-7 inline-flex h-11 min-w-[148px] items-center justify-center rounded-full bg-brand-selected px-8 text-[13.5px] font-normal tracking-[0.04em] text-brand-charcoal transition-colors hover:bg-brand-selected/85 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-charcoal/25 focus-visible:ring-offset-2 motion-reduce:transition-none"
        >
          返回首页
        </Link>
      </div>
    </div>
  );
}
