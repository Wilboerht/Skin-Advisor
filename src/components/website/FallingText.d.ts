import type { CSSProperties } from "react";

export interface FallingTextProps {
    text?: string;
    highlightWords?: string[];
    highlightClass?: string;
    trigger?: "auto" | "click" | "hover" | "scroll";
    variant?: "text" | "tiles";
    split?: "words" | "letters";
    separator?: string;
    images?: Array<string | { src: string; alt?: string }>;
    gravity?: number;
    bounciness?: number;
    scatter?: number;
    stagger?: number;
    order?: "random" | "center" | "together";
    draggable?: boolean;
    mouseConstraintStiffness?: number;
    cursorPush?: number;
    restoreDelay?: number;
    dropFromAbove?: boolean;
    randomSpread?: boolean;
    fontSize?: string;
    accentColor?: string;
    theme?: "dark" | "light";
    backgroundColor?: string;
    wireframes?: boolean;
    className?: string;
    style?: CSSProperties;
}

declare const FallingText: (props: FallingTextProps) => React.JSX.Element;
export default FallingText;
