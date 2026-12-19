"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** iOS 原生抽屉顶部连续圆角：extent 43px，控制点 13.25px（非普通 border-radius 圆弧）。 */
const CORNER_EXTENT = 43;
const CORNER_CONTROL = 13.25;

const SURFACE_SHADOW =
  "drop-shadow(0 18px 44px rgba(23, 62, 85, 0.2)) drop-shadow(0 1px 4px rgba(23, 62, 85, 0.04))";

export function sheetTopPath(width: number, height: number): string {
  if (!(width > 0 && height > 0)) return "";
  const scale = Math.min(1, width / (CORNER_EXTENT * 2), height / CORNER_EXTENT);
  const extent = CORNER_EXTENT * scale;
  const control = CORNER_CONTROL * scale;
  const n = (value: number) => Number(value.toFixed(3));
  return [
    `M${n(extent)} 0`,
    `L${n(width - extent)} 0`,
    `C${n(width - control)} 0 ${n(width)} ${n(control)} ${n(width)} ${n(extent)}`,
    `L${n(width)} ${n(height)}`,
    `L0 ${n(height)}`,
    `L0 ${n(extent)}`,
    `C0 ${n(control)} ${n(control)} 0 ${n(extent)} 0`,
    "Z",
  ].join(" ");
}

interface BottomSheetSurfaceProps {
  /** 与所在弹层背景同色（如 var(--dialog) / var(--card)） */
  fill?: string;
  className?: string;
}

/**
 * 移动端底部弹层背景：用 SVG 路径贴合 iOS 屏幕连续圆角并保留 drop-shadow。
 * 使用方需在移动端去掉自身 bg/圆角/阴影，并保证自身透明且建立独立层叠上下文（isolate）。
 */
export function BottomSheetSurface({
  fill = "var(--dialog)",
  className,
}: BottomSheetSurfaceProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const host = svgRef.current?.parentElement;
    if (!host) return;
    const measure = () => {
      const width = host.clientWidth;
      const height = host.clientHeight;
      setSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  const path = sheetTopPath(size.width, size.height);
  return (
    <svg
      ref={svgRef}
      aria-hidden="true"
      viewBox={`0 0 ${size.width} ${size.height}`}
      preserveAspectRatio="none"
      className={cn(
        "pointer-events-none absolute inset-0 -z-10 h-full w-full",
        className,
      )}
      style={{ filter: SURFACE_SHADOW }}
    >
      {path ? <path d={path} fill={fill} /> : null}
    </svg>
  );
}
