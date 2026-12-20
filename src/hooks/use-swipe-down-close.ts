"use client";

import {
    useCallback,
    useEffect,
    useRef,
    useState,
    type PointerEvent as ReactPointerEvent,
} from "react";

interface UseSwipeDownCloseOptions {
    enabled: boolean;
    onClose: () => void;
    threshold?: number;
    velocityThreshold?: number;
}

interface DragState {
    id: number;
    startY: number;
    lastY: number;
    lastT: number;
    velocity: number;
    active: boolean;
}

export function useSwipeDownClose({
    enabled,
    onClose,
    threshold = 100,
    velocityThreshold = 600,
}: UseSwipeDownCloseOptions) {
    const [offset, setOffset] = useState(0);
    const [isDragging, setIsDragging] = useState(false);
    const dragRef = useRef<DragState | null>(null);
    const onCloseRef = useRef(onClose);

    useEffect(() => {
        onCloseRef.current = onClose;
    }, [onClose]);

    useEffect(() => {
        if (!enabled) {
            dragRef.current = null;
            setOffset(0);
            setIsDragging(false);
        }
    }, [enabled]);

    const onPointerDown = useCallback(
        (event: ReactPointerEvent<HTMLElement>) => {
            if (!enabled) return;
            if (event.pointerType === "mouse" && event.button !== 0) return;
            const target = event.target as HTMLElement | null;
            if (
                target?.closest(
                    "button, a, input, textarea, select, [role='button'], [data-swipe-ignore]",
                )
            ) {
                return;
            }
            dragRef.current = {
                id: event.pointerId,
                startY: event.clientY,
                lastY: event.clientY,
                lastT: performance.now(),
                velocity: 0,
                active: false,
            };
            event.currentTarget.setPointerCapture?.(event.pointerId);
        },
        [enabled],
    );

    const onPointerMove = useCallback((event: ReactPointerEvent<HTMLElement>) => {
        const drag = dragRef.current;
        if (!drag || drag.id !== event.pointerId) return;
        const dy = event.clientY - drag.startY;
        if (!drag.active) {
            if (Math.abs(dy) < 4) return;
            drag.active = true;
            setIsDragging(true);
        }
        const now = performance.now();
        const dt = Math.max(1, now - drag.lastT);
        const instantVelocity = (event.clientY - drag.lastY) / dt;
        drag.velocity = drag.velocity * 0.55 + instantVelocity * 0.45;
        drag.lastY = event.clientY;
        drag.lastT = now;
        setOffset(Math.max(0, dy));
    }, []);

    const finishDrag = useCallback(
        (event: ReactPointerEvent<HTMLElement>) => {
            const drag = dragRef.current;
            if (!drag || drag.id !== event.pointerId) return;
            dragRef.current = null;
            event.currentTarget.releasePointerCapture?.(event.pointerId);
            if (!drag.active) {
                setIsDragging(false);
                setOffset(0);
                return;
            }
            const dy = Math.max(0, event.clientY - drag.startY);
            const shouldClose = dy >= threshold || drag.velocity * 1000 > velocityThreshold;
            setIsDragging(false);
            setOffset(0);
            if (shouldClose) onCloseRef.current();
        },
        [threshold, velocityThreshold],
    );

    return {
        offset,
        isDragging,
        handlers: {
            onPointerDown,
            onPointerMove,
            onPointerUp: finishDrag,
            onPointerCancel: finishDrag,
        },
    };
}
