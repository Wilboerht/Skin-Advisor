"use client";

import type { CSSProperties } from "react";
import Image from "next/image";
import { Headset, Loader2, NotebookPen, ScanFace } from "lucide-react";

interface HomeFeatureCardsProps {
  onStartTest: () => void;
  onOpenProfile: () => void;
  onOpenAdvisor: () => void;
  /** 点击开始后等待限额/授权校验期间展示加载态 */
  isStarting?: boolean;
  /** 会话未就绪时点击专属顾问，等待登录态期间展示加载态 */
  isOpeningAdvisor?: boolean;
}

const cardBaseClass =
  "hero-card group absolute flex flex-col rounded-[26px] border border-white/70 text-left text-brand-charcoal shadow-card cursor-pointer sm:rounded-[32px] sm:px-9 sm:pt-8 sm:pb-7 pc:rounded-[6.78cqh] pc:px-[8.814cqh] pc:pt-[6.78cqh] pc:pb-[5.424cqh]";

const cardStyle = (rotate: string) => ({ "--card-rotate": rotate } as CSSProperties);

const ribbonClass =
  "absolute flex items-center justify-center";
const ribbonInnerClass = "relative z-10 h-9 w-9 -translate-y-[2px] sm:h-10 sm:w-10 sm:-translate-y-[5px] pc:h-[8.814cqh] pc:w-[8.814cqh] pc:-translate-y-[2.542cqh]";

export function BookmarkShape({ fill = "#E5C8B5" }: { fill?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 142 195"
      fill="none"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 h-full w-full"
      style={{ filter: "drop-shadow(0 6px 14px rgba(70, 64, 45, 0.12))" }}
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M141.745 194.474L70.8724 151.257L0 194.474V21.6082C0 15.8773 2.1334 10.3812 5.93087 6.32889C9.72834 2.27657 14.8788 0 20.2493 0H121.496C126.866 0 132.016 2.27657 135.814 6.32889C139.611 10.3812 141.745 15.8773 141.745 21.6082V194.474Z"
        fill={fill}
      />
    </svg>
  );
}

export function HomeFeatureCards({ onStartTest, onOpenProfile, onOpenAdvisor, isStarting = false, isOpeningAdvisor = false }: HomeFeatureCardsProps) {
  return (
    <div
      className="hero-card-fan relative isolate mx-auto h-[350px] w-full max-w-[380px] shrink-0 select-none sm:h-[410px] sm:max-w-[460px] pc:mx-0 pc:max-w-none"
      aria-label="肌智派服务入口"
    >
      <div aria-hidden="true" className="absolute left-[15%] top-[8%] h-[78%] w-[70%] rounded-full bg-[radial-gradient(closest-side,rgba(221,227,234,0.55),rgba(221,227,234,0))]" />

      <button
        type="button"
        onClick={onOpenAdvisor}
        disabled={isOpeningAdvisor}
        aria-busy={isOpeningAdvisor || undefined}
        aria-label={isOpeningAdvisor ? "正在打开专属顾问" : "联系专属顾问"}
        aria-haspopup="dialog"
        style={cardStyle("-33deg")}
        className={`${cardBaseClass} left-0 top-[18%] z-10 h-[80%] w-[46%] justify-start bg-[#C8D1DE] px-7 pt-6 pb-5 pc:left-[22%] pc:top-[24%] disabled:cursor-wait`}
      >
        <span
          aria-hidden="true"
          className={`${ribbonClass} -top-[13px] right-[9%] h-[58px] w-[50px] text-[#5A4440] sm:-top-[16px] sm:h-[70px] sm:w-[58px] pc:-top-[8.475cqh] pc:h-[25.424cqh] pc:w-[20cqh]`}
        >
          <BookmarkShape fill="#9BA9BE" />
          {isOpeningAdvisor ? (
            <Loader2 className={`${ribbonInnerClass} animate-spin`} strokeWidth={2.25} />
          ) : (
            <Headset className={ribbonInnerClass} strokeWidth={2.25} />
          )}
        </span>
        <span className="block">
          <span className="block text-[27px] font-semibold leading-[1.12] tracking-[0.06em] text-brand-primary sm:text-[29px] pc:text-[clamp(24px,7.8cqh,46px)]">专属顾问</span>
          <span className="mt-1 block text-[14px] font-light leading-[1.4] tracking-[0.02em] text-brand-charcoal-light sm:text-[15px] pc:text-[clamp(14px,4cqh,24px)] pc:leading-[1.3]">Personal Advisor</span>
        </span>
      </button>

      <button
        type="button"
        onClick={onStartTest}
        disabled={isStarting}
        aria-busy={isStarting || undefined}
        aria-label={isStarting ? "正在检查测肤资格" : "开始在线测肤"}
        style={cardStyle("-11deg")}
        className={`${cardBaseClass} hero-card-center left-[27%] top-0 z-20 h-[80%] w-[46%] bg-[#F4E9D7] px-7 pt-6 pb-5 pc:left-[31%] disabled:cursor-wait`}
      >
        <span
          aria-hidden="true"
          className={`${ribbonClass} -top-[13px] right-[9%] h-[64px] w-[54px] text-[#6B4A33] sm:-top-[16px] sm:h-[76px] sm:w-[62px] pc:-top-[8.475cqh] pc:h-[28.814cqh] pc:w-[22.373cqh]`}
        >
          <BookmarkShape fill="#E5C8B5" />
          {isStarting ? (
            <Loader2 className={`${ribbonInnerClass} animate-spin`} strokeWidth={2.25} />
          ) : (
            <ScanFace className={ribbonInnerClass} strokeWidth={2.25} />
          )}
        </span>
        <span className="block pt-14 sm:pt-16 pc:pt-0">
          <span className="block text-[27px] font-semibold leading-[1.12] tracking-[0.06em] text-brand-primary sm:text-[29px] pc:text-[clamp(24px,7.8cqh,46px)]">在线测肤</span>
          <span className="mt-1 block text-[14px] font-light leading-[1.4] tracking-[0.02em] text-brand-charcoal-light sm:text-[15px] pc:text-[clamp(14px,4cqh,24px)] pc:leading-[1.3]">Skin Test</span>
        </span>
        <span className="mt-5 block text-[14px] leading-[1.7] text-brand-charcoal-light sm:mt-7 sm:text-[15px] pc:mt-[4cqh] pc:text-[clamp(13px,1.04vw,20px)] pc:leading-[1.7]">
          <span className="block">AI 面部分析</span>
          <span className="block">生成专属肌肤报告</span>
        </span>
        <Image
          src="/images/jzp-eyebrow.png"
          alt="肌智派"
          width={256}
          height={156}
          sizes="(min-width: 1024px) 120px, 72px"
          className="mt-5 h-14 w-auto self-start object-contain pc:mt-[4cqh] pc:h-[clamp(48px,14cqh,88px)]"
        />
        <span className="mt-5 block pc:mt-[5cqh]">
          <span className="flex flex-col items-start gap-2">
            <span className="rounded-md bg-[#CCAB9E] px-2.5 py-1.5 text-[11px] tracking-[0.04em] text-white sm:text-[12px] pc:rounded-[1.356cqh] pc:px-[2.034cqh] pc:py-[1.356cqh] pc:text-[clamp(12px,0.83vw,16px)]"># 派系鉴定</span>
            <span className="rounded-md bg-[#E5C8B5] px-2.5 py-1.5 text-[11px] tracking-[0.04em] text-white sm:text-[12px] pc:rounded-[1.356cqh] pc:px-[2.034cqh] pc:py-[1.356cqh] pc:text-[clamp(12px,0.83vw,16px)]"># 专属测肤报告</span>
          </span>
        </span>
      </button>

      <button
        type="button"
        onClick={onOpenProfile}
        aria-label="查看护肤档案"
        aria-haspopup="dialog"
        style={cardStyle("11deg")}
        className={`${cardBaseClass} left-[54%] top-[12%] z-30 h-[80%] w-[46%] bg-[#D4C5B3] px-7 pt-6 pb-5 pc:left-[44%] pc:top-[27%]`}
      >
        <span
          aria-hidden="true"
          className={`${ribbonClass} -top-[13px] right-[9%] h-[58px] w-[50px] text-[#4C3A33] sm:-top-[16px] sm:h-[70px] sm:w-[58px] pc:-top-[8.475cqh] pc:h-[25.424cqh] pc:w-[20cqh]`}
        >
          <BookmarkShape fill="#A49082" />
          <NotebookPen className={ribbonInnerClass} strokeWidth={2.25} />
        </span>
        <span className="block pt-14 sm:pt-16 pc:pt-0">
          <span className="block text-[27px] font-semibold leading-[1.12] tracking-[0.06em] text-brand-primary sm:text-[29px] pc:text-[clamp(24px,7.8cqh,46px)]">护肤档案</span>
          <span className="mt-1 block whitespace-nowrap text-[14px] font-light leading-[1.4] tracking-[0.02em] text-brand-charcoal-light sm:text-[15px] pc:text-[clamp(14px,4cqh,24px)] pc:leading-[1.3]">Skincare Profile</span>
        </span>
        <span className="mt-5 block text-[14px] leading-[1.7] text-brand-charcoal-light sm:mt-7 sm:text-[15px] pc:mt-[4cqh] pc:text-[clamp(13px,1.04vw,20px)] pc:leading-[1.7]">
          <span className="block">完成每日打卡</span>
          <span className="block">查看肌肤变化</span>
        </span>
        <span className="mt-5 block pc:mt-[5cqh]">
          <span className="rounded-md bg-[#B5A99D] px-2.5 py-1.5 text-[11px] tracking-[0.04em] text-white sm:text-[12px] pc:rounded-[1.356cqh] pc:px-[2.034cqh] pc:py-[1.356cqh] pc:text-[clamp(12px,0.83vw,16px)]"># 每日打卡</span>
        </span>
      </button>
    </div>
  );
}
