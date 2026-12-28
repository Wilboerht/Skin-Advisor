"use client";

import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { LoadingImage } from "@/components/ui/LoadingImage";
import type { SkinTypeData } from "@/lib/result-content";
import { SkinTypeModal } from "@/components/website/SkinTypeModal";
import {
  getFactionAccent,
  getFactionIcon,
  getFactionPortraitFrame,
} from "@/components/website/faction-icons";

interface SkinTypesMobileListProps {
  types: SkinTypeData[];
  /** 透传给详情弹窗：分析等待期复用时隐藏"开始测肤"CTA */
  hideTestCTA?: boolean;
  onStartTest?: () => void;
}

/**
 * SkinTypesMobileList — 移动端派系列表（单列横排卡）
 * 窄屏下轮播侧卡露边过窄、信息密度低；2 列图鉴网格滚动过长且只有名字。
 * 改为单列横排卡：左形象 56px + 右派系名与一句简介 + 右箭头，
 * 行高约 100px，8 个派系滚动距离明显缩短、扫读性更好。
 * 纵向节奏规范：行间隙 12、卡内「名称→简介」8、简介行高 1.6（与桌面轮播卡一致）。
 * 桌面端仍由 SkinTypesClient 轮播承载。
 */
export function SkinTypesMobileList({
  types,
  hideTestCTA = false,
  onStartTest,
}: SkinTypesMobileListProps) {
  const [selected, setSelected] = useState<SkinTypeData | null>(null);

  // 视口放大到桌面端时自动关闭详情：本组件被 display:none 隐藏后，
  // 弹窗状态与滚动锁会残留（看不见弹窗但整页无法滚动），必须在此释放
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 767.98px)");
    const onChange = (e: MediaQueryListEvent) => {
      if (!e.matches) setSelected(null);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const closeDetail = () => setSelected(null);

  return (
    <>
      <ul className="space-y-3">
        {types.map((type) => {
          const Icon = getFactionIcon(type.ipKey);
          const accent = getFactionAccent(type.ipKey);
          const frame = getFactionPortraitFrame(type.ipKey);
          return (
            <li key={type.route} className="min-w-0">
              <button
                type="button"
                onClick={() => setSelected(type)}
                aria-label={`${type.typeName}（查看详情）`}
                className="group flex w-full items-center gap-3.5 rounded-[24px] bg-brand-surface-warm px-4 py-3.5 text-left transition-colors active:bg-brand-selected/60 focus-visible:bg-brand-selected/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pc:hover:bg-brand-selected/35"
              >
                <span className="relative block aspect-[3/4] w-16 shrink-0">
                  <span
                    aria-hidden="true"
                    className="absolute aspect-square -translate-x-1/2 -translate-y-1/2 rounded-full opacity-20"
                    style={{ backgroundColor: accent, ...frame.haloStyle }}
                  />
                  <LoadingImage
                    src={`/images/character/${type.ipKey}/${type.ipKey}_female.webp`}
                    alt=""
                    width={180}
                    height={240}
                    sizes="64px"
                    spinnerSize="xs"
                    className="absolute h-auto max-w-none object-contain pointer-events-none"
                    style={frame.imageStyle}
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-[15px] font-normal tracking-[0.01em] text-brand-charcoal">
                    <Icon
                      aria-hidden="true"
                      className="h-4 w-4 shrink-0"
                      style={{ color: accent }}
                      strokeWidth={1.75}
                    />
                    {type.typeName}
                  </span>
                  <span className="mt-1 line-clamp-2 text-[12.5px] font-light leading-[1.65] text-brand-ink-soft/90">
                    {type.m1.persona}
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className="flex size-[22px] shrink-0 items-center justify-center rounded-full border border-control bg-transparent text-brand-ink-soft/75 transition-colors group-hover:border-brand-charcoal/35 group-hover:text-brand-charcoal"
                >
                  <ArrowRight
                    className="size-3.5 transition-transform duration-300 group-active:translate-x-0.5 motion-reduce:transition-none"
                    strokeWidth={1.8}
                  />
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <SkinTypeModal
        data={selected}
        onClose={closeDetail}
        hideTestCTA={hideTestCTA}
        onStartTest={onStartTest}
      />
    </>
  );
}
