"use client";

import {
    Copy,
    Check,
    Terminal,
    History,
    ArrowRight,
    ShieldCheck,
} from "lucide-react";
import { useState, useRef, useEffect } from "react";
import { useToast } from "@/components/ui/Toast";
import { AdminModal } from "@/components/ui/AdminModal";
import { useMounted } from "@/hooks/use-mounted";
import { formatBeijingDateTime } from "@/lib/time";

interface AuditLogEntry {
    id: string;
    action: string;
    resource: string;
    resourceId: string | null;
    details: Record<string, unknown> | null;
    ip: string | null;
    createdAt: string;
}

interface LogDetailModalProps {
    isOpen: boolean;
    onClose: () => void;
    log: AuditLogEntry | null;
}

export function LogDetailModal({ isOpen, onClose, log }: LogDetailModalProps) {
    const [copied, setCopied] = useState(false);
    const toast = useToast();
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const mounted = useMounted();

    useEffect(() => {
        if (!isOpen && timerRef.current) {
            clearTimeout(timerRef.current);
            timerRef.current = null;
        }
        return () => {
            if (timerRef.current) {
                clearTimeout(timerRef.current);
                timerRef.current = null;
            }
        };
    }, [isOpen]);

    if (!mounted) return null;

    const handleCopy = () => {
        if (!log) return;
        navigator.clipboard.writeText(JSON.stringify(log.details, null, 2));
        setCopied(true);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setCopied(false), 2000);
        toast.success("内容已复制到剪贴板");
    };

    const renderDiff = () => {
        if (!log) return null;
        const details = log.details;
        if (!details) return null;

        const prevCandidate =
            details.prev !== undefined
                ? details.prev
                : details.previous !== undefined
                  ? details.previous
                  : details.before;
        const nextCandidate =
            details.next !== undefined
                ? details.next
                : details.current !== undefined
                  ? details.current
                  : details.after;
        if (
            prevCandidate &&
            nextCandidate &&
            typeof prevCandidate === "object" &&
            typeof nextCandidate === "object" &&
            !Array.isArray(prevCandidate) &&
            !Array.isArray(nextCandidate)
        ) {
            const prevObj = prevCandidate as Record<string, unknown>;
            const nextObj = nextCandidate as Record<string, unknown>;
            const keys = Array.from(
                new Set([...Object.keys(prevObj), ...Object.keys(nextObj)]),
            );
            return (
                <div className="space-y-4">
                    <div className="flex items-center gap-2 mb-2">
                        <History className="w-4 h-4 text-muted-foreground" />
                        <span className="text-sm font-medium text-foreground/75">
                            属性变更对比
                        </span>
                    </div>
                    <div className="border border-border/80 rounded-xl overflow-hidden divide-y divide-border/80">
                        {keys.map((key) => {
                            const prevVal = prevObj[key];
                            const nextVal = nextObj[key];
                            const isChanged =
                                JSON.stringify(prevVal) !==
                                JSON.stringify(nextVal);
                            if (!isChanged) return null;
                            return (
                                <div
                                    key={key}
                                    className="grid grid-cols-12 gap-4 bg-card p-3 text-xs"
                                >
                                    <div className="col-span-12 md:col-span-2 font-mono font-bold text-muted-foreground truncate py-1">
                                        {key}
                                    </div>
                                    <div className="col-span-5 md:col-span-4 bg-rose-50/50 p-2 rounded border border-rose-100 text-rose-700 min-h-[40px] flex items-center overflow-hidden">
                                        <div className="truncate w-full line-through opacity-70">
                                            {typeof prevVal === "object"
                                                ? JSON.stringify(prevVal)
                                                : String(prevVal)}
                                        </div>
                                    </div>
                                    <div className="col-span-2 flex items-center justify-center">
                                        <ArrowRight className="w-4 h-4 text-muted-foreground" />
                                    </div>
                                    <div className="col-span-5 md:col-span-4 bg-brand-success/10 p-2 rounded border border-brand-success/30 text-brand-success min-h-[40px] flex items-center overflow-hidden">
                                        <div className="truncate w-full font-medium">
                                            {typeof nextVal === "object"
                                                ? JSON.stringify(nextVal)
                                                : String(nextVal)}
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            );
        }

        return (
            <div className="space-y-4">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <Terminal className="w-4 h-4 text-muted-foreground" />
                        <span className="text-sm font-medium text-foreground/75">
                            详细数据内容 (JSON)
                        </span>
                    </div>
                    <button
                        onClick={handleCopy}
                        className="p-1.5 hover:bg-brand-primary/5 rounded-lg text-muted-foreground hover:text-foreground/75 transition-colors"
                        title="复制内容"
                    >
                        {copied ? (
                            <Check className="w-4 h-4 text-brand-success" />
                        ) : (
                            <Copy className="w-4 h-4" />
                        )}
                    </button>
                </div>
                <div className="bg-brand-primary rounded-xl p-4 overflow-x-auto border border-white/10 shadow-inner max-h-[400px]">
                    <pre className="text-xs font-mono text-white/90 leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
                        {JSON.stringify(details, null, 2)}
                    </pre>
                </div>
            </div>
        );
    };

    return (
        <AdminModal
            isOpen={isOpen}
            onClose={onClose}
            title="日志详情"
            titleId="log-detail-modal-title"
            subtitle="操作日志记录详情"
            maxWidth="lg"
            headerIcon={
                <div className="w-8 h-8 rounded-lg bg-brand-primary flex items-center justify-center shadow-lg shadow-brand-primary/20">
                    <ShieldCheck className="w-4 h-4 text-white" />
                </div>
            }
        >
            <div className="space-y-6">
                {!log ? (
                    <p className="text-sm text-muted-foreground text-center py-8">
                        无日志数据
                    </p>
                ) : (
                    <>
                        <div className="grid grid-cols-2 gap-4">
                            <div className="p-3 rounded-xl bg-brand-charcoal/[0.02] border border-border/80">
                                <span className="block text-xs text-muted-foreground mb-1">
                                    操作行为
                                </span>
                                <span className="text-sm font-semibold text-foreground/75">
                                    {log.action}
                                </span>
                            </div>
                            <div className="p-3 rounded-xl bg-brand-charcoal/[0.02] border border-border/80">
                                <span className="block text-xs text-muted-foreground mb-1">
                                    资源标识
                                </span>
                                <span className="text-sm font-mono text-foreground/75 truncate">
                                    {log.resourceId || "N/A"}
                                </span>
                            </div>
                            <div className="p-3 rounded-xl bg-brand-charcoal/[0.02] border border-border/80">
                                <span className="block text-xs text-muted-foreground mb-1">
                                    IP 地址
                                </span>
                                <span className="text-sm font-mono text-foreground/75">
                                    {log.ip || "Unknown"}
                                </span>
                            </div>
                            <div className="p-3 rounded-xl bg-brand-charcoal/[0.02] border border-border/80">
                                <span className="block text-xs text-muted-foreground mb-1">
                                    执行时间
                                </span>
                                <span className="text-sm font-semibold text-foreground/75">
                                    {formatBeijingDateTime(log.createdAt)}
                                </span>
                            </div>
                        </div>
                        {renderDiff()}
                    </>
                )}
            </div>
        </AdminModal>
    );
}
