import type { Transition } from "framer-motion";

/** 拟合 iOS 原生长抽屉的临界阻尼弹簧（单位质量）。 */
export const MOBILE_SHEET_SPRING: Transition = {
  type: "spring",
  mass: 1,
  stiffness: 400,
  damping: 42,
};

/** 拖拽越界/回弹时沿用的阻尼参数，保持与开合同一套手感。 */
export const MOBILE_SHEET_DRAG_TRANSITION = {
  bounceStiffness: 400,
  bounceDamping: 42,
};

export interface SwipeSample {
  time: number;
  y: number;
}

/**
 * 计算松手瞬时速度（px/s）。
 * 仅使用最近两个采样点：停顿超过 80ms 再松手不继承之前的动量。
 */
export function releaseVelocity(samples: SwipeSample[], time: number): number {
  const last = samples.at(-1);
  const previous = samples.at(-2);
  if (!last || !previous || time - last.time > 80) return 0;
  const elapsed = last.time - previous.time;
  if (elapsed <= 0 || elapsed > 80) return 0;
  return ((last.y - previous.y) * 1000) / elapsed;
}
