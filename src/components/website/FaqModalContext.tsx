"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

interface FaqModalContextType {
  /** 当前是否打开常见问题抽屉 */
  isOpen: boolean;
  openFaq: () => void;
  closeFaq: () => void;
}

const FaqModalContext = createContext<FaqModalContextType | undefined>(undefined);

/**
 * FaqModalProvider — 常见问题抽屉的全局开关（与 LegalDocModalContext 同构）
 * 入口：顶栏/页脚常见问题、报告菜单、/faq 旧链接跳转等；
 * 弹层本体经 FaqModalGate 懒挂载于根 layout。
 */
export function FaqModalProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);

  const openFaq = useCallback(() => setIsOpen(true), []);
  const closeFaq = useCallback(() => setIsOpen(false), []);

  const value = useMemo(
    () => ({ isOpen, openFaq, closeFaq }),
    [isOpen, openFaq, closeFaq],
  );

  return <FaqModalContext.Provider value={value}>{children}</FaqModalContext.Provider>;
}

export function useFaqModal() {
  const context = useContext(FaqModalContext);
  if (!context) throw new Error("useFaqModal must be used within FaqModalProvider");
  return context;
}
