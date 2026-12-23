"use client";

import { Component, type ReactNode } from "react";
import { AlertCircle, ArrowRight, RefreshCw } from "lucide-react";
import {
    FlowActionButton,
    FlowStateContent,
    flowActionIconClass,
} from "@/components/advisor/FlowState";

interface Props {
    children: ReactNode;
    resetKeys?: (string | number | null | undefined)[];
    onReset?: () => void;
}

interface State {
    hasError: boolean;
    error?: Error;
}

export class ResultErrorBoundary extends Component<Props, State> {
    constructor(props: Props) {
        super(props);
        this.state = { hasError: false };
    }

    static getDerivedStateFromError(error: Error): State {
        return { hasError: true, error };
    }

    componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
        console.error("Result page render error:", error, errorInfo);
    }

    resetErrorBoundary = () => {
        this.props.onReset?.();
        this.setState({ hasError: false, error: undefined });
    };

    componentDidUpdate(prevProps: Props) {
        const { resetKeys } = this.props;
        if (
            this.state.hasError &&
            resetKeys &&
            resetKeys !== prevProps.resetKeys &&
            resetKeys.some((key, i) => key !== prevProps.resetKeys?.[i])
        ) {
            this.resetErrorBoundary();
        }
    }

    render() {
        if (this.state.hasError) {
            return (
                <div className="flex min-h-dvh flex-col items-center justify-center bg-brand-canvas px-6 py-10">
                    <FlowStateContent
                        icon={
                            <AlertCircle
                                className="h-10 w-10 opacity-90 md:h-12 md:w-12"
                                strokeWidth={1.2}
                                aria-hidden="true"
                            />
                        }
                        title="报告页出现异常"
                        message="报告页加载时无法显示，请重试或返回首页重新开始。"
                        actions={
                            <>
                                <FlowActionButton
                                    label="重试"
                                    onClick={this.resetErrorBoundary}
                                    icon={
                                        <RefreshCw
                                            className={`${flowActionIconClass} group-hover:rotate-45`}
                                            strokeWidth={1.8}
                                        />
                                    }
                                />
                                <FlowActionButton
                                    label="返回首页"
                                    href="/"
                                    icon={
                                        <ArrowRight
                                            className={`${flowActionIconClass} group-hover:translate-x-0.5`}
                                            strokeWidth={1.8}
                                        />
                                    }
                                />
                            </>
                        }
                    />
                </div>
            );
        }

        return this.props.children;
    }
}
