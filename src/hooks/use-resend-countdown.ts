"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export function useResendCountdown() {
    const [countdown, setCountdown] = useState(0);
    const endsAtRef = useRef(0);

    useEffect(() => {
        if (countdown <= 0) return;
        const timer = setTimeout(() => {
            setCountdown(Math.max(0, Math.ceil((endsAtRef.current - Date.now()) / 1000)));
        }, 1000);
        return () => clearTimeout(timer);
    }, [countdown]);

    const start = useCallback((seconds = 60) => {
        const safeSeconds = Math.max(0, Math.ceil(seconds));
        endsAtRef.current = Date.now() + safeSeconds * 1000;
        setCountdown(safeSeconds);
    }, []);

    const reset = useCallback(() => {
        endsAtRef.current = 0;
        setCountdown(0);
    }, []);

    return { countdown, start, reset };
}
